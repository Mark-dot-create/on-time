import { describe, expect, it } from "vitest";
import { taskFromInput } from "./homework";
import {
  manualEventFromInput,
  seriesFields,
  skipDay,
  updateDay,
} from "./schedule";
import type { Category, ScheduleEvent } from "./types";
import { weekHours, weekHoursText } from "./weekHours";

/** Monday, Dec 7, 2026. */
const WEEK = "2026-12-07";

/** ECON 202 on Mondays, Wednesdays, and Fridays, 50 minutes, since the week before. */
const econ: ScheduleEvent = {
  ...manualEventFromInput({
    title: "ECON 202",
    category: "class",
    date: "2026-11-30",
    startTime: "11:00",
    endTime: "11:50",
    location: "",
    repeatsWeekly: true,
  }),
  repeat: { weekdays: [1, 3, 5] },
};

function oneTime(
  title: string,
  category: Category,
  date: string,
  startTime: string,
  endTime: string,
): ScheduleEvent {
  return manualEventFromInput({
    title,
    category,
    date,
    startTime,
    endTime,
    location: "",
    repeatsWeekly: false,
  });
}

function task(title: string, date: string, done = false): ScheduleEvent {
  const event = taskFromInput({ title, date, dueTime: "23:59" });
  return done ? { ...event, done: true } : event;
}

describe("weekHours", () => {
  it("counts a weekly class once for each day it meets that week", () => {
    expect(weekHours([econ], WEEK).minutes.class).toBe(150);
  });

  it("adds exactly 2 h to Work for a 2-hour shift", () => {
    const before = weekHours([econ], WEEK).minutes.work;
    const shift = oneTime("Target", "work", "2026-12-12", "10:00", "12:00");
    expect(weekHours([econ, shift], WEEK).minutes.work).toBe(before + 120);
  });

  it("leaves out canceled days and counts a class meeting marked as an exam as an exam", () => {
    const canceledWednesday = skipDay(econ, "2026-12-09");
    const examFriday = updateDay(canceledWednesday, "2026-12-11", {
      ...seriesFields(econ),
      category: "exam",
    });
    const hours = weekHours([examFriday], WEEK);
    expect(hours.minutes.class).toBe(50);
    expect(hours.minutes.exam).toBe(50);
  });

  it("counts only the week asked for", () => {
    const nextWeek = oneTime("Shift", "work", "2026-12-14", "09:00", "17:00");
    const lastWeek = oneTime("Shift", "work", "2026-12-06", "09:00", "17:00");
    expect(weekHours([nextWeek, lastWeek], WEEK).minutes.work).toBe(0);
  });

  it("counts homework due that week instead of timing it", () => {
    const hours = weekHours(
      [
        task("Problem set 9", "2026-12-08"),
        task("Essay", "2026-12-10", true),
        task("Next week's quiz", "2026-12-15"),
      ],
      WEEK,
    );
    expect(hours.minutes.homework).toBe(0);
    expect(hours.homeworkDue).toBe(1);
    expect(hours.homeworkTotal).toBe(2);
  });
});

describe("weekHoursText", () => {
  it("writes hours and minutes, and nothing for a kind the week doesn't have", () => {
    const hours = weekHours([econ], WEEK);
    expect(weekHoursText(hours, "class")).toBe("2 h 30 min");
    expect(weekHoursText(hours, "work")).toBe("");
  });

  it("says how much homework is due, all done, or nothing", () => {
    const due = weekHours(
      [task("A", "2026-12-08"), task("B", "2026-12-09")],
      WEEK,
    );
    expect(weekHoursText(due, "homework")).toBe("2 due");
    const done = weekHours([task("A", "2026-12-08", true)], WEEK);
    expect(weekHoursText(done, "homework")).toBe("all done");
    expect(weekHoursText(weekHours([], WEEK), "homework")).toBe("");
  });
});
