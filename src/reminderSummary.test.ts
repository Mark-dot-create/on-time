import { describe, expect, it } from "vitest";
import { taskFromInput } from "./homework";
import { reminderSummary } from "./reminderSummary";
import type { ScheduleEvent } from "./types";

const TODAY = "2026-11-06";
const TOMORROW = "2026-11-07";
const EIGHT_PM = 20 * 60;

function canvas(
  title: string,
  date: string,
  dueTime = "23:59",
  done = false,
): ScheduleEvent {
  return {
    id: title,
    source: "canvas",
    category: "homework",
    title,
    courseCode: "ECON 202",
    uid: `event-assignment-${title}`,
    date,
    startTime: "09:00",
    endTime: dueTime,
    done,
  };
}

const shift: ScheduleEvent = {
  id: "shift",
  source: "manual",
  category: "work",
  title: "Retail work",
  date: TODAY,
  startTime: "18:00",
  endTime: "20:30",
};

describe("the daily reminder", () => {
  it("lists what's past due, due today, and due tomorrow, most urgent first", () => {
    const summary = reminderSummary(
      [
        canvas("Problem set 8", TOMORROW),
        canvas("Problem set 7", TODAY),
        canvas("Reading response", "2026-11-04"),
      ],
      TODAY,
      EIGHT_PM,
    );
    expect(summary).toEqual({
      title: "1 past due, 1 due today, 1 due tomorrow",
      body: [
        "Past due: Reading response (ECON 202)",
        "Today 23:59: Problem set 7 (ECON 202)",
        "Tomorrow 23:59: Problem set 8 (ECON 202)",
      ].join("\n"),
    });
  });

  it("includes Mark's own tasks, which have no course", () => {
    const task = taskFromInput({
      title: "Study for ECON midterm",
      date: TOMORROW,
      dueTime: "17:00",
    });
    expect(reminderSummary([task], TODAY, EIGHT_PM)).toEqual({
      title: "1 due tomorrow",
      body: "Tomorrow 17:00: Study for ECON midterm",
    });
  });

  it("stays quiet once everything is checked off", () => {
    expect(
      reminderSummary(
        [
          canvas("Problem set 7", TODAY, "23:59", true),
          canvas("Problem set 8", TOMORROW, "23:59", true),
          canvas("Reading response", "2026-11-04", "23:59", true),
        ],
        TODAY,
        EIGHT_PM,
      ),
    ).toBeNull();
  });

  it("stays quiet when nothing is due until after tomorrow", () => {
    expect(
      reminderSummary(
        [canvas("Later problem set", "2026-11-08"), shift],
        TODAY,
        EIGHT_PM,
      ),
    ).toBeNull();
  });

  it("counts work due earlier today as past due", () => {
    const summary = reminderSummary(
      [canvas("Lecture quiz", TODAY, "08:00")],
      TODAY,
      EIGHT_PM,
    );
    expect(summary?.title).toBe("1 past due");
    expect(summary?.body).toBe("Past due: Lecture quiz (ECON 202)");
  });

  it("counts the rest instead of running off the notification", () => {
    const summary = reminderSummary(
      ["A", "B", "C", "D", "E", "F"].map((name) => canvas(name, TODAY)),
      TODAY,
      EIGHT_PM,
    );
    expect(summary?.title).toBe("6 due today");
    expect(summary?.body.split("\n")).toHaveLength(5);
    expect(summary?.body.split("\n").at(-1)).toBe("+2 more");
  });
});
