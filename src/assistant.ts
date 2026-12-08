import type {
  AssistantAction,
  AssistantEvent,
  AssistantReply,
  AssistantRequest,
  AssistantUsage,
} from "./assistantTypes";
import {
  formatClockTime,
  formatMonthDay,
  formatWeekdayList,
  formatWeekdayLong,
  formatWeekdayShort,
  isValidClockTime,
  isValidDateKey,
  toMinutes,
} from "./dates";
import {
  deleteDay,
  fullName,
  isDeletedOn,
  manualEventFromInput,
  occurrencesOn,
  occursOn,
  restoreDay,
  seriesFields,
  skipDay,
  updateDay,
  updateSeries,
  validateManualEvent,
  type Occurrence,
} from "./schedule";
import {
  CATEGORY_LABELS,
  type Category,
  type DateKey,
  type EditableFields,
  type ScheduleEvent,
} from "./types";

/** The calendar as the AI sees it, and which real event each short ref stands for. */
export interface AssistantCalendar {
  events: AssistantEvent[];
  idsByRef: Map<string, string>;
}

/** What a proposal card shows, e.g. "Add · EXAM · ECON 202 Midterm · Thu, Nov 12 · 19:00–21:00". */
export interface ChangeCard {
  verb: "Add" | "Change" | "Cancel" | "Delete" | "Bring back";
  category: Category;
  title: string;
  when: string;
  detail?: string;
}

export interface PlannedChange {
  card: ChangeCard;
  /** Makes the change on the newest list of events. */
  apply: (events: ScheduleEvent[]) => ScheduleEvent[];
  /** What the toast says once it's done. */
  message: string;
  /** The day to show once it's done. */
  date?: DateKey;
}

export type Plan =
  { ok: true; change: PlannedChange } | { ok: false; problem: string };

/**
 * Classes and Mark's own events, numbered e1, e2, …; homework stays out,
 * whether it came from Canvas or is a task Mark typed.
 */
export function assistantCalendar(events: ScheduleEvent[]): AssistantCalendar {
  const idsByRef = new Map<string, string>();
  const described = events
    .filter((event) => event.category !== "homework")
    .map((event, index): AssistantEvent => {
      const ref = `e${index + 1}`;
      idsByRef.set(ref, event.id);
      const fields = seriesFields(event);
      return {
        ref,
        name: seriesName(event),
        category: fields.category,
        kind: event.source === "import" ? "class" : "own",
        date: event.date,
        ...(event.repeat
          ? {
              weekdays: event.repeat.weekdays,
              ...(event.repeat.untilDate
                ? { untilDate: event.repeat.untilDate }
                : {}),
            }
          : {}),
        startTime: fields.startTime,
        endTime: fields.endTime,
        ...(fields.location ? { location: fields.location } : {}),
      };
    });
  return { events: described, idsByRef };
}

/** Checks one action the AI suggested against the real calendar and plans it. */
export function planAction(
  action: AssistantAction,
  events: ScheduleEvent[],
  idsByRef: Map<string, string>,
): Plan {
  if (action.type === "add_event") {
    return planAdd(action);
  }
  const event = events.find(
    (candidate) => candidate.id === idsByRef.get(action.eventRef),
  );
  if (!event) {
    return {
      ok: false,
      problem: "The AI pointed at an event that isn't on your calendar.",
    };
  }
  switch (action.type) {
    case "cancel_day":
      return planDayOff(event, events, action.date, "cancel");
    case "delete_day":
      return planDayOff(event, events, action.date, "delete");
    case "restore_day":
      return planRestore(event, events, action.date);
    case "change_event":
      return planChange(event, events, action);
    case "delete_event":
      return planDelete(event);
  }
}

function planAdd(
  action: Extract<AssistantAction, { type: "add_event" }>,
): Plan {
  const input = {
    title: action.title,
    category: action.category,
    date: action.date,
    startTime: action.startTime,
    endTime: action.endTime,
    location: action.location ?? "",
    repeatsWeekly: action.repeatsWeekly === true,
  };
  const problem =
    action.category === "homework"
      ? "Homework only comes from Canvas."
      : validateManualEvent(input);
  if (problem) {
    return { ok: false, problem: `Couldn't add “${action.title}”. ${problem}` };
  }
  const added = manualEventFromInput(input);
  const times = timeRange(input);
  return {
    ok: true,
    change: {
      card: {
        verb: "Add",
        category: added.category,
        title: added.title,
        when: added.repeat
          ? `Every ${formatWeekdayList(added.repeat.weekdays)} from ${formatMonthDay(added.date)} · ${times}`
          : `${dayText(added.date)} · ${times}`,
        ...(added.location ? { detail: added.location } : {}),
      },
      apply: (current) => [...current, added],
      message: `Added "${added.title}"`,
      date: added.date,
    },
  };
}

/**
 * Canceling a day keeps the event on the calendar, crossed out; deleting a
 * day takes it off that day.
 */
function planDayOff(
  event: ScheduleEvent,
  events: ScheduleEvent[],
  date: DateKey,
  kind: "cancel" | "delete",
): Plan {
  if (
    isValidDateKey(date) &&
    occursOn(event, date) &&
    isDeletedOn(event, date)
  ) {
    return {
      ok: false,
      problem: `${seriesShortName(event)} is already deleted on ${longDayText(date)}.`,
    };
  }
  const occurrence = occurrenceOn(event, events, date);
  if (!occurrence) {
    return { ok: false, problem: notOnDay(event, date) };
  }
  if (kind === "cancel" && occurrence.skipped) {
    return {
      ok: false,
      problem: `${occurrence.name} is already canceled on ${longDayText(date)}.`,
    };
  }
  return {
    ok: true,
    change: {
      card: {
        verb: kind === "cancel" ? "Cancel" : "Delete",
        category: occurrence.category,
        title: fullName(occurrence),
        when: `${dayText(date)} · ${timeRange(occurrence)}`,
        detail: event.repeat ? "Only this day" : undefined,
      },
      apply: replaceEvent(event.id, (latest) =>
        kind === "cancel" ? skipDay(latest, date) : deleteDay(latest, date),
      ),
      message:
        kind === "cancel"
          ? `Canceled ${occurrence.name} on ${longDayText(date)}. It stays on your calendar, crossed out.`
          : `Deleted ${occurrence.name} on ${longDayText(date)}.`,
      date,
    },
  };
}

function planRestore(
  event: ScheduleEvent,
  events: ScheduleEvent[],
  date: DateKey,
): Plan {
  if (!isValidDateKey(date) || !occursOn(event, date)) {
    return { ok: false, problem: notOnDay(event, date) };
  }
  const deleted = isDeletedOn(event, date);
  const canceled = occurrenceOn(event, events, date)?.skipped === true;
  const name = seriesShortName(event);
  if (!deleted && !canceled) {
    return {
      ok: false,
      problem: `${name} isn't canceled or deleted on ${longDayText(date)}.`,
    };
  }
  const fields = seriesFields(event);
  return {
    ok: true,
    change: {
      card: {
        verb: "Bring back",
        category: fields.category,
        title: seriesName(event),
        when: `${dayText(date)} · ${timeRange(fields)}`,
        detail: deleted ? "Was deleted" : "Was canceled",
      },
      apply: replaceEvent(event.id, (latest) => restoreDay(latest, date)),
      message: `${name} is back on ${longDayText(date)}.`,
      date,
    },
  };
}

function planChange(
  event: ScheduleEvent,
  events: ScheduleEvent[],
  action: Extract<AssistantAction, { type: "change_event" }>,
): Plan {
  const { date } = action;
  const everyWeek = action.scope === "every_week" && event.repeat !== undefined;
  const occurrence = occurrenceOn(event, events, date);
  if (!everyWeek && !occurrence) {
    return { ok: false, problem: notOnDay(event, date) };
  }
  const name = occurrence?.name ?? seriesName(event);
  if (action.newDate && event.repeat) {
    return {
      ok: false,
      problem: `One meeting of ${name} can't move to another day. Ask to delete it that day and add a one-time event instead.`,
    };
  }
  if (action.newDate && !isValidDateKey(action.newDate)) {
    return {
      ok: false,
      problem: `Couldn't change ${name}: the new date isn't a real day.`,
    };
  }
  if (action.category === "homework") {
    return { ok: false, problem: "Homework only comes from Canvas." };
  }
  const before: EditableFields = everyWeek
    ? seriesFields(event)
    : editableFields(occurrence!);
  const after: EditableFields = {
    title: action.title ?? before.title,
    category: action.category ?? before.category,
    startTime: action.startTime ?? before.startTime,
    endTime: action.endTime ?? before.endTime,
    location: action.location ?? before.location,
    // Ask AI doesn't set reminders, so a change keeps the one there was.
    reminderMinutes: before.reminderMinutes,
  };
  if (!isValidClockTime(after.startTime) || !isValidClockTime(after.endTime)) {
    return {
      ok: false,
      problem: `Couldn't change ${name}: the times aren't valid.`,
    };
  }
  if (toMinutes(after.endTime) <= toMinutes(after.startTime)) {
    return {
      ok: false,
      problem: `Couldn't change ${name}: it would end before it starts.`,
    };
  }
  const was = changedFrom(before, after);
  const moved = action.newDate !== undefined && action.newDate !== event.date;
  if (!was && !moved) {
    return { ok: false, problem: `${name} already looks like that.` };
  }
  const shownDate = moved ? action.newDate! : date;
  const scopeText = everyWeek
    ? "Every week"
    : event.repeat
      ? "Only this day"
      : moved
        ? `Moved from ${dayText(event.date)}`
        : undefined;
  const transform = (latest: ScheduleEvent): ScheduleEvent => {
    if (everyWeek || !latest.repeat) {
      const updated = updateSeries(latest, after);
      return moved ? { ...updated, date: action.newDate! } : updated;
    }
    return updateDay(latest, date, after);
  };
  return {
    ok: true,
    change: {
      card: {
        verb: "Change",
        category: after.category,
        title: event.courseCode
          ? `${event.courseCode} · ${after.title}`
          : after.title,
        when: everyWeek
          ? `Every ${formatWeekdayList(event.repeat!.weekdays)} · ${timeRange(after)}`
          : `${dayText(shownDate)} · ${timeRange(after)}`,
        detail: [scopeText, was && `was ${was}`].filter(Boolean).join(" · "),
      },
      apply: replaceEvent(event.id, transform),
      message: everyWeek
        ? `Changed ${name} every week`
        : event.repeat
          ? `Changed ${name} on ${longDayText(date)} only`
          : `Changed ${name}`,
      date: everyWeek ? undefined : shownDate,
    },
  };
}

/** Deletes an event, or a whole class (a dropped course), from every week. */
function planDelete(event: ScheduleEvent): Plan {
  const fields = seriesFields(event);
  const isClass = event.source === "import";
  return {
    ok: true,
    change: {
      card: {
        verb: "Delete",
        category: fields.category,
        title: isClass ? seriesName(event) : fields.title,
        when: event.repeat
          ? `Every ${formatWeekdayList(event.repeat.weekdays)} · ${timeRange(fields)}`
          : `${dayText(event.date)} · ${timeRange(fields)}`,
        detail: event.repeat ? "Every week" : undefined,
      },
      apply: (current) => current.filter((other) => other.id !== event.id),
      message: isClass
        ? `Deleted ${seriesShortName(event)} from every week. Importing your schedule again brings it back if it's still in the file.`
        : `Deleted "${fields.title}"`,
    },
  };
}

/** The server's answer, with how many messages are left today when it says. */
export type AskResult =
  | { ok: true; reply: AssistantReply; usage?: AssistantUsage }
  | { ok: false; message: string; usage?: AssistantUsage };

/** What each server error means, in words for the chat. */
const ERROR_MESSAGES: Record<string, string> = {
  "assistant-not-set-up":
    "The AI box isn't set up on this server yet: it needs a Gemini key.",
  "assistant-busy":
    "Google's free AI is busy right now. Wait a minute and try again.",
  "assistant-unreachable": "The AI didn't answer in time. Try again.",
  "bad-request": "That message couldn't be sent. Try a shorter one.",
  "sign-in-needed":
    "Ask AI is for signed-in accounts. Sign in again, then send it once more.",
  "account-check-unavailable":
    "Couldn't check your account just now. Try again in a minute.",
  "usage-check-unavailable":
    "Couldn't check today's Ask AI messages just now. Try again in a minute.",
};

/** What the chat says when today's messages are used up. */
export function limitReachedMessage(limit: number): string {
  return `You've used all ${limit} of today's Ask AI messages. You'll get ${limit} more after midnight.`;
}

/** The usage the server sent, if it's one the app understands. */
function parseUsage(value: unknown): AssistantUsage | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const usage = value as Record<string, unknown>;
  if (usage.unlimited === true) {
    return { unlimited: true };
  }
  const { limit, left } = usage;
  return typeof limit === "number" &&
    typeof left === "number" &&
    left >= 0 &&
    left <= limit
    ? { limit, left }
    : undefined;
}

const signInHeaders = (accessToken: string | null): Record<string, string> =>
  accessToken ? { Authorization: `Bearer ${accessToken}` } : {};

/**
 * Sends the message and calendar to the app's /api/assistant server, with
 * the account's sign-in token, since only signed-in accounts may use it.
 */
export async function askAssistant(
  request: AssistantRequest,
  accessToken: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<AskResult> {
  let response: Response;
  try {
    response = await fetchFn("/api/assistant", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...signInHeaders(accessToken),
      },
      body: JSON.stringify(request),
    });
  } catch {
    return {
      ok: false,
      message:
        "Couldn't reach the app's server. Check your connection and try again.",
    };
  }
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    reply?: unknown;
    actions?: unknown;
    usage?: unknown;
  };
  const usage = parseUsage(body.usage);
  if (
    !response.ok ||
    typeof body.reply !== "string" ||
    !Array.isArray(body.actions)
  ) {
    if (body.error === "daily-limit-reached" && usage && "limit" in usage) {
      return { ok: false, message: limitReachedMessage(usage.limit), usage };
    }
    return {
      ok: false,
      message:
        ERROR_MESSAGES[body.error ?? ""] ??
        "The AI couldn't answer that. Try again, or say it another way.",
      usage,
    };
  }
  return {
    ok: true,
    reply: { reply: body.reply, actions: body.actions as AssistantAction[] },
    usage,
  };
}

/**
 * Asks the server how many Ask AI messages the account has left today, for
 * the line under the chat's box. Null when it can't say.
 */
export async function checkAssistantUsage(
  accessToken: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<AssistantUsage | null> {
  try {
    const response = await fetchFn("/api/assistant", {
      headers: signInHeaders(accessToken),
    });
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as { usage?: unknown };
    return parseUsage(body.usage) ?? null;
  } catch {
    return null;
  }
}

/** "REL 110" for classes (or Mark's own name for it), the title otherwise. */
function seriesName(event: ScheduleEvent): string {
  const fields = seriesFields(event);
  return event.courseCode
    ? `${event.courseCode} · ${fields.title}`
    : fields.title;
}

function occurrenceOn(
  event: ScheduleEvent,
  events: ScheduleEvent[],
  date: DateKey,
): Occurrence | undefined {
  if (!isValidDateKey(date) || !occursOn(event, date)) {
    return undefined;
  }
  return occurrencesOn(events, date).find(
    (occurrence) => occurrence.event.id === event.id,
  );
}

/** "REL 110" for a class, the event's own name otherwise. */
function seriesShortName(event: ScheduleEvent): string {
  return event.courseCode ?? seriesFields(event).title;
}

function notOnDay(event: ScheduleEvent, date: DateKey): string {
  const name = seriesShortName(event);
  return isValidDateKey(date)
    ? `${name} isn't on ${longDayText(date)}.`
    : `The AI picked a date that doesn't exist for ${name}.`;
}

function editableFields(occurrence: Occurrence): EditableFields {
  const { title, category, startTime, endTime, location, reminderMinutes } =
    occurrence;
  return { title, category, startTime, endTime, location, reminderMinutes };
}

/** What changed, described by how it was before: "14:00–15:20", "Class", "Lincoln Hall 1000". */
function changedFrom(before: EditableFields, after: EditableFields): string {
  const was: string[] = [];
  if (before.title.trim() !== after.title.trim()) {
    was.push(`“${before.title}”`);
  }
  if (before.category !== after.category) {
    was.push(CATEGORY_LABELS[before.category]);
  }
  if (
    before.startTime !== after.startTime ||
    before.endTime !== after.endTime
  ) {
    was.push(timeRange(before));
  }
  if (before.location.trim() !== after.location.trim()) {
    was.push(before.location.trim() || "no place");
  }
  return was.join(", ");
}

function replaceEvent(
  id: string,
  transform: (event: ScheduleEvent) => ScheduleEvent,
) {
  return (events: ScheduleEvent[]) =>
    events.map((event) => (event.id === id ? transform(event) : event));
}

function timeRange(fields: { startTime: string; endTime: string }): string {
  return `${formatClockTime(fields.startTime)}–${formatClockTime(fields.endTime)}`;
}

/** "Thu, Nov 12". */
function dayText(date: DateKey): string {
  return `${formatWeekdayShort(date)}, ${formatMonthDay(date)}`;
}

/** "Thursday, Nov 5". */
function longDayText(date: DateKey): string {
  return `${formatWeekdayLong(date)}, ${formatMonthDay(date)}`;
}
