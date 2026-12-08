import { formatMonthDay, formatWeekdayLong } from "./dates";
import { restoreDay, skipDay, type Occurrence } from "./schedule";
import type { ScheduleEvent } from "./types";

/** What swiping an event to the left does to it. */
export type SwipeKind = "cancel" | "restore" | "done" | "not-done";

/** The swipes that change the calendar itself; the other two check homework off or on. */
export type CalendarSwipeKind = Exclude<SwipeKind, "done" | "not-done">;

/** The word on the button a swipe uncovers. */
export const SWIPE_LABELS: Record<SwipeKind, string> = {
  cancel: "Cancel",
  restore: "Restore",
  done: "Done",
  "not-done": "Not done",
};

/**
 * What a swipe does to this event on this day. A swipe never deletes (Mark's
 * choice); deleting is in the form. An event is canceled that day, crossed
 * out, and a canceled day comes back. Homework, from Canvas or a task Mark
 * added, is checked off instead.
 */
export function swipeKind(occurrence: Occurrence): SwipeKind {
  const { event } = occurrence;
  if (event.category === "homework") {
    return event.done ? "not-done" : "done";
  }
  return occurrence.skipped ? "restore" : "cancel";
}

/** The calendar after a swipe, and what to say about it and about undoing it. */
export interface SwipeChange {
  events: ScheduleEvent[];
  message: string;
  undoneMessage: string;
}

export function swipeChange(
  events: ScheduleEvent[],
  occurrence: Occurrence,
  kind: CalendarSwipeKind,
): SwipeChange {
  const { event, date, name } = occurrence;
  const canceled = `Canceled ${name} on ${formatWeekdayLong(date)}, ${formatMonthDay(date)}`;
  const back = `${name} is back on ${formatMonthDay(date)}`;
  const changed =
    kind === "cancel" ? skipDay(event, date) : restoreDay(event, date);
  return {
    events: events.map((other) => (other.id === event.id ? changed : other)),
    message: kind === "cancel" ? canceled : back,
    undoneMessage: kind === "cancel" ? back : canceled,
  };
}

/**
 * Undo: puts the event back the way it was before a change, in the calendar
 * as it is now, so anything else that changed in the meantime is kept. An
 * event that was deleted is added back.
 */
export function putBack(
  events: ScheduleEvent[],
  before: ScheduleEvent,
): ScheduleEvent[] {
  return events.some((event) => event.id === before.id)
    ? events.map((event) => (event.id === before.id ? before : event))
    : [...events, before];
}
