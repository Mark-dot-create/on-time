import { addDays, formatClockTime, formatDuration, toMinutes } from "./dates";
import { occurrencesOn } from "./schedule";
import { CATEGORY_LABELS, type DateKey, type ScheduleEvent } from "./types";
import { MAX_REMINDER_MINUTES } from "./validation";

/** The choices in the event form's Reminder list, in minutes before the start. */
export const REMINDER_CHOICES: readonly (number | null)[] = [
  null,
  0,
  5,
  10,
  15,
  30,
  60,
  120,
  MAX_REMINDER_MINUTES,
];

/** 15 → "15 min before", 0 → "At start", 1440 → "1 day before", null → "None". */
export function reminderLabel(minutes: number | null): string {
  if (minutes === null) {
    return "None";
  }
  if (minutes === 0) {
    return "At start";
  }
  return minutes === MAX_REMINDER_MINUTES
    ? "1 day before"
    : `${formatDuration(minutes)} before`;
}

/** One "starts soon" notification for an event Mark set a reminder on. */
export interface EventReminder {
  /** The same for every run that finds this reminder, so it's sent only once. */
  key: string;
  title: string;
  body: string;
  /** Opens the app on this event's details. */
  url: string;
}

/** Closer than this, the notification counts down ("in 2 h"); farther, it gives the time. */
const COUNTDOWN_MINUTES = 3 * 60;

/**
 * The event reminders that should go out right now: from the chosen time
 * before an event until it starts. A reminder the server missed (or one set
 * after its time had passed) still goes out once, saying how long is left.
 * Tomorrow's events are looked at too, for reminders that go off the day
 * before. Canceled days have none.
 */
export function eventRemindersDue(
  events: ScheduleEvent[],
  today: DateKey,
  nowMinutes: number,
  sent: ReadonlySet<string> = new Set(),
): EventReminder[] {
  return [today, addDays(today, 1)].flatMap((date, daysAhead) =>
    occurrencesOn(events, date).flatMap((occurrence) => {
      const before = occurrence.reminderMinutes;
      if (before === null || occurrence.skipped) {
        return [];
      }
      // Counted from the start of today, so tomorrow's 9:00 is 1440 + 540.
      const start = daysAhead * 24 * 60 + toMinutes(occurrence.startTime);
      // The minutes are part of the key, so choosing a new time sends again.
      const key = `${date} ${occurrence.startTime} ${occurrence.event.id} remind ${before}`;
      if (nowMinutes < start - before || nowMinutes > start || sent.has(key)) {
        return [];
      }
      const left = start - nowMinutes;
      const startText = formatClockTime(occurrence.startTime);
      const when =
        left === 0
          ? "now"
          : left < COUNTDOWN_MINUTES
            ? `in ${formatDuration(left)}`
            : `${daysAhead === 1 ? "tomorrow " : ""}at ${startText}`;
      const where = occurrence.location ? ` · ${occurrence.location}` : "";
      const link = new URLSearchParams({
        open: "event",
        id: occurrence.event.id,
        date,
      });
      return [
        {
          key,
          title: `${occurrence.name} starts ${when}`,
          body: `${CATEGORY_LABELS[occurrence.category]} · ${startText}–${formatClockTime(occurrence.endTime)}${where}`,
          url: `/?${link}`,
        },
      ];
    }),
  );
}
