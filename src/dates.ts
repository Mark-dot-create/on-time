import type { ClockTime, DateKey } from "./types";

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function toDateKey(date: Date): DateKey {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Whether a name such as "America/Chicago" is a time zone this browser or server knows. */
export function isTimeZone(name: unknown): name is string {
  if (typeof name !== "string" || !name) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** "Central Time" for "America/Chicago", "China Standard Time" for "Asia/Shanghai". */
export function timeZoneName(timeZone: string): string {
  return (
    new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longGeneric" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value ?? timeZone
  );
}

/** The time zone this device is in right now, e.g. "America/Los_Angeles" on a trip. */
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * The date and clock time at this moment in a time zone such as
 * "America/Chicago". The server needs it: its own clock runs on UTC, where 8 pm
 * in Illinois is already tomorrow. Throws if the time zone doesn't exist.
 */
export function dateTimeIn(
  moment: Date,
  timeZone: string,
): { date: DateKey; time: ClockTime } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(moment);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}`,
  };
}

/**
 * The moment a date and clock time happen in a time zone: 10:55 on
 * 2026-11-17 in "America/Chicago" is 16:55 UTC. Throws if the time zone
 * doesn't exist.
 */
export function instantIn(
  date: DateKey,
  time: ClockTime,
  timeZone: string,
): Date {
  const asIfUtc = (day: DateKey, clock: ClockTime) => {
    const [year, month, dayOfMonth] = day.split("-").map(Number);
    const [hour, minute] = clock.split(":").map(Number);
    return Date.UTC(year, month - 1, dayOfMonth, hour, minute);
  };
  const wanted = asIfUtc(date, time);
  // How far the zone's clock is from UTC at a moment, from what it reads then.
  const offsetAt = (moment: number) => {
    const local = dateTimeIn(new Date(moment), timeZone);
    return asIfUtc(local.date, local.time) - moment;
  };
  // Asked twice, so a clock change between the guess and the answer is caught.
  return new Date(wanted - offsetAt(wanted - offsetAt(wanted)));
}

/**
 * Builds a local Date at midnight. Never use new Date("2026-10-19") for this:
 * it is read as midnight UTC, which is still October 18 in Illinois.
 */
export function fromDateKey(key: DateKey): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function isValidDateKey(value: string): boolean {
  return (
    DATE_KEY_PATTERN.test(value) && toDateKey(fromDateKey(value)) === value
  );
}

export function isValidClockTime(value: string): boolean {
  return CLOCK_TIME_PATTERN.test(value);
}

export function addDays(key: DateKey, days: number): DateKey {
  const date = fromDateKey(key);
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

/** How many days from `from` to `to`: 1 for tomorrow, negative for the past. */
export function daysBetween(from: DateKey, to: DateKey): number {
  // Rounded, because a day with a clock change is 23 or 25 hours long.
  return Math.round(
    (fromDateKey(to).getTime() - fromDateKey(from).getTime()) / 86_400_000,
  );
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(key: DateKey): number {
  return fromDateKey(key).getDay();
}

/** The Monday of the week that contains the given day. */
export function startOfWeek(key: DateKey): DateKey {
  const daysSinceMonday = (weekdayOf(key) + 6) % 7;
  return addDays(key, -daysSinceMonday);
}

/** Whether the day falls in the Monday–Sunday week starting on weekStart. */
export function isInWeek(key: DateKey, weekStart: DateKey): boolean {
  return key >= weekStart && key <= addDays(weekStart, 6);
}

/** The seven days of the week starting on the given Monday. */
export function daysOfWeek(weekStart: DateKey): DateKey[] {
  return Array.from({ length: 7 }, (_, offset) => addDays(weekStart, offset));
}

/** The first day of the month the day falls in. */
export function startOfMonth(key: DateKey): DateKey {
  return `${key.slice(0, 8)}01`;
}

/** The first day of the month that is `months` after (or before) the given one. */
export function addMonths(monthStart: DateKey, months: number): DateKey {
  const date = fromDateKey(startOfMonth(monthStart));
  date.setMonth(date.getMonth() + months);
  return toDateKey(date);
}

/**
 * The month as a small calendar shows it: six Monday–Sunday weeks, starting
 * with the week the 1st falls in. Always six, so the calendar never changes height.
 */
export function monthGrid(monthStart: DateKey): DateKey[][] {
  const firstMonday = startOfWeek(monthStart);
  return Array.from({ length: 6 }, (_, week) =>
    daysOfWeek(addDays(firstMonday, week * 7)),
  );
}

export function toMinutes(time: ClockTime): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** 645 → "10:45". Wraps past midnight: 1450 → "00:10", -5 → "23:55". */
export function fromMinutes(minutes: number): ClockTime {
  const wrapped = ((minutes % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(wrapped / 60))}:${pad2(wrapped % 60)}`;
}

/** "09:05" → "9:05", "14:00" → "14:00". 24-hour, like Mark's Outlook. */
export function formatClockTime(time: ClockTime): string {
  return time.replace(/^0(\d)/, "$1");
}

/** 27 → "27 min", 60 → "1 h", 95 → "1 h 35 min". */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${rest} min`;
  }
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

const monthDay = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});
const monthShort = new Intl.DateTimeFormat("en-US", { month: "short" });
const monthYear = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});
const fullDate = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});
const weekdayLong = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const weekdayShort = new Intl.DateTimeFormat("en-US", { weekday: "short" });

export function formatMonthDay(key: DateKey): string {
  return monthDay.format(fromDateKey(key));
}

/** "Oct". */
export function formatMonthShort(key: DateKey): string {
  return monthShort.format(fromDateKey(key));
}

/** "October 2026". */
export function formatMonthYear(key: DateKey): string {
  return monthYear.format(fromDateKey(key));
}

/** "Friday, October 23, 2026". */
export function formatFullDate(key: DateKey): string {
  return fullDate.format(fromDateKey(key));
}

export function formatWeekdayLong(key: DateKey): string {
  return weekdayLong.format(fromDateKey(key));
}

export function formatWeekdayShort(key: DateKey): string {
  return weekdayShort.format(fromDateKey(key));
}

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** [2, 4] → "Tuesday and Thursday"; [1, 3, 5] → "Monday, Wednesday, and Friday". */
export function formatWeekdayList(weekdays: number[]): string {
  const names = [...weekdays].sort().map((weekday) => WEEKDAY_NAMES[weekday]);
  if (names.length <= 2) {
    return names.join(" and ");
  }
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

/**
 * "Oct 12 – 18" (or "Sep 28 – Oct 4" when the week spans two months) and the
 * year, kept apart so phones can leave the year out.
 */
export function formatWeekRange(weekStart: DateKey): {
  days: string;
  year: number;
} {
  const weekEnd = addDays(weekStart, 6);
  const start = fromDateKey(weekStart);
  const end = fromDateKey(weekEnd);
  const endText =
    start.getMonth() === end.getMonth()
      ? String(end.getDate())
      : formatMonthDay(weekEnd);
  return {
    days: `${formatMonthDay(weekStart)} – ${endText}`,
    year: end.getFullYear(),
  };
}
