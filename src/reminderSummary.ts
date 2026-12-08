import { addDays, formatClockTime } from "./dates";
import { isLate, pastDueHomework, upcomingHomework } from "./homework";
import type { DateKey, ScheduleEvent } from "./types";

/** What a notification says. */
export interface ReminderSummary {
  title: string;
  body: string;
}

/** A notification has room for about this many lines; more are counted instead. */
const MAX_LINES = 4;

/** "Problem set 7 (ECON 202)", so homework with a common name can be told apart. */
function itemName(homework: ScheduleEvent): string {
  const course = homework.courseCode ?? homework.courseName;
  return course ? `${homework.title} (${course})` : homework.title;
}

/**
 * The day's reminder: homework and tasks not checked off that are past due, due
 * today, or due tomorrow, most urgent first. Null when there are none, so a day
 * with nothing pressing stays quiet.
 */
export function reminderSummary(
  events: ScheduleEvent[],
  today: DateKey,
  nowMinutes: number,
): ReminderSummary | null {
  const days = upcomingHomework(events, today);
  const leftOn = (date: DateKey) =>
    days
      .find((day) => day.date === date)
      ?.items.filter((homework) => !homework.done) ?? [];

  const leftToday = leftOn(today);
  const lateToday = leftToday.filter((homework) =>
    isLate(homework, today, nowMinutes),
  );
  const pastDue = [...pastDueHomework(events, today), ...lateToday];
  const dueToday = leftToday.filter(
    (homework) => !lateToday.includes(homework),
  );
  const dueTomorrow = leftOn(addDays(today, 1));

  const lines = [
    ...pastDue.map((homework) => `Past due: ${itemName(homework)}`),
    ...dueToday.map(
      (homework) =>
        `Today ${formatClockTime(homework.endTime)}: ${itemName(homework)}`,
    ),
    ...dueTomorrow.map(
      (homework) =>
        `Tomorrow ${formatClockTime(homework.endTime)}: ${itemName(homework)}`,
    ),
  ];
  if (lines.length === 0) {
    return null;
  }

  const counts = [
    [pastDue.length, "past due"],
    [dueToday.length, "due today"],
    [dueTomorrow.length, "due tomorrow"],
  ] as const;
  const extra = lines.length - MAX_LINES;
  return {
    title: counts
      .filter(([count]) => count > 0)
      .map(([count, label]) => `${count} ${label}`)
      .join(", "),
    body: [
      ...lines.slice(0, MAX_LINES),
      ...(extra > 0 ? [`+${extra} more`] : []),
    ].join("\n"),
  };
}
