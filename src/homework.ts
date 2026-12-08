import {
  addDays,
  fromMinutes,
  isValidClockTime,
  isValidDateKey,
  toMinutes,
} from "./dates";
import { createEventId } from "./schedule";
import type { ClockTime, DateKey, ScheduleEvent } from "./types";

/** A homework block ends at the due time; as tall as a class, so its title fits. */
const HOMEWORK_BLOCK_MINUTES = 50;

/** When a homework block starts on the week, given when it's due. */
export function homeworkStartTime(dueTime: ClockTime): ClockTime {
  return fromMinutes(Math.max(0, toMinutes(dueTime) - HOMEWORK_BLOCK_MINUTES));
}

/** What Mark types to add their own task to the homework list. */
export interface TaskInput {
  title: string;
  date: DateKey;
  dueTime: ClockTime;
}

/** Returns a message explaining what to fix, or null when the task is fine. */
export function validateTask(input: TaskInput): string | null {
  if (!input.title.trim()) {
    return "Give the task a name.";
  }
  if (!isValidDateKey(input.date)) {
    return "Pick a due date.";
  }
  if (!isValidClockTime(input.dueTime)) {
    return "Set a due time.";
  }
  // A block can't end at the very start of the day it's drawn on.
  if (toMinutes(input.dueTime) === 0) {
    return "Pick a time after midnight, or 23:59 for the end of the day.";
  }
  return null;
}

/**
 * Mark's own task is homework they added by hand, so it gets the same list,
 * Past due group, check-off box, and week block as Canvas homework. Unlike
 * Canvas homework it survives a Canvas refresh, because its source is "manual".
 */
export function taskFromInput(
  input: TaskInput,
  id = createEventId(),
): ScheduleEvent {
  return {
    id,
    source: "manual",
    category: "homework",
    title: input.title.trim(),
    date: input.date,
    startTime: homeworkStartTime(input.dueTime),
    endTime: input.dueTime,
  };
}

/** The same task with new details; a checked-off task stays checked off. */
export function updateTask(
  task: ScheduleEvent,
  input: TaskInput,
): ScheduleEvent {
  const updated = taskFromInput(input, task.id);
  return task.done ? { ...updated, done: true } : updated;
}

/** One day in the homework list. */
export interface HomeworkDay {
  date: DateKey;
  /** Soonest due first. */
  items: ScheduleEvent[];
}

/**
 * Homework due from today on, grouped by day, soonest first. Checked-off
 * homework stays in its day until that day is over.
 */
export function upcomingHomework(
  events: ScheduleEvent[],
  today: DateKey,
): HomeworkDay[] {
  const upcoming = events
    .filter((event) => event.category === "homework" && event.date >= today)
    .sort(byDueTime);
  const days: HomeworkDay[] = [];
  for (const event of upcoming) {
    const day = days.at(-1);
    if (day?.date === event.date) {
      day.items.push(event);
    } else {
      days.push({ date: event.date, items: [event] });
    }
  }
  return days;
}

/** How many days back unchecked homework stays in the Past due group. */
export const PAST_DUE_DAYS = 7;

/** Canvas's id stays the same when homework is fetched again; the app's id doesn't. */
export function homeworkKey(event: ScheduleEvent): string {
  return event.uid ?? event.id;
}

/**
 * Homework due in the last week, before today, that isn't checked off, oldest
 * first. Canvas doesn't say what was turned in, so older homework drops off
 * instead of piling up. Homework in `justChecked` stays (crossed out), so a
 * mistaken tap can be undone right there.
 */
export function pastDueHomework(
  events: ScheduleEvent[],
  today: DateKey,
  justChecked: ReadonlySet<string> = new Set(),
): ScheduleEvent[] {
  const oldest = addDays(today, -PAST_DUE_DAYS);
  return events
    .filter(
      (event) =>
        event.category === "homework" &&
        event.date >= oldest &&
        event.date < today &&
        (!event.done || justChecked.has(homeworkKey(event))),
    )
    .sort(byDueTime);
}

/** Soonest due first. */
function byDueTime(a: ScheduleEvent, b: ScheduleEvent): number {
  return (
    a.date.localeCompare(b.date) ||
    toMinutes(a.endTime) - toMinutes(b.endTime) ||
    a.title.localeCompare(b.title)
  );
}

/** How many of the listed assignments aren't checked off yet. */
export function countLeft(days: HomeworkDay[]): number {
  return days.flatMap((day) => day.items).filter((event) => !event.done).length;
}

/** Homework due today that isn't checked off, for the count on the homework button. */
export function countDueToday(days: HomeworkDay[], today: DateKey): number {
  return countLeft(days.filter((day) => day.date === today));
}

/** Not checked off, and its due time today has already passed. */
export function isLate(
  event: ScheduleEvent,
  today: DateKey,
  nowMinutes: number,
): boolean {
  return (
    !event.done && event.date === today && toMinutes(event.endTime) < nowMinutes
  );
}
