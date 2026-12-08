import { formatClockTime, formatMonthDay, formatWeekdayLong } from "./dates";
import {
  createEventId,
  deleteDay,
  updateDay,
  updateSeries,
  type Occurrence,
} from "./schedule";
import { putBack } from "./swipe";
import type {
  ClockTime,
  DateKey,
  EditableFields,
  ScheduleEvent,
} from "./types";

/** Where a dragged event lands. */
export interface NewTime {
  date: DateKey;
  startTime: ClockTime;
  endTime: ClockTime;
}

/** The calendar after an event was dragged, what to say about it, and what Undo needs. */
export interface Move {
  events: ScheduleEvent[];
  message: string;
  undoneMessage: string;
  /** The event as it was before. */
  before: ScheduleEvent;
  /** The one-day copy made when a repeating event moved to another day. */
  addedId?: string;
}

/**
 * The calendar after an event is dragged to a new time or day. It changes
 * right away, and only that day (Mark's choice): one of Mark's one-time events
 * simply moves; a day of a repeating event gets its own time; and a repeating
 * event dragged to another day leaves its own day (deleted, so Deleted days
 * can bring it back) and gets a one-day copy on the new one. Null when it
 * landed where it was.
 */
export function moveOccurrence(
  events: ScheduleEvent[],
  occurrence: Occurrence,
  to: NewTime,
  copyId: string = createEventId(),
): Move | null {
  const { event, date, name } = occurrence;
  if (
    to.date === date &&
    to.startTime === occurrence.startTime &&
    to.endTime === occurrence.endTime
  ) {
    return null;
  }
  const fields: EditableFields = {
    title: occurrence.title,
    category: occurrence.category,
    startTime: to.startTime,
    endTime: to.endTime,
    location: occurrence.location,
    reminderMinutes: occurrence.reminderMinutes,
  };
  const replace = (changed: ScheduleEvent) =>
    events.map((other) => (other.id === event.id ? changed : other));

  let nextEvents: ScheduleEvent[];
  let addedId: string | undefined;
  if (event.source === "manual" && !event.repeat) {
    // Any change to its one day is now part of the event itself.
    const { dayChanges: _oldDayChanges, ...moved } = updateSeries(
      event,
      fields,
    );
    nextEvents = replace({ ...moved, date: to.date });
  } else if (to.date === date) {
    nextEvents = replace(updateDay(event, date, fields));
  } else {
    addedId = copyId;
    nextEvents = [
      ...replace(deleteDay(event, date)),
      oneDayCopy(event, fields, to.date, copyId),
    ];
  }

  const only = event.repeat ? " only" : "";
  const landed =
    to.date === date
      ? `${name} is now ${timeText(to.startTime, to.endTime)} on ${dayText(date)}${only}`
      : `Moved ${name} to ${dayText(to.date)}, ${timeText(to.startTime, to.endTime)}${only}`;
  return {
    events: nextEvents,
    message: landed,
    undoneMessage: `${name} is back on ${dayText(date)}, ${timeText(occurrence.startTime, occurrence.endTime)}`,
    before: event,
    ...(addedId ? { addedId } : {}),
  };
}

/** Undo for a drag: the event goes back the way it was, and a one-day copy goes away. */
export function undoMove(events: ScheduleEvent[], move: Move): ScheduleEvent[] {
  return putBack(
    events.filter((event) => event.id !== move.addedId),
    move.before,
  );
}

/**
 * One of Mark's own one-time events, for a day of a repeating event moved to
 * another day. It keeps the course code, so it still reads "ECON 202" and
 * follows the Courses filter, and a re-import leaves it alone.
 */
function oneDayCopy(
  event: ScheduleEvent,
  fields: EditableFields,
  date: DateKey,
  id: string,
): ScheduleEvent {
  const location = fields.location.trim();
  return {
    id,
    source: "manual",
    category: fields.category,
    title: fields.title.trim(),
    ...(event.courseCode ? { courseCode: event.courseCode } : {}),
    ...(location ? { location } : {}),
    ...(fields.reminderMinutes === null
      ? {}
      : { reminderMinutes: fields.reminderMinutes }),
    date,
    startTime: fields.startTime,
    endTime: fields.endTime,
    ...(event.timeZone ? { timeZone: event.timeZone } : {}),
  };
}

/** "Thursday, Nov 19" */
function dayText(date: DateKey): string {
  return `${formatWeekdayLong(date)}, ${formatMonthDay(date)}`;
}

/** "11:00–12:15" */
function timeText(start: ClockTime, end: ClockTime): string {
  return `${formatClockTime(start)}–${formatClockTime(end)}`;
}
