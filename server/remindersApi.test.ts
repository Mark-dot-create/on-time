import { describe, expect, it, vi } from "vitest";
import type { BusAnswer, BusQuery } from "../src/busTypes";
import type { AppData } from "../src/cloudData";
import { taskFromInput } from "../src/homework";
import { NO_PLACES } from "../src/places";
import { manualEventFromInput } from "../src/schedule";
import { parseDateTime } from "../src/ics";
import type { ScheduleEvent } from "../src/types";
import type { Forecast } from "../src/weather";
import {
  isAuthorized,
  isReminderDue,
  sendDueReminders,
  type ReminderServices,
  type ReminderSubscription,
} from "./remindersApi";
import type { PushResult } from "./webPush";

/** 8:00 pm on Friday Nov 6 in Illinois is already Saturday on the server's clock. */
const EIGHT_PM_FRIDAY = new Date("2026-11-07T02:00:00Z");
const TODAY = "2026-11-06";
const TOMORROW = "2026-11-07";

const BROWSER: ReminderSubscription = {
  endpoint: "https://web.push.apple.com/marks-iphone",
  user_id: "mark",
  p256dh: "key",
  auth: "secret",
  remind_at: "20:00",
  time_zone: "America/Chicago",
  last_sent_on: "2026-11-05",
  leave_reminders: false,
  leave_sent: [],
};

const task = (date: string, done = false): ScheduleEvent => ({
  ...taskFromInput({ title: "Study for midterm", date, dueTime: "23:59" }),
  done,
});

function calendarWith(events: ScheduleEvent[], feedUrl = ""): AppData {
  return {
    events,
    home: { address: "" },
    canvas: { feedUrl },
    places: NO_PLACES,
  };
}

function services(
  options: {
    browsers?: ReminderSubscription[];
    calendar?: AppData | null;
    ics?: string | null;
    pushResult?: PushResult;
    forecast?: Forecast | null;
    bus?: BusAnswer | null;
    googleBus?: BusAnswer | null;
  } = {},
) {
  return {
    listSubscriptions: vi.fn(async () => options.browsers ?? [BROWSER]),
    loadCalendar: vi.fn(async () =>
      options.calendar === undefined
        ? calendarWith([task(TOMORROW)])
        : options.calendar,
    ),
    fetchCanvasIcs: vi.fn(async () => options.ics ?? null),
    fetchForecast: vi.fn(
      async (_place: { latitude: number; longitude: number }) =>
        options.forecast ?? null,
    ),
    planLocalBus: vi.fn((_query: BusQuery) => options.bus ?? null),
    askGoogleBus: vi.fn(async (_query: BusQuery) => options.googleBus ?? null),
    markDealtWith: vi.fn(async () => {}),
    markLeaveSent: vi.fn(async () => {}),
    removeSubscription: vi.fn(async () => {}),
    push: vi.fn(async () => options.pushResult ?? ("sent" as const)),
  } satisfies ReminderServices;
}

const pushedMessage = (fake: ReturnType<typeof services>) =>
  JSON.parse((fake.push.mock.calls as unknown[][])[0][1] as string) as {
    title: string;
    body: string;
    url: string;
  };

describe("when a reminder is due", () => {
  const at = (iso: string) => new Date(iso);

  it("goes by the browser's time zone, not the server's clock", () => {
    expect(isReminderDue(BROWSER, EIGHT_PM_FRIDAY)).toBe(true);
    expect(
      isReminderDue({ ...BROWSER, time_zone: "Asia/Tokyo" }, EIGHT_PM_FRIDAY),
    ).toBe(false);
  });

  it("isn't due before the chosen time", () => {
    expect(isReminderDue(BROWSER, at("2026-11-07T01:59:00Z"))).toBe(false);
  });

  it("catches up for a while, then gives up for the day", () => {
    expect(isReminderDue(BROWSER, at("2026-11-07T02:29:00Z"))).toBe(true);
    expect(isReminderDue(BROWSER, at("2026-11-07T02:30:00Z"))).toBe(false);
  });

  it("comes only once a day", () => {
    expect(
      isReminderDue({ ...BROWSER, last_sent_on: TODAY }, EIGHT_PM_FRIDAY),
    ).toBe(false);
  });

  it("never is when the daily reminder is off", () => {
    expect(
      isReminderDue({ ...BROWSER, remind_at: null }, EIGHT_PM_FRIDAY),
    ).toBe(false);
  });

  it("follows the phone's clock on a trip, so 8 pm in China is 8 pm there", () => {
    const inChina = { ...BROWSER, time_zone: "Asia/Shanghai" };
    expect(isReminderDue(inChina, new Date("2026-11-06T12:00:00Z"))).toBe(true);
    expect(isReminderDue(inChina, EIGHT_PM_FRIDAY)).toBe(false);
  });

  it("skips a row with a time zone that doesn't exist", () => {
    expect(
      isReminderDue({ ...BROWSER, time_zone: "Not/AZone" }, EIGHT_PM_FRIDAY),
    ).toBe(false);
  });
});

describe("Canvas times read on the server", () => {
  it("come out in Mark's time zone instead of the server's", () => {
    expect(parseDateTime("20261107T055900Z", "America/Chicago")).toEqual({
      date: TODAY,
      time: "23:59",
    });
    expect(parseDateTime("20261107T055900Z", "Asia/Tokyo")).toEqual({
      date: TOMORROW,
      time: "14:59",
    });
  });
});

describe("a reminder run", () => {
  it("sends what's left, using Mark's date, and links to the homework list", async () => {
    const fake = services();
    const run = await sendDueReminders(fake, EIGHT_PM_FRIDAY);
    expect(run).toEqual({
      due: 1,
      sent: 1,
      quiet: 0,
      removed: 0,
      failed: 0,
      leaveSent: 0,
      eventSent: 0,
    });
    expect(pushedMessage(fake)).toEqual({
      title: "1 due tomorrow",
      body: "Tomorrow 23:59: Study for midterm",
      url: "/?open=homework",
    });
    expect(fake.markDealtWith).toHaveBeenCalledWith(BROWSER.endpoint, TODAY);
  });

  it("sends nothing when everything is checked off, and doesn't look again today", async () => {
    const fake = services({ calendar: calendarWith([task(TOMORROW, true)]) });
    const run = await sendDueReminders(fake, EIGHT_PM_FRIDAY);
    expect(run.quiet).toBe(1);
    expect(fake.push).not.toHaveBeenCalled();
    expect(fake.markDealtWith).toHaveBeenCalledWith(BROWSER.endpoint, TODAY);
  });

  it("does nothing at all for browsers that aren't due", async () => {
    const fake = services({
      browsers: [{ ...BROWSER, remind_at: "09:00" }],
    });
    const run = await sendDueReminders(fake, EIGHT_PM_FRIDAY);
    expect(run.due).toBe(0);
    expect(fake.push).not.toHaveBeenCalled();
    expect(fake.markDealtWith).not.toHaveBeenCalled();
  });

  it("stops trying a browser that has stopped listening", async () => {
    const fake = services({ pushResult: "gone" });
    const run = await sendDueReminders(fake, EIGHT_PM_FRIDAY);
    expect(run.removed).toBe(1);
    expect(fake.removeSubscription).toHaveBeenCalledWith(BROWSER.endpoint);
    expect(fake.markDealtWith).not.toHaveBeenCalled();
  });

  it("leaves a failed send unmarked, so the next minute tries again", async () => {
    const fake = services({ pushResult: "failed" });
    const run = await sendDueReminders(fake, EIGHT_PM_FRIDAY);
    expect(run.failed).toBe(1);
    expect(fake.markDealtWith).not.toHaveBeenCalled();
  });

  it("keeps going for others when one person's calendar can't be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = services({
      browsers: [
        BROWSER,
        {
          ...BROWSER,
          endpoint: "https://web.push.apple.com/mac",
          user_id: "other",
        },
      ],
    });
    fake.loadCalendar.mockImplementationOnce(async () => {
      throw new Error("database down");
    });
    const run = await sendDueReminders(fake, EIGHT_PM_FRIDAY);
    // The daily reminder and the event reminders each count the failure.
    expect(run).toMatchObject({ due: 2, sent: 1, failed: 2 });
  });

  const FEED = "https://canvas.illinois.edu/feeds/calendars/user_abc.ics";
  const icsWith = (uid: string, summary: string) =>
    [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `SUMMARY:${summary}`,
      "DTSTART:20261107T055900Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

  it("fetches Canvas fresh, so homework posted today is included", async () => {
    const fake = services({
      calendar: calendarWith([], FEED),
      ics: icsWith("event-assignment-9", "New quiz [ECON 202 LEC FA26]"),
    });
    await sendDueReminders(fake, EIGHT_PM_FRIDAY);
    expect(pushedMessage(fake)).toMatchObject({
      title: "1 due today",
      body: "Today 23:59: New quiz (ECON 202)",
    });
  });

  it("doesn't remind about Canvas homework already checked off", async () => {
    const checkedOff: ScheduleEvent = {
      id: "h1",
      source: "canvas",
      category: "homework",
      title: "New quiz",
      uid: "event-assignment-9",
      date: TODAY,
      startTime: "23:09",
      endTime: "23:59",
      done: true,
    };
    const fake = services({
      calendar: calendarWith([checkedOff], FEED),
      ics: icsWith("event-assignment-9", "New quiz [ECON 202 LEC FA26]"),
    });
    const run = await sendDueReminders(fake, EIGHT_PM_FRIDAY);
    expect(run.quiet).toBe(1);
  });

  it("falls back on the saved homework when Canvas doesn't answer", async () => {
    const fake = services({
      calendar: calendarWith([task(TODAY)], FEED),
      ics: null,
    });
    const run = await sendDueReminders(fake, EIGHT_PM_FRIDAY);
    expect(run.sent).toBe(1);
    expect(pushedMessage(fake).title).toBe("1 due today");
  });
});

describe("leave reminders in a run", () => {
  /** 10:35 am on Friday Nov 6 in Illinois. */
  const MID_MORNING = new Date("2026-11-06T16:35:00Z");
  /** Starts 11:00; a 12 minute walk from the apartment, so leave by 10:43. */
  const econ = manualEventFromInput({
    title: "ECON 202",
    category: "class",
    date: TODAY,
    startTime: "11:00",
    endTime: "12:20",
    location: "Wohlers Hall 141",
    repeatsWeekly: false,
  });
  const KEY = `${TODAY} 11:00 ${econ.id}`;
  const calendar: AppData = {
    events: [econ],
    home: {
      address: "512 E Green St, Champaign",
      location: { latitude: 40.1105641, longitude: -88.2314575 },
    },
    canvas: { feedUrl: "" },
    places: NO_PLACES,
  };
  const LEAVING: ReminderSubscription = {
    ...BROWSER,
    remind_at: null,
    last_sent_on: null,
    leave_reminders: true,
  };

  it("tells Mark when to leave, links to the event, and remembers it", async () => {
    const fake = services({ browsers: [LEAVING], calendar });
    const run = await sendDueReminders(fake, MID_MORNING);
    expect(run).toMatchObject({ due: 0, leaveSent: 1, failed: 0 });
    expect(pushedMessage(fake)).toEqual({
      title: "Leave by 10:43 for ECON 202",
      body: "12 min walk to Wohlers Hall 141 · starts 11:00",
      url: `/?open=event&id=${econ.id}&date=${TODAY}`,
      tag: `leave ${KEY}`,
    });
    expect(fake.markLeaveSent).toHaveBeenCalledWith(LEAVING.endpoint, [KEY]);
  });

  it("comes only once for each trip", async () => {
    const fake = services({
      browsers: [{ ...LEAVING, leave_sent: [KEY] }],
      calendar,
    });
    const run = await sendDueReminders(fake, MID_MORNING);
    expect(run.leaveSent).toBe(0);
    expect(fake.push).not.toHaveBeenCalled();
    expect(fake.markLeaveSent).not.toHaveBeenCalled();
  });

  it("stays quiet outside the minutes before leaving", async () => {
    const fake = services({ browsers: [LEAVING], calendar });
    await sendDueReminders(fake, new Date("2026-11-06T16:00:00Z"));
    expect(fake.push).not.toHaveBeenCalled();
  });

  describe("while the phone is away from home", () => {
    const onCampusTime: AppData = {
      ...calendar,
      home: { ...calendar.home, timeZone: "America/Chicago" },
    };

    it("pauses, since there's no walking to class from China", async () => {
      const fake = services({
        browsers: [{ ...LEAVING, time_zone: "Asia/Shanghai" }],
        calendar: onCampusTime,
      });
      const run = await sendDueReminders(fake, MID_MORNING);
      expect(run.leaveSent).toBe(0);
      expect(fake.push).not.toHaveBeenCalled();
    });

    it("comes again once the phone says it's home", async () => {
      const fake = services({ browsers: [LEAVING], calendar: onCampusTime });
      const run = await sendDueReminders(fake, MID_MORNING);
      expect(run.leaveSent).toBe(1);
    });
  });

  describe("when the phone last said California (Mark, back from a trip)", () => {
    const backFromCalifornia = {
      ...LEAVING,
      time_zone: "America/Los_Angeles",
    };
    const onCampusTime: AppData = {
      ...calendar,
      home: { ...calendar.home, timeZone: "America/Chicago" },
    };

    it("waits for the app to say it's back, instead of guessing", async () => {
      const fake = services({
        browsers: [backFromCalifornia],
        calendar: onCampusTime,
      });
      const run = await sendDueReminders(fake, MID_MORNING);
      expect(run.leaveSent).toBe(0);
    });

    it("doesn't come two hours late, at 10:35 California time", async () => {
      const fake = services({
        browsers: [backFromCalifornia],
        calendar: onCampusTime,
      });
      await sendDueReminders(fake, new Date("2026-11-06T18:35:00Z"));
      expect(fake.push).not.toHaveBeenCalled();
    });
  });

  it("isn't sent to a browser with leave reminders off", async () => {
    const fake = services({ calendar });
    await sendDueReminders(fake, MID_MORNING);
    expect(fake.push).not.toHaveBeenCalled();
  });

  it("isn't remembered when sending fails, so the next minute tries again", async () => {
    const fake = services({
      browsers: [LEAVING],
      calendar,
      pushResult: "failed",
    });
    const run = await sendDueReminders(fake, MID_MORNING);
    expect(run).toMatchObject({ leaveSent: 0, failed: 1 });
    expect(fake.markLeaveSent).not.toHaveBeenCalled();
  });

  it("stops trying a browser that has stopped listening", async () => {
    const fake = services({
      browsers: [LEAVING],
      calendar,
      pushResult: "gone",
    });
    const run = await sendDueReminders(fake, MID_MORNING);
    expect(run.removed).toBe(1);
    expect(fake.removeSubscription).toHaveBeenCalledWith(LEAVING.endpoint);
  });

  it("names the bus to take when rain is likely", async () => {
    const fake = services({
      browsers: [LEAVING],
      calendar,
      forecast: {
        hours: new Map([[`${TODAY}T11:00`, { chance: 90, snow: false }]]),
        days: new Map(),
      },
      bus: {
        status: "found",
        trip: {
          route: "22 Illini",
          routeColor: "5A1D5A",
          boardStop: "Green & Wright",
          boardTime: "10:45",
          alightStop: "Gregory & Wright",
          alightTime: "10:52",
          walkToStopMinutes: 3,
          walkFromStopMinutes: 2,
          leaveBy: "10:40",
          doorToDoorMinutes: 14,
        },
      },
    });
    const run = await sendDueReminders(fake, MID_MORNING);
    expect(run.leaveSent).toBe(1);
    expect(pushedMessage(fake)).toMatchObject({
      title: "Leave by 10:40 for ECON 202",
      body: "Rain likely (90%) · 22 Illini from Green & Wright at 10:45 · starts 11:00",
    });
  });

  describe("outside Champaign-Urbana, where MTD's timetable doesn't reach", () => {
    const rainy = {
      hours: new Map([[`${TODAY}T11:00`, { chance: 90, snow: false }]]),
      days: new Map(),
    };
    const fromGoogle: BusAnswer = {
      status: "found",
      trip: {
        route: "4",
        routeColor: "1A73E8",
        boardStop: "Grant & State",
        boardTime: "10:50",
        alightStop: "Sixth & Gregory",
        alightTime: "10:55",
        walkToStopMinutes: 2,
        walkFromStopMinutes: 2,
        leaveBy: "10:46",
        doorToDoorMinutes: 11,
        source: "google",
      },
    };
    const outside = (browser = LEAVING) =>
      services({
        browsers: [browser],
        calendar,
        forecast: rainy,
        bus: { status: "not-covered" },
        googleBus: fromGoogle,
      });

    it("asks Google once the walking reminder is due, and names its bus right away", async () => {
      const fake = outside();
      const run = await sendDueReminders(fake, MID_MORNING);
      expect(run.leaveSent).toBe(1);
      expect(fake.askGoogleBus).toHaveBeenCalledOnce();
      expect(fake.askGoogleBus.mock.calls[0][0].timeZone).toBe(
        "America/Chicago",
      );
      expect(pushedMessage(fake)).toMatchObject({
        title: "Leave by 10:46 for ECON 202",
        body: "Rain likely (90%) · 4 from Grant & State at 10:50 (Google Maps) · starts 11:00",
      });
    });

    it("doesn't ask Google before the walking reminder is due", async () => {
      const fake = outside();
      await sendDueReminders(fake, new Date("2026-11-06T16:20:00Z"));
      expect(fake.askGoogleBus).not.toHaveBeenCalled();
      expect(fake.push).not.toHaveBeenCalled();
    });

    it("doesn't ask Google again once the reminder went out", async () => {
      const fake = outside({ ...LEAVING, leave_sent: [KEY] });
      await sendDueReminders(fake, MID_MORNING);
      expect(fake.askGoogleBus).not.toHaveBeenCalled();
    });

    it("still sends the walking reminder when Google has no bus or no key", async () => {
      const fake = services({
        browsers: [LEAVING],
        calendar,
        forecast: rainy,
        bus: { status: "not-covered" },
        googleBus: null,
      });
      await sendDueReminders(fake, MID_MORNING);
      expect(pushedMessage(fake).body).toBe(
        "Rain likely (90%) · 14 min walk (+2 for rain) to Wohlers Hall 141 · starts 11:00",
      );
    });
  });

  it("asks for the forecast once a run, and not at all without leave reminders", async () => {
    const two = services({
      browsers: [
        LEAVING,
        { ...LEAVING, endpoint: "https://fcm.googleapis.com/marks-mac" },
      ],
      calendar,
    });
    await sendDueReminders(two, MID_MORNING);
    expect(two.fetchForecast).toHaveBeenCalledOnce();
    const none = services({ calendar });
    await sendDueReminders(none, MID_MORNING);
    expect(none.fetchForecast).not.toHaveBeenCalled();
  });

  it("asks about the apartment's area, and not at all before the apartment is on the map", async () => {
    const withHome = services({ browsers: [LEAVING], calendar });
    await sendDueReminders(withHome, MID_MORNING);
    expect(withHome.fetchForecast).toHaveBeenCalledWith(calendar.home.location);
    const noHome = services({
      browsers: [LEAVING],
      calendar: { ...calendar, home: { address: "" } },
    });
    await sendDueReminders(noHome, MID_MORNING);
    expect(noHome.fetchForecast).not.toHaveBeenCalled();
  });

  it("still sends the walking reminder when the forecast can't be had", async () => {
    const fake = services({ browsers: [LEAVING], calendar });
    fake.fetchForecast.mockRejectedValue(new Error("offline"));
    const run = await sendDueReminders(fake, MID_MORNING);
    expect(run.leaveSent).toBe(1);
    expect(pushedMessage(fake).body).toBe(
      "12 min walk to Wohlers Hall 141 · starts 11:00",
    );
  });

  it("reads a person's calendar once for all their browsers", async () => {
    const fake = services({
      browsers: [
        LEAVING,
        { ...LEAVING, endpoint: "https://fcm.googleapis.com/marks-mac" },
      ],
      calendar,
    });
    const run = await sendDueReminders(fake, MID_MORNING);
    expect(run.leaveSent).toBe(2);
    expect(fake.loadCalendar).toHaveBeenCalledOnce();
  });
});

describe("event reminders in a run", () => {
  // 10:35 in Illinois on Friday Nov 6.
  const MID_MORNING = new Date("2026-11-06T16:35:00Z");
  const quiz = manualEventFromInput({
    title: "ECON 202 Quiz",
    category: "exam",
    date: TODAY,
    startTime: "11:00",
    endTime: "11:30",
    location: "Wohlers Hall 141",
    repeatsWeekly: false,
    reminderMinutes: 30,
  });
  const KEY = `${TODAY} 11:00 ${quiz.id} remind 30`;
  const calendar = calendarWith([quiz]);
  // Only the daily reminder is on, at 20:00, so nothing else is due.
  const DAILY_ONLY = BROWSER;

  it("go to a browser with notifications on, link to the event, and are remembered", async () => {
    const fake = services({ browsers: [DAILY_ONLY], calendar });
    const run = await sendDueReminders(fake, MID_MORNING);
    expect(run).toMatchObject({ due: 0, eventSent: 1, leaveSent: 0 });
    expect(pushedMessage(fake)).toEqual({
      title: "ECON 202 Quiz starts in 25 min",
      body: "Exam · 11:00–11:30 · Wohlers Hall 141",
      url: `/?open=event&id=${quiz.id}&date=${TODAY}`,
      tag: `event ${KEY}`,
    });
    expect(fake.markLeaveSent).toHaveBeenCalledWith(DAILY_ONLY.endpoint, [KEY]);
  });

  it("come only once", async () => {
    const fake = services({
      browsers: [{ ...DAILY_ONLY, leave_sent: [KEY] }],
      calendar,
    });
    const run = await sendDueReminders(fake, MID_MORNING);
    expect(run.eventSent).toBe(0);
    expect(fake.push).not.toHaveBeenCalled();
  });

  it("keep campus time when the phone last said California", async () => {
    const fake = services({
      browsers: [{ ...DAILY_ONLY, time_zone: "America/Los_Angeles" }],
      calendar: {
        ...calendar,
        home: { address: "512 E Green St", timeZone: "America/Chicago" },
      },
    });
    const run = await sendDueReminders(fake, MID_MORNING);
    expect(run.eventSent).toBe(1);
  });

  describe("for an event added in China", () => {
    // 7 pm dinner in Beijing on Friday Nov 6, reminder 5 minutes before.
    const dinner = {
      ...manualEventFromInput({
        title: "Dinner with family",
        category: "personal",
        date: TODAY,
        startTime: "19:00",
        endTime: "21:00",
        location: "",
        repeatsWeekly: false,
        reminderMinutes: 5,
      }),
      timeZone: "Asia/Shanghai",
    };
    const DINNER_KEY = `${TODAY} 19:00 ${dinner.id} remind 5`;
    /** 6:55 pm in Beijing, 4:55 am in Illinois. */
    const FIVE_TO_SEVEN_IN_BEIJING = new Date("2026-11-06T10:55:00Z");
    const atHomeAndAway: AppData = {
      ...calendarWith([quiz, dinner]),
      home: { address: "512 E Green St", timeZone: "America/Chicago" },
    };

    it("comes at 6:55 pm China time, even if the phone last said Illinois", async () => {
      const fake = services({
        browsers: [DAILY_ONLY],
        calendar: atHomeAndAway,
      });
      const run = await sendDueReminders(fake, FIVE_TO_SEVEN_IN_BEIJING);
      expect(run.eventSent).toBe(1);
      expect(pushedMessage(fake).title).toBe(
        "Dinner with family starts in 5 min",
      );
    });

    it("doesn't come at 6:55 pm Illinois time", async () => {
      const fake = services({
        browsers: [DAILY_ONLY],
        calendar: atHomeAndAway,
      });
      await sendDueReminders(fake, new Date("2026-11-07T00:55:00Z"));
      expect(fake.push).not.toHaveBeenCalled();
    });

    it("leaves the Champaign quiz on Champaign time in the same calendar", async () => {
      const fake = services({
        browsers: [DAILY_ONLY],
        calendar: atHomeAndAway,
      });
      const run = await sendDueReminders(fake, MID_MORNING);
      expect(run.eventSent).toBe(1);
      expect(pushedMessage(fake).title).toBe("ECON 202 Quiz starts in 25 min");
    });

    it("doesn't forget a Champaign reminder when it's already tomorrow in China", async () => {
      // 12:55 am Saturday in Beijing is still Friday 10:55 am in Illinois.
      const lateDinner = {
        ...dinner,
        id: "late-dinner",
        date: TOMORROW,
        startTime: "01:00",
        endTime: "02:00",
      };
      const fake = services({
        browsers: [{ ...DAILY_ONLY, leave_sent: [KEY] }],
        calendar: { ...atHomeAndAway, events: [quiz, lateDinner] },
      });
      const run = await sendDueReminders(
        fake,
        new Date("2026-11-06T16:55:00Z"),
      );
      expect(run.eventSent).toBe(1);
      expect(fake.markLeaveSent).toHaveBeenCalledWith(DAILY_ONLY.endpoint, [
        KEY,
        `${TOMORROW} 01:00 late-dinner remind 5`,
      ]);
    });

    it("is remembered under its own day", async () => {
      const fake = services({
        browsers: [DAILY_ONLY],
        calendar: atHomeAndAway,
      });
      await sendDueReminders(fake, FIVE_TO_SEVEN_IN_BEIJING);
      expect(fake.markLeaveSent).toHaveBeenCalledWith(DAILY_ONLY.endpoint, [
        DINNER_KEY,
      ]);
    });
  });

  it("aren't sent before their time", async () => {
    const fake = services({ browsers: [DAILY_ONLY], calendar });
    await sendDueReminders(fake, new Date("2026-11-06T16:29:00Z"));
    expect(fake.push).not.toHaveBeenCalled();
  });
});

describe("who may set off a run", () => {
  it("only the scheduler, with the secret", () => {
    expect(isAuthorized("Bearer right", "right")).toBe(true);
    expect(isAuthorized("Bearer wrong", "right")).toBe(false);
    expect(isAuthorized(undefined, "right")).toBe(false);
  });

  it("nobody, if the secret was never set", () => {
    expect(isAuthorized("Bearer ", "")).toBe(false);
  });
});
