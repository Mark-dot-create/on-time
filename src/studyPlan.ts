import { addDays, daysBetween, fromMinutes, toMinutes } from "./dates";
import {
  createEventId,
  occurrencesOn,
  visibleOccurrencesOn,
  type Occurrence,
  type PhoneClock,
} from "./schedule";
import type { Category, ClockTime, DateKey, ScheduleEvent } from "./types";

/*
 * Finals study plan (Mark's choices, 2026-12-02): an exam can plan study time
 * from a total number of hours, the sessions are shown first and added with
 * Add, and Today counts down to exams coming up. The limits below are
 * Claude's defaults, open to change.
 */

/** Study sessions go between these times. */
export const STUDY_DAY_START: ClockTime = "09:00";
export const STUDY_DAY_END: ClockTime = "22:00";
/** Time kept clear before and after each event, so a session doesn't run into a class. */
export const STUDY_BREAK_MINUTES = 15;
/** The longest session; a bigger total is split into several. */
export const MAX_SESSION_MINUTES = 120;
/** How many days before an exam the sessions can be. The exam day itself is left out. */
export const STUDY_WINDOW_DAYS = 7;
/** The totals Mark can pick, in hours. */
export const STUDY_HOUR_CHOICES: readonly number[] = [1, 2, 3, 4, 6, 8, 10, 12];
export const DEFAULT_STUDY_HOURS = 6;
/** How far ahead Today's "Exams coming up" looks. */
export const EXAM_LOOK_AHEAD_DAYS = 28;

/** Sessions start on a quarter hour, like the week grid's drags. */
const QUARTER = 15;

export interface StudySession {
  date: DateKey;
  startTime: ClockTime;
  endTime: ClockTime;
}

export interface StudyPlan {
  /** Earliest first. */
  sessions: StudySession[];
  /** Minutes of the total that found no free time; 0 when it all fits. */
  unplannedMinutes: number;
}

/** A stretch of a day in minutes after midnight, start included, end not. */
type Span = [start: number, end: number];

/**
 * Splits the total into as few sessions as fit MAX_SESSION_MINUTES, as equal
 * as quarter hours allow, longest first: 6 h is 2 h + 2 h + 2 h, 3 h is 1 h 30
 * min twice.
 */
export function sessionLengths(totalMinutes: number): number[] {
  const quarters = Math.round(totalMinutes / QUARTER);
  if (quarters <= 0) {
    return [];
  }
  const count = Math.ceil((quarters * QUARTER) / MAX_SESSION_MINUTES);
  const base = Math.floor(quarters / count);
  const extra = quarters - base * count;
  return Array.from(
    { length: count },
    (_, index) => (base + (index < extra ? 1 : 0)) * QUARTER,
  );
}

/** Rounds up to the next quarter hour: 11:05 → 11:15. */
function roundUpToQuarter(minutes: number): number {
  return Math.ceil(minutes / QUARTER) * QUARTER;
}

/**
 * When the day is busy, each event padded by the break. Everything counts,
 * events hidden under Show included, except homework (its block only marks a
 * due time) and canceled days.
 */
function busySpans(events: ScheduleEvent[], date: DateKey): Span[] {
  return occurrencesOn(events, date)
    .filter(
      (occurrence) => !occurrence.skipped && occurrence.category !== "homework",
    )
    .map((occurrence): Span => [
      toMinutes(occurrence.startTime) - STUDY_BREAK_MINUTES,
      toMinutes(occurrence.endTime) + STUDY_BREAK_MINUTES,
    ]);
}

/** The free stretches of a day between STUDY_DAY_START and STUDY_DAY_END, not before `earliest`. */
function freeSpans(busy: Span[], earliest: number): Span[] {
  const dayEnd = toMinutes(STUDY_DAY_END);
  let cursor = roundUpToQuarter(Math.max(toMinutes(STUDY_DAY_START), earliest));
  const free: Span[] = [];
  for (const [start, end] of [...busy].sort((a, b) => a[0] - b[0])) {
    if (start > cursor) {
      free.push([cursor, Math.min(start, dayEnd)]);
    }
    cursor = Math.max(cursor, roundUpToQuarter(end));
  }
  free.push([cursor, dayEnd]);
  return free.filter(([start, end]) => end > start);
}

/**
 * Picks `count` of the days, spread out evenly and ending with the last one,
 * so study builds up to the exam: 3 of 7 days are the 2nd, 5th, and 7th.
 */
function spreadOut<T>(days: T[], count: number): T[] {
  if (days.length <= count) {
    return days;
  }
  return Array.from(
    { length: count },
    (_, index) => days[Math.round(((index + 1) * days.length) / count) - 1],
  );
}

/**
 * Suggests study sessions for an exam: the total split into sessions of up to
 * 2 hours, in free time on the 7 days before it (not before now), at most one
 * a day. A day gets a second only when there aren't enough free days, latest
 * days first. Each session is the earliest free time that fits on its day.
 */
export function planStudySessions(
  events: ScheduleEvent[],
  examDate: DateKey,
  totalMinutes: number,
  today: DateKey,
  nowMinutes: number,
): StudyPlan {
  const remaining = sessionLengths(totalMinutes);
  const firstDay =
    addDays(examDate, -STUDY_WINDOW_DAYS) > today
      ? addDays(examDate, -STUDY_WINDOW_DAYS)
      : today;
  const days: DateKey[] = [];
  for (let day = firstDay; day < examDate; day = addDays(day, 1)) {
    days.push(day);
  }
  const busy = new Map(days.map((day) => [day, busySpans(events, day)]));
  const earliestOn = (day: DateKey) => (day === today ? nowMinutes : 0);

  /** Where a session of this length would go on the day, or null if it doesn't fit. */
  const slotOn = (day: DateKey, minutes: number): number | null => {
    const span = freeSpans(busy.get(day)!, earliestOn(day)).find(
      ([start, end]) => end - start >= minutes,
    );
    return span ? span[0] : null;
  };

  const sessions: StudySession[] = [];
  const place = (day: DateKey, start: number, minutes: number) => {
    sessions.push({
      date: day,
      startTime: fromMinutes(start),
      endTime: fromMinutes(start + minutes),
    });
    // The next session on this day keeps a break from this one too.
    busy
      .get(day)!
      .push([
        start - STUDY_BREAK_MINUTES,
        start + minutes + STUDY_BREAK_MINUTES,
      ]);
  };

  // First round: one session a day, on days spread out before the exam. The
  // longest session comes first, so a day with room for it has room for any.
  const longest = remaining[0] ?? 0;
  const roomyDays = days.filter((day) => slotOn(day, longest) !== null);
  for (const day of spreadOut(roomyDays, remaining.length)) {
    const minutes = remaining.shift()!;
    place(day, slotOn(day, minutes)!, minutes);
  }
  // Not enough free days: one more a day each round, closest to the exam first.
  let placedAny = true;
  while (remaining.length > 0 && placedAny) {
    placedAny = false;
    for (const day of [...days].reverse()) {
      if (remaining.length === 0) {
        break;
      }
      const start = slotOn(day, remaining[0]);
      if (start !== null) {
        place(day, start, remaining[0]);
        remaining.shift();
        placedAny = true;
      }
    }
  }

  sessions.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      toMinutes(a.startTime) - toMinutes(b.startTime),
  );
  return {
    sessions,
    unplannedMinutes: remaining.reduce((sum, minutes) => sum + minutes, 0),
  };
}

/** What a study session for this exam is called: "Study for ECON 202 Final". */
export function studyTitle(exam: Occurrence): string {
  // The event form allows names up to 80 characters.
  return `Study for ${exam.name}`.slice(0, 80);
}

/**
 * The sessions as Mark's own events, so they can be edited, dragged, and
 * deleted like any other. Personal, with no place or reminder.
 */
export function studyEvents(
  exam: Occurrence,
  sessions: StudySession[],
): ScheduleEvent[] {
  return sessions.map((session) => ({
    id: createEventId(),
    source: "manual",
    category: "personal",
    title: studyTitle(exam),
    date: session.date,
    startTime: session.startTime,
    endTime: session.endTime,
  }));
}

/**
 * Minutes of study already on the calendar for this exam: one-time events
 * with its study title in the days before it.
 */
export function plannedStudyMinutes(
  events: ScheduleEvent[],
  exam: Occurrence,
): number {
  const title = studyTitle(exam);
  const firstDay = addDays(exam.date, -STUDY_WINDOW_DAYS);
  return events
    .filter(
      (event) =>
        event.source === "manual" &&
        !event.repeat &&
        event.title === title &&
        event.date >= firstDay &&
        event.date < exam.date,
    )
    .reduce(
      (sum, event) =>
        sum + toMinutes(event.endTime) - toMinutes(event.startTime),
      0,
    );
}

/** "Today", "Tomorrow", or "In 9 days". */
export function examCountdown(examDate: DateKey, today: DateKey): string {
  const days = daysBetween(today, examDate);
  if (days <= 0) {
    return "Today";
  }
  return days === 1 ? "Tomorrow" : `In ${days} days`;
}

/** Whether the exam is still ahead (or happening), so planning and counting down make sense. */
export function isExamAhead(
  exam: Occurrence,
  today: DateKey,
  nowMinutes: number,
): boolean {
  return (
    exam.date > today ||
    (exam.date === today && toMinutes(exam.endTime) > nowMinutes)
  );
}

/**
 * Exams in the next four weeks that haven't ended, soonest first, for Today.
 * Like the rest of Today, it follows Show and Courses, skips canceled days,
 * and is on the phone's clock when given one.
 */
export function upcomingExams(
  events: ScheduleEvent[],
  today: DateKey,
  nowMinutes: number,
  hidden: ReadonlySet<Category> = new Set(),
  hiddenCourses: ReadonlySet<string> = new Set(),
  clock?: PhoneClock,
): Occurrence[] {
  const exams: Occurrence[] = [];
  for (let ahead = 0; ahead <= EXAM_LOOK_AHEAD_DAYS; ahead++) {
    const date = addDays(today, ahead);
    exams.push(
      ...visibleOccurrencesOn(
        events,
        date,
        hidden,
        hiddenCourses,
        clock,
      ).filter(
        (occurrence) =>
          occurrence.category === "exam" &&
          !occurrence.skipped &&
          isExamAhead(occurrence, today, nowMinutes),
      ),
    );
  }
  return exams;
}
