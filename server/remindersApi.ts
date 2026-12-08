import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { BusAnswer, BusQuery } from "../src/busTypes";
import { parseCanvasHomework, replaceCanvasHomework } from "../src/canvas";
import { parseCloudData, type AppData } from "../src/cloudData";
import { dateTimeIn, isTimeZone, toMinutes } from "../src/dates";
import { eventRemindersDue, type EventReminder } from "../src/eventReminder";
import {
  leaveRemindersDue,
  sentKeysToKeep,
  type LeaveReminder,
} from "../src/leaveReminder";
import { VAPID_PUBLIC_KEY } from "../src/reminderConfig";
import { reminderSummary } from "../src/reminderSummary";
import { eventTimeZone } from "../src/schedule";
import { supabaseConfig } from "../src/supabaseConfig";
import type { DateKey, LatLng, ScheduleEvent } from "../src/types";
import { currentForecast, forecastArea, type Forecast } from "../src/weather";
import { loadTimetable } from "./busApi";
import { planBusTrip } from "./busPlanner";
import { needsGoogle, planGoogleBus } from "./googleTransit";
import { fetchCanvasFeed } from "./canvasApi";
import { sendJson } from "./http";
import { sendWebPush, type PushResult, type PushTarget } from "./webPush";

/** One browser's row in the push_subscriptions table. */
export interface ReminderSubscription extends PushTarget {
  user_id: string;
  /** The daily reminder's time, "HH:MM" in the browser's own time zone; null when it's off. */
  remind_at: string | null;
  /** The browser's time zone when the app last told the server (see refreshDeviceReminders). */
  time_zone: string;
  /** The last day this browser's daily reminder was dealt with, in its time zone. */
  last_sent_on: string | null;
  /** Whether this browser wants a notification when it's time to leave. */
  leave_reminders: boolean;
  /**
   * The leave and event reminders already sent, by their keys (see
   * leaveRemindersDue and eventRemindersDue). The column is older than event
   * reminders, hence its name.
   */
  leave_sent: string[];
}

/** Everything a run needs from the outside world, so tests can stand in for it. */
export interface ReminderServices {
  listSubscriptions: () => Promise<ReminderSubscription[]>;
  loadCalendar: (userId: string) => Promise<AppData | null>;
  /** The Canvas feed's text, or null when it can't be fetched right now. */
  fetchCanvasIcs: (feedUrl: string) => Promise<string | null>;
  /** The weather forecast near a place, or null when it can't be had right now. */
  fetchForecast: (place: LatLng) => Promise<Forecast | null>;
  /** The bus from MTD's timetable (Champaign-Urbana), or null when it can't be read. */
  planLocalBus: (query: BusQuery) => BusAnswer | null;
  /** The bus from Google, where MTD can't say; null without a key or when Google fails. */
  askGoogleBus: (query: BusQuery) => Promise<BusAnswer | null>;
  markDealtWith: (endpoint: string, date: string) => Promise<void>;
  markLeaveSent: (endpoint: string, keys: string[]) => Promise<void>;
  removeSubscription: (endpoint: string) => Promise<void>;
  push: (target: PushTarget, payload: string) => Promise<PushResult>;
}

/** What one run did, reported back without any personal details. */
export interface ReminderRun {
  /** Daily reminders that were due, and what became of them. */
  due: number;
  sent: number;
  quiet: number;
  removed: number;
  failed: number;
  /** Leave reminders sent. */
  leaveSent: number;
  /** Reminders Mark set on events, sent. */
  eventSent: number;
}

/**
 * How long after the chosen time a reminder can still go out. If the scheduler
 * skips a few minutes it catches up; turning on a time that passed hours ago
 * doesn't send one right away.
 */
const CATCH_UP_MINUTES = 30;

/** Where tapping the notification goes; the app opens its homework list. */
const HOMEWORK_LINK = "/?open=homework";

const VAPID_SUBJECT = "https://on-time-sepia.vercel.app";

export function isReminderDue(
  subscription: ReminderSubscription,
  now: Date,
): boolean {
  if (subscription.remind_at === null) {
    return false;
  }
  let local: ReturnType<typeof dateTimeIn>;
  try {
    local = dateTimeIn(now, subscription.time_zone);
  } catch {
    // A time zone this server doesn't know; one bad row can't stop the others.
    return false;
  }
  const minutesLate = toMinutes(local.time) - toMinutes(subscription.remind_at);
  return (
    subscription.last_sent_on !== local.date &&
    minutesLate >= 0 &&
    minutesLate < CATCH_UP_MINUTES
  );
}

/**
 * The calendar's events with homework fetched fresh from Canvas, because Mark
 * may not have opened the app today. Checked-off homework stays checked off. If
 * Canvas doesn't answer, the homework saved in the calendar is used instead.
 */
async function eventsWithFreshHomework(
  calendar: AppData | null,
  timeZone: string,
  services: ReminderServices,
): Promise<ScheduleEvent[]> {
  if (!calendar) {
    return [];
  }
  if (!calendar.canvas.feedUrl) {
    return calendar.events;
  }
  const ics = await services.fetchCanvasIcs(calendar.canvas.feedUrl);
  return ics === null
    ? calendar.events
    : replaceCanvasHomework(
        calendar.events,
        parseCanvasHomework(ics, timeZone),
      );
}

async function remindOneBrowser(
  subscription: ReminderSubscription,
  calendar: Promise<AppData | null>,
  services: ReminderServices,
  now: Date,
): Promise<"sent" | "quiet" | "removed" | "failed"> {
  const { date, time } = dateTimeIn(now, subscription.time_zone);
  const events = await eventsWithFreshHomework(
    await calendar,
    subscription.time_zone,
    services,
  );
  const summary = reminderSummary(events, date, toMinutes(time));
  if (!summary) {
    await services.markDealtWith(subscription.endpoint, date);
    return "quiet";
  }
  const result = await services.push(
    subscription,
    JSON.stringify({ ...summary, url: HOMEWORK_LINK }),
  );
  if (result === "gone") {
    await services.removeSubscription(subscription.endpoint);
    return "removed";
  }
  if (result === "failed") {
    // Not marked, so the next run tries again while the catch-up time lasts.
    return "failed";
  }
  await services.markDealtWith(subscription.endpoint, date);
  return "sent";
}

/** What sending one browser's leave and event reminders came to. */
interface TimedOutcome {
  leaveSent: number;
  eventSent: number;
  removed: number;
  failed: number;
}

/**
 * The leave reminders due for one browser. On a wet day the bus may come from
 * Google, which is asked only once a trip's walking reminder is due, and whose
 * answer is used in this same run, never kept.
 */
async function leaveRemindersFor(
  timeZone: string,
  data: AppData,
  forecastNear: (place: LatLng | undefined) => Promise<Forecast | null>,
  services: ReminderServices,
  local: { date: string; minutes: number },
  sent: ReadonlySet<string>,
): Promise<LeaveReminder[]> {
  const { events, home, places } = data;
  const forecast = await forecastNear(home.location);
  const fromGoogle = new Map<string, BusAnswer | null>();
  const toAsk = new Map<string, BusQuery>();
  const planBus = (query: BusQuery, walkDue: boolean): BusAnswer | null => {
    const trip = { ...query, timeZone };
    const fromMtd = services.planLocalBus(trip);
    if (fromMtd && !needsGoogle(fromMtd)) {
      return fromMtd;
    }
    const asked = JSON.stringify(trip);
    if (fromGoogle.has(asked)) {
      return fromGoogle.get(asked) ?? fromMtd;
    }
    if (walkDue) {
      toAsk.set(asked, trip);
    }
    return fromMtd;
  };
  const dueNow = () =>
    leaveRemindersDue(
      events,
      home,
      local.date,
      local.minutes,
      { forecast, planBus, sent },
      places,
    );
  const due = dueNow();
  if (toAsk.size === 0) {
    return due;
  }
  await Promise.all(
    [...toAsk].map(async ([asked, trip]) => {
      fromGoogle.set(
        asked,
        await services.askGoogleBus(trip).catch(() => null),
      );
    }),
  );
  return dueNow();
}

/**
 * The calendar's events grouped by the time zone they're on, so each group is
 * checked against the clock there: a dinner added in China at China time, a
 * class at Champaign time, wherever the phone last said it was.
 */
function eventsByTimeZone(
  data: AppData,
  subscription: ReminderSubscription,
): Map<string, ScheduleEvent[]> {
  const groups = new Map<string, ScheduleEvent[]>();
  for (const event of data.events) {
    const timeZone = eventTimeZone(event, data.home, subscription.time_zone);
    groups.set(timeZone, [...(groups.get(timeZone) ?? []), event]);
  }
  return groups;
}

/**
 * Tells one browser about every trip it's time to leave for (with leave
 * reminders on) and every event reminder that has come up, that it hasn't
 * been told about yet. Usually that's none, and nothing is sent or saved.
 */
async function sendTimedReminders(
  subscription: ReminderSubscription,
  calendar: Promise<AppData | null>,
  forecastNear: (place: LatLng | undefined) => Promise<Forecast | null>,
  services: ReminderServices,
  now: Date,
): Promise<TimedOutcome> {
  const outcome: TimedOutcome = {
    leaveSent: 0,
    eventSent: 0,
    removed: 0,
    failed: 0,
  };
  const data = await calendar;
  if (!data) {
    return outcome;
  }
  const sent = new Set(subscription.leave_sent);
  // Away from the apartment's time zone there's no walking to class, so
  // "Leave by" waits until the phone says it's back (Mark's choice).
  const away =
    isTimeZone(data.home.timeZone) &&
    subscription.time_zone !== data.home.timeZone;
  const messages: ((LeaveReminder | EventReminder) & {
    kind: "leave" | "event";
  })[] = [];
  // Today's date in each time zone; China's can already be tomorrow.
  const todays: DateKey[] = [];
  for (const [timeZone, events] of eventsByTimeZone(data, subscription)) {
    const { date, time } = dateTimeIn(now, timeZone);
    todays.push(date);
    const local = { date, minutes: toMinutes(time) };
    const leave =
      subscription.leave_reminders && !away
        ? await leaveRemindersFor(
            timeZone,
            { ...data, events },
            forecastNear,
            services,
            local,
            sent,
          )
        : [];
    messages.push(
      ...leave.map((reminder) => ({ ...reminder, kind: "leave" as const })),
      ...eventRemindersDue(events, date, local.minutes, sent).map(
        (reminder) => ({ ...reminder, kind: "event" as const }),
      ),
    );
  }
  const sentKeys: string[] = [];
  for (const { key, kind, ...message } of messages) {
    // Its own tag, so it doesn't replace the daily reminder or another one.
    const result = await services.push(
      subscription,
      JSON.stringify({ ...message, tag: `${kind} ${key}` }),
    );
    if (result === "gone") {
      await services.removeSubscription(subscription.endpoint);
      return { ...outcome, removed: 1 };
    }
    if (result === "failed") {
      // Not remembered, so the next run tries again until the event starts.
      outcome.failed += 1;
    } else {
      sentKeys.push(key);
      outcome[kind === "leave" ? "leaveSent" : "eventSent"] += 1;
    }
  }
  if (sentKeys.length > 0) {
    // Keys are dated on their own event's clock, so only days before the
    // earliest of them are over everywhere.
    const earliest = todays.reduce((a, b) => (b < a ? b : a));
    await services.markLeaveSent(
      subscription.endpoint,
      sentKeysToKeep(subscription.leave_sent, sentKeys, earliest),
    );
  }
  return outcome;
}

/** Sends every reminder that's due now. One browser's trouble never stops another's. */
export async function sendDueReminders(
  services: ReminderServices,
  now = new Date(),
): Promise<ReminderRun> {
  const subscriptions = await services.listSubscriptions();
  // Each person's calendar is read once a run, however many browsers they have.
  const calendars = new Map<string, Promise<AppData | null>>();
  const calendarOf = (userId: string) => {
    const calendar = calendars.get(userId) ?? services.loadCalendar(userId);
    calendars.set(userId, calendar);
    return calendar;
  };
  const couldNotPrepare = () => {
    console.error("A reminder couldn't be prepared");
  };

  const due = subscriptions.filter((subscription) =>
    isReminderDue(subscription, now),
  );
  // One forecast a run for each apartment's area, asked only when needed.
  const forecasts = new Map<string, Promise<Forecast | null>>();
  const forecastNear = (place: LatLng | undefined) => {
    if (!place) {
      return Promise.resolve(null);
    }
    const area = forecastArea(place);
    const forecast =
      forecasts.get(area) ?? services.fetchForecast(place).catch(() => null);
    forecasts.set(area, forecast);
    return forecast;
  };
  const [results, timedOutcomes] = await Promise.all([
    Promise.all(
      due.map((subscription) =>
        remindOneBrowser(
          subscription,
          calendarOf(subscription.user_id),
          services,
          now,
        ).catch(() => {
          couldNotPrepare();
          return "failed" as const;
        }),
      ),
    ),
    // Every browser here has notifications on, so event reminders go to all of them.
    Promise.all(
      subscriptions.map((subscription) =>
        sendTimedReminders(
          subscription,
          calendarOf(subscription.user_id),
          forecastNear,
          services,
          now,
        ).catch((): TimedOutcome => {
          couldNotPrepare();
          return { leaveSent: 0, eventSent: 0, removed: 0, failed: 1 };
        }),
      ),
    ),
  ]);
  const count = (result: (typeof results)[number]) =>
    results.filter((candidate) => candidate === result).length;
  const timedTotal = (part: keyof TimedOutcome) =>
    timedOutcomes.reduce((total, outcome) => total + outcome[part], 0);
  return {
    due: due.length,
    sent: count("sent"),
    quiet: count("quiet"),
    removed: count("removed") + timedTotal("removed"),
    failed: count("failed") + timedTotal("failed"),
    leaveSent: timedTotal("leaveSent"),
    eventSent: timedTotal("eventSent"),
  };
}

/**
 * Reaches the database with the secret key, which can read every person's
 * calendar. It lives only in the server's settings and never reaches a browser.
 */
function databaseServices(
  secretKey: string,
): Pick<
  ReminderServices,
  | "listSubscriptions"
  | "loadCalendar"
  | "markDealtWith"
  | "markLeaveSent"
  | "removeSubscription"
> {
  const request = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(`${supabaseConfig.url}/rest/v1/${path}`, {
      ...init,
      signal: AbortSignal.timeout(10_000),
      headers: { apikey: secretKey, "Content-Type": "application/json" },
    });
    if (!response.ok) {
      throw new Error(`The database answered ${response.status}`);
    }
    return response;
  };
  const byEndpoint = (endpoint: string) =>
    `push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`;
  return {
    async listSubscriptions() {
      const response = await request(
        "push_subscriptions?select=endpoint,user_id,p256dh,auth,remind_at,time_zone,last_sent_on,leave_reminders,leave_sent",
      );
      return (await response.json()) as ReminderSubscription[];
    },
    async loadCalendar(userId) {
      const response = await request(
        `calendars?select=data&user_id=eq.${encodeURIComponent(userId)}`,
      );
      const rows = (await response.json()) as { data: unknown }[];
      return rows[0] ? parseCloudData(rows[0].data) : null;
    },
    async markDealtWith(endpoint, date) {
      await request(byEndpoint(endpoint), {
        method: "PATCH",
        body: JSON.stringify({ last_sent_on: date }),
      });
    },
    async markLeaveSent(endpoint, keys) {
      await request(byEndpoint(endpoint), {
        method: "PATCH",
        body: JSON.stringify({ leave_sent: keys }),
      });
    },
    async removeSubscription(endpoint) {
      await request(byEndpoint(endpoint), { method: "DELETE" });
    },
  };
}

/** Only the scheduler knows this secret, so strangers can't set off a run. */
export function isAuthorized(
  header: string | undefined,
  secret: string,
): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return (
    secret !== "" &&
    timingSafeEqual(digest(header ?? ""), digest(`Bearer ${secret}`))
  );
}

/**
 * Handles POST /api/send-reminders, which the database's scheduler calls every
 * minute. Most runs find nothing due and finish after reading the list of
 * browsers and the calendar of everyone on it, for leave and event reminders.
 */
export async function handleSendRemindersRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (request.method !== "POST") {
    sendJson(response, 405, { error: "use-post" });
    return;
  }
  if (
    !isAuthorized(request.headers.authorization, process.env.CRON_SECRET ?? "")
  ) {
    sendJson(response, 401, { error: "not-allowed" });
    return;
  }
  const secretKey = process.env.SUPABASE_SECRET_KEY ?? "";
  const privateKey = process.env.VAPID_PRIVATE_KEY ?? "";
  if (!secretKey || !privateKey) {
    sendJson(response, 500, { error: "not-configured" });
    return;
  }
  try {
    const run = await sendDueReminders({
      ...databaseServices(secretKey),
      async fetchCanvasIcs(feedUrl) {
        const result = await fetchCanvasFeed(feedUrl);
        return result.ok ? result.ics : null;
      },
      fetchForecast: currentForecast,
      planLocalBus(query) {
        try {
          return planBusTrip(loadTimetable(), query);
        } catch {
          // Walking reminders still go out if the timetable can't be read.
          console.error("Bus planning failed");
          return null;
        }
      },
      async askGoogleBus(query) {
        const googleKey = process.env.GOOGLE_ROUTES_API_KEY ?? "";
        if (!googleKey) {
          return null;
        }
        try {
          return await planGoogleBus(query, googleKey);
        } catch {
          console.error("Google bus planning failed");
          return null;
        }
      },
      push: (target, payload) =>
        sendWebPush(target, payload, {
          publicKey: VAPID_PUBLIC_KEY,
          privateKey,
          subject: VAPID_SUBJECT,
        }),
    });
    sendJson(response, 200, run);
  } catch {
    console.error("Couldn't read the reminder list");
    sendJson(response, 502, { error: "database-unreachable" });
  }
}
