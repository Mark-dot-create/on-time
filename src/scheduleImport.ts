import { formatMonthDay, formatWeekdayShort, startOfWeek } from "./dates";
import { replaceImportedClasses, semesterDates } from "./schedule";
import type { DateKey, ScheduleEvent } from "./types";

/** What importing a class schedule does to the calendar. */
export interface ImportResult {
  events: ScheduleEvent[];
  /** The week to show next, so the new classes are on screen. */
  weekStart: DateKey;
  /** What happened, for the confirmation message. */
  message: string;
}

/** "Tue, Jan 19". */
function formatDay(date: DateKey): string {
  return `${formatWeekdayShort(date)}, ${formatMonthDay(date)}`;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * Brings a freshly imported schedule (`classes`, at least one) into the
 * calendar. A semester that hasn't started or is already over opens on its
 * first week of classes, because this week would look as if nothing came in.
 */
export function importClasses(
  events: ScheduleEvent[],
  classes: ScheduleEvent[],
  today: DateKey,
): ImportResult {
  const nextEvents = replaceImportedClasses(events, classes);
  // Classes from other semesters pass through untouched, as the same objects.
  const classesBefore = events.filter((event) => event.source === "import");
  const earlierClassCount = classesBefore.filter((event) =>
    nextEvents.includes(event),
  ).length;
  const replacedSome = earlierClassCount < classesBefore.length;
  const ownEventCount = events.filter(
    (event) => event.source === "manual",
  ).length;

  const semester = semesterDates(classes);
  const notStarted = semester !== null && today < semester.firstDate;
  const over = semester !== null && today > semester.lastDate;

  const courseCount = new Set(
    classes.map((event) => event.courseCode ?? event.title),
  ).size;
  let message = `${replacedSome ? "Updated" : "Imported"} ${plural(courseCount, "course")}`;
  if (semester && notStarted) {
    message += `, starting ${formatDay(semester.firstDate)}`;
  } else if (semester && over) {
    message += `, which ended ${formatDay(semester.lastDate)}`;
  }
  const kept = [
    ...(earlierClassCount ? ["earlier classes"] : []),
    ...(ownEventCount ? [plural(ownEventCount, "other event")] : []),
  ];
  if (kept.length > 0) {
    message += ` · kept your ${kept.join(" and ")}`;
  }

  return {
    events: nextEvents,
    weekStart: startOfWeek(
      semester && (notStarted || over) ? semester.firstDate : today,
    ),
    message,
  };
}
