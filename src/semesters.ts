import { addDays } from "./dates";
import { courseOf, semesterDates, type ClassDates } from "./schedule";
import type { DateKey, ScheduleEvent } from "./types";

/** One semester of imported classes, e.g. "Spring 2027", Jan 19 to May 5. */
export interface Semester extends ClassDates {
  name: string;
}

/**
 * Names the semester a class belongs to from the first day it meets. The
 * cut-offs follow UIUC's calendar: Spring classes (second-half ones too) start
 * by late March and Summer ones in mid-May or later; Fall classes (second-half
 * ones too) start by late October and Winter session in late December.
 */
export function semesterName(firstClassDay: DateKey): string {
  const year = Number(firstClassDay.slice(0, 4));
  const monthAndDay = firstClassDay.slice(5);
  if (monthAndDay < "05-10") {
    return `Spring ${year}`;
  }
  if (monthAndDay < "08-01") {
    return `Summer ${year}`;
  }
  if (monthAndDay < "12-10") {
    return `Fall ${year}`;
  }
  return `Winter ${year}–${String(year + 1).slice(2)}`;
}

/** The semesters that have imported classes, newest first. */
export function semestersIn(events: ScheduleEvent[]): Semester[] {
  const classesByName = new Map<string, ScheduleEvent[]>();
  for (const event of events) {
    if (event.source !== "import") {
      continue;
    }
    const name = semesterName(event.date);
    classesByName.set(name, [...(classesByName.get(name) ?? []), event]);
  }
  return [...classesByName]
    .map(([name, classes]) => ({ name, ...semesterDates(classes)! }))
    .sort((a, b) => b.firstDate.localeCompare(a.firstDate));
}

/** The semester the week starting on `weekStart` is part of, or null between semesters. */
export function semesterOfWeek(
  semesters: Semester[],
  weekStart: DateKey,
): Semester | null {
  const weekEnd = addDays(weekStart, 6);
  // "YYYY-MM-DD" strings sort the same way the dates do.
  return (
    semesters.find(
      (semester) =>
        semester.firstDate <= weekEnd && semester.lastDate >= weekStart,
    ) ?? null
  );
}

/**
 * The day to show when a semester is picked: today while it is under way,
 * otherwise its first day of classes.
 */
export function semesterStartingPoint(
  semester: Semester,
  today: DateKey,
): DateKey {
  return today >= semester.firstDate && today <= semester.lastDate
    ? today
    : semester.firstDate;
}

/**
 * The courses with classes in a semester, for the Courses filter: "CS 124",
 * "ECON 202", … in order. None between semesters.
 */
export function coursesIn(
  events: ScheduleEvent[],
  semester: Semester | null,
): string[] {
  if (!semester) {
    return [];
  }
  const courses = new Set<string>();
  for (const event of events) {
    const course = courseOf(event);
    if (course && semesterName(event.date) === semester.name) {
      courses.add(course);
    }
  }
  return [...courses].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
}
