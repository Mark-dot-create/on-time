import { daysOfWeek, formatDuration, toMinutes } from "./dates";
import { occurrencesOn, type PhoneClock } from "./schedule";
import type { Category, DateKey, ScheduleEvent } from "./types";

/** What the week on screen holds, for the numbers beside Show in the sidebar. */
export interface WeekHours {
  /** Minutes of each kind of event. Homework stays at 0: it's counted instead. */
  minutes: Record<Category, number>;
  /**
   * Homework and tasks due this week that aren't checked off. Homework blocks
   * are a made-up 50 minutes, so they're counted, not timed (Mark's choice).
   */
  homeworkDue: number;
  /** Homework and tasks due this week, checked off or not. */
  homeworkTotal: number;
}

/**
 * Adds up the week starting `weekStart`, day by day as the week shows it, so a
 * weekly class counts once for each day it meets. Canceled days don't count,
 * and a class meeting marked as an exam counts as an exam. Kinds and courses
 * switched off in the sidebar still count: the numbers are about the week, not
 * about what's drawn.
 */
export function weekHours(
  events: ScheduleEvent[],
  weekStart: DateKey,
  clock?: PhoneClock,
): WeekHours {
  const minutes: Record<Category, number> = {
    class: 0,
    homework: 0,
    work: 0,
    exam: 0,
    meeting: 0,
    personal: 0,
  };
  let homeworkDue = 0;
  let homeworkTotal = 0;
  for (const day of daysOfWeek(weekStart)) {
    for (const occurrence of occurrencesOn(events, day, clock)) {
      if (occurrence.skipped) {
        continue;
      }
      if (occurrence.category === "homework") {
        homeworkTotal += 1;
        if (!occurrence.event.done) {
          homeworkDue += 1;
        }
        continue;
      }
      minutes[occurrence.category] += Math.max(
        0,
        toMinutes(occurrence.endTime) - toMinutes(occurrence.startTime),
      );
    }
  }
  return { minutes, homeworkDue, homeworkTotal };
}

/**
 * The number beside a kind of event under Show: "13 h 20 min", or "3 due" and
 * "all done" beside Homework; empty when the week has none of it.
 */
export function weekHoursText(hours: WeekHours, category: Category): string {
  if (category === "homework") {
    if (hours.homeworkTotal === 0) {
      return "";
    }
    return hours.homeworkDue === 0 ? "all done" : `${hours.homeworkDue} due`;
  }
  const minutes = hours.minutes[category];
  return minutes === 0 ? "" : formatDuration(minutes);
}
