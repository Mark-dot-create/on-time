import { isNoClassDay } from "./breaks";
import {
  addDays,
  dateTimeIn,
  formatClockTime,
  formatWeekdayShort,
  instantIn,
  isTimeZone,
  isValidClockTime,
  isValidDateKey,
  timeZoneName,
  toMinutes,
  weekdayOf,
} from "./dates";
import { reminderMinutesOf } from "./validation";
import type {
  Category,
  ClockTime,
  DateKey,
  DayChanges,
  EditableFields,
  Home,
  ScheduleEvent,
} from "./types";

/** One event on one day, with every-week and this-day changes already applied. */
export interface Occurrence extends EditableFields {
  /** The event (or series) this day belongs to. */
  event: ScheduleEvent;
  date: DateKey;
  /** Short name for small spaces: Mark's own name if renamed, else the course code. */
  name: string;
  skipped: boolean;
  /**
   * Set when the event is on another clock than the phone's and was moved
   * onto the phone's (see occurrencesOn): `date` and the times above are then
   * the phone's, and this is the event's own day and times.
   */
  own?: OwnTime;
}

/** An event's own day and times, on its own clock. */
export interface OwnTime {
  date: DateKey;
  startTime: ClockTime;
  endTime: ClockTime;
  timeZone: string;
}

/** Where the phone is, so screens can show every event on its clock. */
export interface PhoneClock {
  /** The phone's time zone right now. */
  here: string;
  /** The apartment, whose time zone events saved before time zones were kept are on. */
  home: Home;
}

const EDITABLE_KEYS: readonly (keyof EditableFields)[] = [
  "title",
  "category",
  "startTime",
  "endTime",
  "location",
  "reminderMinutes",
];

/**
 * A short random id. crypto.randomUUID() would be nicer, but browsers only allow
 * it on https pages, and testing from a phone on the local network uses http.
 */
export function createEventId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * The time zone an event's date and times are in: its own, or for one saved
 * before events kept their own, the apartment's (it was made at home), or
 * failing that `fallback`.
 */
export function eventTimeZone(
  event: ScheduleEvent,
  home: Home,
  fallback: string,
): string {
  if (isTimeZone(event.timeZone)) {
    return event.timeZone;
  }
  return isTimeZone(home.timeZone) ? home.timeZone : fallback;
}

/**
 * Gives every event in `next` a time zone. One with its own keeps it, and a
 * new version of an event keeps the zone of the one it replaces, so editing a
 * Champaign shift from China leaves it on Champaign time. Anything else gets
 * `timeZone`: the phone's for something just added. Returns `next` itself when
 * nothing needed one.
 */
export function withTimeZones(
  previous: ScheduleEvent[],
  next: ScheduleEvent[],
  timeZone: string,
): ScheduleEvent[] {
  const zoneBefore = new Map(
    previous.map((event) => [event.id, event.timeZone]),
  );
  let changed = false;
  const stamped = next.map((event) => {
    if (isTimeZone(event.timeZone)) {
      return event;
    }
    changed = true;
    const kept = zoneBefore.get(event.id);
    return { ...event, timeZone: isTimeZone(kept) ? kept : timeZone };
  });
  return changed ? stamped : next;
}

/** Whether the event's pattern lands on this day (skipped days included). */
export function occursOn(event: ScheduleEvent, date: DateKey): boolean {
  // "YYYY-MM-DD" strings sort the same way the dates do, so plain < and > work.
  if (date < event.date) {
    return false;
  }
  if (!event.repeat) {
    return date === event.date;
  }
  if (event.repeat.untilDate && date > event.repeat.untilDate) {
    return false;
  }
  if (event.source === "import" && isNoClassDay(date)) {
    return false;
  }
  return event.repeat.weekdays.includes(weekdayOf(date));
}

/** What the event looks like every week: its own data plus Mark's every-week edits. */
export function seriesFields(event: ScheduleEvent): EditableFields {
  return {
    title: event.edits?.title ?? event.title,
    category: event.edits?.category ?? event.category,
    startTime: event.edits?.startTime ?? event.startTime,
    endTime: event.edits?.endTime ?? event.endTime,
    location: event.edits?.location ?? event.location ?? "",
    reminderMinutes: reminderMinutesOf(
      event.edits?.reminderMinutes !== undefined
        ? event.edits.reminderMinutes
        : event.reminderMinutes,
    ),
  };
}

function resolveOccurrence(event: ScheduleEvent, date: DateKey): Occurrence {
  const day: DayChanges = event.dayChanges?.[date] ?? {};
  const fields = { ...seriesFields(event), ...dayEdits(day) };
  const renamed = day.title ?? event.edits?.title;
  return {
    ...fields,
    // A day's changes come from saved data, so its reminder is checked too.
    reminderMinutes: reminderMinutesOf(fields.reminderMinutes),
    event,
    date,
    // Homework is known by its title ("Problem Set 6"), classes by their code.
    name:
      renamed ??
      (event.category === "homework" ? fields.title : undefined) ??
      event.courseCode ??
      fields.title,
    skipped: day.skipped === true,
  };
}

/** A day's changes to the event's name, time, and so on, without whether it's canceled or deleted. */
function dayEdits(day: DayChanges): Partial<EditableFields> {
  const { skipped: _skipped, deleted: _deleted, ...fields } = day;
  return fields;
}

/** Whether the event was deleted from this one day, so it doesn't show at all. */
export function isDeletedOn(event: ScheduleEvent, date: DateKey): boolean {
  return event.dayChanges?.[date]?.deleted === true;
}

/** The days the event was deleted from, earliest first. */
export function deletedDays(event: ScheduleEvent): DateKey[] {
  return Object.entries(event.dayChanges ?? {})
    .filter(([, day]) => day.deleted === true)
    .map(([date]) => date)
    .sort();
}

/**
 * Everything happening on one day, earliest first. Canceled days (saved as
 * skipped) are included and marked; deleted days are left out.
 *
 * Without `clock`, each event is on its own clock, as reminders need. With it,
 * the day is the phone's and so are the times (Mark's choice, like Outlook):
 * in China, a 14:00 Champaign class shows at 4:00 the next morning.
 */
export function occurrencesOn(
  events: ScheduleEvent[],
  date: DateKey,
  clock?: PhoneClock,
): Occurrence[] {
  const isHere = (event: ScheduleEvent) =>
    !clock || eventTimeZone(event, clock.home, clock.here) === clock.here;
  const onTheirOwnClock = events
    .filter(
      (event) =>
        isHere(event) && occursOn(event, date) && !isDeletedOn(event, date),
    )
    .map((event) => resolveOccurrence(event, date));
  const moved = clock
    ? events
        .filter((event) => !isHere(event))
        .flatMap((event) => movedOnto(event, date, clock))
    : [];
  return [...onTheirOwnClock, ...moved].sort(
    (a, b) => toMinutes(a.startTime) - toMinutes(b.startTime),
  );
}

/**
 * The days of an event on another clock that land on `date` on the phone's.
 * Clocks are at most 26 hours apart, so only its own day and the days on
 * either side can.
 */
function movedOnto(
  event: ScheduleEvent,
  date: DateKey,
  clock: PhoneClock,
): Occurrence[] {
  const timeZone = eventTimeZone(event, clock.home, clock.here);
  const here = (day: DateKey, time: ClockTime) =>
    dateTimeIn(instantIn(day, time, timeZone), clock.here);
  return [addDays(date, -1), date, addDays(date, 1)].flatMap((ownDate) => {
    if (!occursOn(event, ownDate) || isDeletedOn(event, ownDate)) {
      return [];
    }
    const occurrence = resolveOccurrence(event, ownDate);
    const start = here(ownDate, occurrence.startTime);
    if (start.date !== date) {
      return [];
    }
    const end = here(ownDate, occurrence.endTime);
    return [
      {
        ...occurrence,
        date,
        startTime: start.time,
        // One that runs past midnight here shows until the end of the day.
        endTime: end.date === date ? end.time : "23:59",
        own: {
          date: ownDate,
          startTime: occurrence.startTime,
          endTime: occurrence.endTime,
          timeZone,
        },
      },
    ];
  });
}

/**
 * The same day of the event on its own clock, for its details and for
 * changes, which are saved on the event's own clock.
 */
export function ownOccurrence(occurrence: Occurrence): Occurrence {
  return occurrence.own
    ? resolveOccurrence(occurrence.event, occurrence.own.date)
    : occurrence;
}

/**
 * "14:00 Central Time", or "Wed 14:00 Central Time" when that's another day,
 * under an event moved onto the phone's clock; null for one already on it.
 */
export function ownTimeText(occurrence: Occurrence): string | null {
  const { own } = occurrence;
  if (!own) {
    return null;
  }
  const day =
    own.date === occurrence.date ? "" : `${formatWeekdayShort(own.date)} `;
  return `${day}${formatClockTime(own.startTime)} ${timeZoneName(own.timeZone)}`;
}

/**
 * Where a drag on the phone's clock lands on the event's own clock, or null
 * when it would run past midnight there.
 */
export function landingOnOwnClock(
  occurrence: Occurrence,
  landing: { date: DateKey; startTime: ClockTime; endTime: ClockTime },
  here: string,
): { date: DateKey; startTime: ClockTime; endTime: ClockTime } | null {
  const { own } = occurrence;
  if (!own) {
    return landing;
  }
  const there = (time: ClockTime) =>
    dateTimeIn(instantIn(landing.date, time, here), own.timeZone);
  const start = there(landing.startTime);
  const end = there(landing.endTime);
  return end.date === start.date
    ? { date: start.date, startTime: start.time, endTime: end.time }
    : null;
}

/**
 * The course a class belongs to, for the Courses filter: its course code, so a
 * lecture and its lab go together. Imported classes have one, and so does a
 * class meeting dragged to another day (moveEvent); homework doesn't count.
 */
export function courseOf(event: ScheduleEvent): string | null {
  if (event.source === "import") {
    return event.courseCode ?? event.title;
  }
  return event.source === "manual" ? (event.courseCode ?? null) : null;
}

/**
 * Everything on one day that isn't switched off: kinds of events under Show
 * (a class meeting marked as an exam counts as an exam, so hiding classes
 * keeps it), and courses under Courses, which hide only that course's classes
 * (Mark's choice), not its homework.
 */
export function visibleOccurrencesOn(
  events: ScheduleEvent[],
  date: DateKey,
  hidden: ReadonlySet<Category>,
  hiddenCourses: ReadonlySet<string> = new Set(),
  clock?: PhoneClock,
): Occurrence[] {
  return occurrencesOn(events, date, clock).filter((occurrence) => {
    const course = courseOf(occurrence.event);
    return (
      !hidden.has(occurrence.category) &&
      !(course !== null && hiddenCourses.has(course))
    );
  });
}

/** How far into an event "now" is. */
export interface NowProgress {
  minutesLeft: number;
  /** 0 at the start, nearly 1 just before the end. */
  elapsed: number;
}

/**
 * Where "now" is in the event, or null when it isn't happening right now.
 * Homework blocks only mark a due time, and a canceled day isn't happening
 * for Mark, so neither ever is.
 */
export function nowProgress(
  occurrence: Occurrence,
  today: DateKey,
  nowMinutes: number,
): NowProgress | null {
  if (
    occurrence.date !== today ||
    occurrence.skipped ||
    occurrence.category === "homework"
  ) {
    return null;
  }
  const start = toMinutes(occurrence.startTime);
  const end = toMinutes(occurrence.endTime);
  if (nowMinutes < start || nowMinutes >= end) {
    return null;
  }
  return {
    minutesLeft: end - nowMinutes,
    elapsed: (nowMinutes - start) / (end - start),
  };
}

/** Where "now" falls in a day's list of events, and what comes next. */
export interface NowSlot {
  /** How many of the day's events start at or before now. */
  index: number;
  /** The next event that will happen, if any is left today. */
  next?: Occurrence;
}

/**
 * Where to mark "now" in today's list, or null while an event is happening
 * (that event is marked instead). `occurrences` are one day's, earliest first.
 */
export function nowSlot(
  occurrences: Occurrence[],
  today: DateKey,
  nowMinutes: number,
): NowSlot | null {
  if (
    occurrences.some((occurrence) => nowProgress(occurrence, today, nowMinutes))
  ) {
    return null;
  }
  const index = occurrences.filter(
    (occurrence) => toMinutes(occurrence.startTime) <= nowMinutes,
  ).length;
  const next = occurrences
    .slice(index)
    .find(
      (occurrence) => !occurrence.skipped && occurrence.category !== "homework",
    );
  return next ? { index, next } : { index };
}

/** "ECON 202 · Economic Statistics I" for classes, the plain name otherwise. */
export function fullName(occurrence: Occurrence): string {
  const { courseCode } = occurrence.event;
  return courseCode ? `${courseCode} · ${occurrence.title}` : occurrence.title;
}

/**
 * Identifies the same class meeting across UIUC exports. The CRN never changes;
 * the weekdays and start time tell apart sections that meet at two different times.
 */
function classMatchKey(event: ScheduleEvent): string {
  const section = event.crn ?? `${event.courseCode} ${event.section}`;
  return `${section}|${event.repeat?.weekdays.join(",") ?? event.date}|${event.startTime}`;
}

/** The first and last day of a stretch of classes, both included. */
export interface ClassDates {
  firstDate: DateKey;
  lastDate: DateKey;
}

/** A weekly class with no end date keeps going, so it has no real last day. */
const NO_END_DATE: DateKey = "9999-12-31";

function classDates(event: ScheduleEvent): ClassDates {
  return {
    firstDate: event.date,
    lastDate: event.repeat
      ? (event.repeat.untilDate ?? NO_END_DATE)
      : event.date,
  };
}

/**
 * The first and last day of classes in one imported schedule, which is one
 * semester. Null when it has no classes.
 */
export function semesterDates(classes: ScheduleEvent[]): ClassDates | null {
  if (classes.length === 0) {
    return null;
  }
  const dates = classes.map(classDates);
  // "YYYY-MM-DD" strings sort the same way the dates do.
  return {
    firstDate: dates.map((d) => d.firstDate).sort()[0],
    lastDate: dates.map((d) => d.lastDate).sort()[dates.length - 1],
  };
}

/**
 * Swaps in a freshly imported class schedule. Classes from the same semester
 * (their days overlap the new schedule's) are dropped and the new ones take
 * their place with Mark's edits carried over. Classes from other semesters
 * and everything Mark added by hand are kept, so importing Spring doesn't
 * erase Fall.
 */
export function replaceImportedClasses(
  events: ScheduleEvent[],
  importedClasses: ScheduleEvent[],
): ScheduleEvent[] {
  const semester = semesterDates(importedClasses);
  const isReplaced = (event: ScheduleEvent) => {
    if (event.source !== "import" || !semester) {
      return false;
    }
    const { firstDate, lastDate } = classDates(event);
    return firstDate <= semester.lastDate && lastDate >= semester.firstDate;
  };
  const previousClasses = new Map(
    events.filter(isReplaced).map((event) => [classMatchKey(event), event]),
  );
  const carriedOver = importedClasses.map((freshClass) => {
    const previous = previousClasses.get(classMatchKey(freshClass));
    const withEdits = { ...freshClass };
    if (previous?.edits) {
      withEdits.edits = previous.edits;
    }
    if (previous?.dayChanges) {
      withEdits.dayChanges = previous.dayChanges;
    }
    return withEdits;
  });
  return [...events.filter((event) => !isReplaced(event)), ...carriedOver];
}

/** Only the fields of `next` that differ from `base`. */
function changedFields(
  next: EditableFields,
  base: EditableFields,
): Partial<EditableFields> {
  const changes: Partial<EditableFields> = {};
  for (const key of EDITABLE_KEYS) {
    if (next[key] !== base[key]) {
      Object.assign(changes, { [key]: next[key] });
    }
  }
  return changes;
}

function isEmpty(value: object): boolean {
  return Object.keys(value).length === 0;
}

/** Applies a change to every week. Days changed on their own keep those changes. */
export function updateSeries(
  event: ScheduleEvent,
  fields: EditableFields,
): ScheduleEvent {
  if (event.source === "manual") {
    const {
      location: _oldLocation,
      reminderMinutes: _oldReminder,
      ...rest
    } = event;
    const location = fields.location.trim();
    return {
      ...rest,
      title: fields.title.trim(),
      category: fields.category,
      startTime: fields.startTime,
      endTime: fields.endTime,
      ...(location ? { location } : {}),
      ...reminderOf(fields.reminderMinutes),
    };
  }
  // Imported classes keep UIUC's data as is; the edits live alongside it.
  const { edits: _oldEdits, ...rest } = event;
  const edits = changedFields(normalized(fields), seriesFields(rest));
  return isEmpty(edits) ? rest : { ...rest, edits };
}

/** Applies a change to a single day of a repeating event. */
export function updateDay(
  event: ScheduleEvent,
  date: DateKey,
  fields: EditableFields,
): ScheduleEvent {
  return setDayChanges(
    event,
    date,
    changedFields(normalized(fields), seriesFields(event)),
  );
}

/** Cancels one day: it stays on the calendar, crossed out. */
export function skipDay(event: ScheduleEvent, date: DateKey): ScheduleEvent {
  return setDayChanges(event, date, { skipped: true });
}

/** Deletes one day: it disappears from that day, and the other days stay. */
export function deleteDay(event: ScheduleEvent, date: DateKey): ScheduleEvent {
  return setDayChanges(event, date, { deleted: true });
}

/** Brings back a canceled or deleted day, as it is every week. */
export function restoreDay(event: ScheduleEvent, date: DateKey): ScheduleEvent {
  return setDayChanges(event, date, {});
}

function setDayChanges(
  event: ScheduleEvent,
  date: DateKey,
  changes: DayChanges,
): ScheduleEvent {
  const { dayChanges: oldDayChanges, ...rest } = event;
  const dayChanges = { ...oldDayChanges };
  if (isEmpty(changes)) {
    delete dayChanges[date];
  } else {
    dayChanges[date] = changes;
  }
  return isEmpty(dayChanges) ? rest : { ...rest, dayChanges };
}

function normalized(fields: EditableFields): EditableFields {
  return {
    ...fields,
    title: fields.title.trim(),
    location: fields.location.trim(),
  };
}

export interface ManualEventInput extends Omit<
  EditableFields,
  "reminderMinutes"
> {
  date: DateKey;
  repeatsWeekly: boolean;
  /** Missing means no reminder. */
  reminderMinutes?: number | null;
}

/** The reminder as a one-time event stores it: left out when there's none. */
function reminderOf(minutes: number | null | undefined): {
  reminderMinutes?: number;
} {
  const valid = reminderMinutesOf(minutes);
  return valid === null ? {} : { reminderMinutes: valid };
}

/** Returns a message explaining what to fix, or null when the input is fine. */
export function validateManualEvent(input: ManualEventInput): string | null {
  if (!input.title.trim()) {
    return "Give the event a name.";
  }
  if (!isValidDateKey(input.date)) {
    return "Pick a date.";
  }
  if (!isValidClockTime(input.startTime) || !isValidClockTime(input.endTime)) {
    return "Set a start and an end time.";
  }
  if (toMinutes(input.endTime) <= toMinutes(input.startTime)) {
    return "The end time needs to be after the start time.";
  }
  return null;
}

export function manualEventFromInput(
  input: ManualEventInput,
  id = createEventId(),
): ScheduleEvent {
  const event: ScheduleEvent = {
    id,
    source: "manual",
    category: input.category,
    title: input.title.trim(),
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    ...reminderOf(input.reminderMinutes),
  };
  const location = input.location.trim();
  if (location) {
    event.location = location;
  }
  if (input.repeatsWeekly) {
    event.repeat = { weekdays: [weekdayOf(input.date)] };
  }
  return event;
}
