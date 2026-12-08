import { describe, expect, it } from "vitest";
import {
  countDueToday,
  countLeft,
  homeworkKey,
  isLate,
  pastDueHomework,
  taskFromInput,
  upcomingHomework,
  updateTask,
  validateTask,
} from "./homework";
import { assistantCalendar } from "./assistant";
import { replaceCanvasHomework } from "./canvas";
import type { ScheduleEvent } from "./types";

const TODAY = "2026-10-23";

function homework(
  title: string,
  date: string,
  dueTime: string,
  done = false,
): ScheduleEvent {
  return {
    id: title,
    source: "canvas",
    category: "homework",
    title,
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

const titles = (events: ScheduleEvent[]) =>
  upcomingHomework(events, TODAY).map((day) => ({
    date: day.date,
    titles: day.items.map((item) => item.title),
  }));

describe("the homework list", () => {
  it("lists homework from today on, soonest first, one group per day", () => {
    const events = [
      homework("Reading response", "2026-10-29", "12:00"),
      homework("MP3", TODAY, "23:59"),
      homework("Lecture quiz", TODAY, "08:00"),
      homework("Problem set", "2026-10-24", "23:59"),
      shift,
    ];
    expect(titles(events)).toEqual([
      { date: TODAY, titles: ["Lecture quiz", "MP3"] },
      { date: "2026-10-24", titles: ["Problem set"] },
      { date: "2026-10-29", titles: ["Reading response"] },
    ]);
  });

  it("leaves out homework due before today, even if it was never checked off", () => {
    expect(
      titles([homework("Old problem set", "2026-10-22", "23:59")]),
    ).toEqual([]);
  });

  it("keeps checked-off homework in its day, but doesn't count it", () => {
    const days = upcomingHomework(
      [
        homework("MP3", TODAY, "23:59", true),
        homework("Lecture quiz", TODAY, "08:00"),
        homework("Problem set", "2026-10-24", "23:59"),
      ],
      TODAY,
    );
    expect(days[0].items.map((item) => item.title)).toEqual([
      "Lecture quiz",
      "MP3",
    ]);
    expect(countLeft(days)).toBe(2);
    expect(countDueToday(days, TODAY)).toBe(1);
  });

  it("marks homework late only once its due time today has passed", () => {
    const quiz = homework("Lecture quiz", TODAY, "08:00");
    const nineAm = 9 * 60;
    expect(isLate(quiz, TODAY, nineAm)).toBe(true);
    expect(isLate(quiz, TODAY, 7 * 60)).toBe(false);
    expect(isLate({ ...quiz, done: true }, TODAY, nineAm)).toBe(false);
    expect(isLate(homework("MP3", "2026-10-24", "08:00"), TODAY, nineAm)).toBe(
      false,
    );
  });
});

describe("Mark's own tasks", () => {
  const input = {
    title: "  Study for ECON midterm ",
    date: "2026-10-24",
    dueTime: "23:59",
  };

  it("become homework due at the time Mark picked, with the name tidied", () => {
    expect(taskFromInput(input, "task-1")).toEqual({
      id: "task-1",
      source: "manual",
      category: "homework",
      title: "Study for ECON midterm",
      date: "2026-10-24",
      startTime: "23:09",
      endTime: "23:59",
    });
  });

  it("show in the list next to Canvas homework and count as left", () => {
    const task = taskFromInput({ ...input, date: TODAY });
    const days = upcomingHomework(
      [task, homework("Lecture quiz", TODAY, "08:00")],
      TODAY,
    );
    expect(days[0].items.map((item) => item.title)).toEqual([
      "Lecture quiz",
      "Study for ECON midterm",
    ]);
    expect(countDueToday(days, TODAY)).toBe(2);
  });

  it("go to Past due like any homework once their day is over", () => {
    const task = taskFromInput({ ...input, date: "2026-10-22" });
    expect(pastDueHomework([task], TODAY)).toEqual([task]);
  });

  it("survive a Canvas refresh, which replaces only Canvas homework", () => {
    const task = taskFromInput(input);
    const refreshed = replaceCanvasHomework(
      [task, homework("Old quiz", TODAY, "08:00")],
      [homework("New quiz", TODAY, "08:00")],
    );
    expect(refreshed.map((event) => event.title)).toEqual([
      "Study for ECON midterm",
      "New quiz",
    ]);
  });

  it("stay checked off when edited", () => {
    const done = { ...taskFromInput(input, "task-1"), done: true };
    const moved = updateTask(done, { ...input, dueTime: "17:00" });
    expect(moved).toMatchObject({
      id: "task-1",
      endTime: "17:00",
      startTime: "16:10",
      done: true,
    });
  });

  it("are never sent to Ask AI, the same as Canvas homework", () => {
    const calendar = assistantCalendar([taskFromInput(input), shift]);
    expect(calendar.events.map((event) => event.name)).toEqual(["Retail work"]);
  });

  it("need a name, a date, and a time after midnight", () => {
    expect(validateTask(input)).toBeNull();
    expect(validateTask({ ...input, title: "   " })).toMatch(/name/);
    expect(validateTask({ ...input, date: "" })).toMatch(/date/);
    expect(validateTask({ ...input, dueTime: "" })).toMatch(/time/);
    expect(validateTask({ ...input, dueTime: "00:00" })).toMatch(/midnight/);
  });
});

describe("the Past due group", () => {
  const pastDueTitles = (events: ScheduleEvent[], justChecked?: Set<string>) =>
    pastDueHomework(events, TODAY, justChecked).map((item) => item.title);

  it("lists unchecked homework from the last 7 days, oldest first", () => {
    const events = [
      homework("Problem set", "2026-10-22", "23:59"),
      homework("Reading response", "2026-10-16", "12:00"),
      homework("MP2", "2026-10-22", "17:00"),
      homework("Lecture quiz", TODAY, "08:00"),
      homework("MP3", "2026-10-24", "23:59"),
      shift,
    ];
    expect(pastDueTitles(events)).toEqual([
      "Reading response",
      "MP2",
      "Problem set",
    ]);
  });

  it("drops homework older than a week so old work doesn't pile up", () => {
    expect(
      pastDueTitles([
        homework("Week-old quiz", "2026-10-16", "23:59"),
        homework("Too old", "2026-10-15", "23:59"),
      ]),
    ).toEqual(["Week-old quiz"]);
  });

  it("leaves out homework that's checked off, unless it was just checked", () => {
    const done = homework("Problem set", "2026-10-22", "23:59", true);
    expect(pastDueTitles([done])).toEqual([]);
    expect(pastDueTitles([done], new Set([homeworkKey(done)]))).toEqual([
      "Problem set",
    ]);
  });
});
