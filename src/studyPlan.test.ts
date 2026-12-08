import { describe, expect, it } from "vitest";
import { daysBetween } from "./dates";
import { taskFromInput } from "./homework";
import {
  manualEventFromInput,
  occurrencesOn,
  skipDay,
  type Occurrence,
} from "./schedule";
import {
  examCountdown,
  planStudySessions,
  plannedStudyMinutes,
  sessionLengths,
  studyEvents,
  studyTitle,
  upcomingExams,
} from "./studyPlan";
import type { Category, ScheduleEvent } from "./types";

/** Mark's ECON 202 final, Friday evening of finals week. */
const EXAM_DAY = "2026-12-11";
const TODAY = "2026-12-02";

function event(
  title: string,
  date: string,
  startTime: string,
  endTime: string,
  category: Category = "class",
  repeatsWeekly = false,
): ScheduleEvent {
  return manualEventFromInput({
    title,
    category,
    date,
    startTime,
    endTime,
    location: "",
    repeatsWeekly,
  });
}

const final = event("ECON 202 Final", EXAM_DAY, "19:00", "22:00", "exam");

function examOf(events: ScheduleEvent[], date = EXAM_DAY): Occurrence {
  return occurrencesOn(events, date).find(
    (occurrence) => occurrence.category === "exam",
  )!;
}

const at = (hours: number, minutes = 0) => hours * 60 + minutes;

describe("sessionLengths", () => {
  it("splits the total into sessions of up to 2 hours, as equal as quarter hours allow", () => {
    expect(sessionLengths(60)).toEqual([60]);
    expect(sessionLengths(120)).toEqual([120]);
    expect(sessionLengths(180)).toEqual([90, 90]);
    expect(sessionLengths(300)).toEqual([105, 105, 90]);
    expect(sessionLengths(360)).toEqual([120, 120, 120]);
    expect(sessionLengths(0)).toEqual([]);
  });
});

describe("planStudySessions", () => {
  it("spreads sessions over the 7 days before the exam, ending the day before", () => {
    const plan = planStudySessions([final], EXAM_DAY, 360, TODAY, at(10));
    expect(plan).toEqual({
      sessions: [
        { date: "2026-12-05", startTime: "09:00", endTime: "11:00" },
        { date: "2026-12-08", startTime: "09:00", endTime: "11:00" },
        { date: "2026-12-10", startTime: "09:00", endTime: "11:00" },
      ],
      unplannedMinutes: 0,
    });
  });

  it("finds free time around classes, with 15 minutes kept clear on each side", () => {
    const busyDay = "2026-12-10";
    const events = [
      final,
      event("ECON 202", busyDay, "09:00", "10:50"),
      // 11:15 to 13:15 would run into this, so the session waits until after it.
      event("Retail shift", busyDay, "12:00", "13:00", "work"),
    ];
    const plan = planStudySessions(events, EXAM_DAY, 120, TODAY, at(10));
    expect(plan.sessions).toEqual([
      { date: busyDay, startTime: "13:15", endTime: "15:15" },
    ]);
  });

  it("counts weekly classes as busy", () => {
    // Thursday Dec 10 is the day before the exam.
    const weekly = event(
      "MATH 225",
      "2026-11-19",
      "09:00",
      "21:00",
      "class",
      true,
    );
    const plan = planStudySessions(
      [final, weekly],
      EXAM_DAY,
      120,
      TODAY,
      at(10),
    );
    expect(plan.sessions).toEqual([
      { date: "2026-12-09", startTime: "09:00", endTime: "11:00" },
    ]);
  });

  it("doesn't count homework due times or canceled days as busy", () => {
    const dayBefore = "2026-12-10";
    const homework = taskFromInput({
      title: "Problem Set 9",
      date: dayBefore,
      dueTime: "10:00",
    });
    const canceled = event("REL 110", dayBefore, "09:00", "12:00");
    const events = [final, homework, skipDay(canceled, dayBefore)];
    const plan = planStudySessions(events, EXAM_DAY, 120, TODAY, at(10));
    expect(plan.sessions).toEqual([
      { date: dayBefore, startTime: "09:00", endTime: "11:00" },
    ]);
  });

  it("starts no earlier than now, on the next quarter hour", () => {
    const plan = planStudySessions(
      [final],
      "2026-12-03",
      120,
      TODAY,
      at(14, 5),
    );
    expect(plan.sessions).toEqual([
      { date: TODAY, startTime: "14:15", endTime: "16:15" },
    ]);
  });

  it("puts more than one session on a day only when there aren't enough free days", () => {
    const plan = planStudySessions([final], "2026-12-03", 360, TODAY, at(9));
    expect(plan.sessions).toEqual([
      { date: TODAY, startTime: "09:00", endTime: "11:00" },
      { date: TODAY, startTime: "11:15", endTime: "13:15" },
      { date: TODAY, startTime: "13:30", endTime: "15:30" },
    ]);
  });

  it("says how much didn't fit when there's no free time left", () => {
    const plan = planStudySessions(
      [final],
      "2026-12-03",
      360,
      TODAY,
      at(21, 30),
    );
    expect(plan).toEqual({ sessions: [], unplannedMinutes: 360 });
  });

  it("works around sessions already added for another exam", () => {
    const first = planStudySessions([final], EXAM_DAY, 120, TODAY, at(10));
    const added = studyEvents(examOf([final]), first.sessions);
    const plan = planStudySessions(
      [final, ...added],
      EXAM_DAY,
      120,
      TODAY,
      at(10),
    );
    expect(plan.sessions).toEqual([
      { date: "2026-12-10", startTime: "11:15", endTime: "13:15" },
    ]);
  });
});

describe("study events", () => {
  it("are Mark's own Personal events named after the exam", () => {
    const exam = examOf([final]);
    const [added] = studyEvents(exam, [
      { date: "2026-12-10", startTime: "09:00", endTime: "11:00" },
    ]);
    expect(added).toMatchObject({
      source: "manual",
      category: "personal",
      title: "Study for ECON 202 Final",
      date: "2026-12-10",
      startTime: "09:00",
      endTime: "11:00",
    });
    expect(added.location).toBeUndefined();
    expect(added.reminderMinutes).toBeUndefined();
  });

  it("add up to the study time already planned for the exam", () => {
    const exam = examOf([final]);
    const added = studyEvents(exam, [
      { date: "2026-12-08", startTime: "09:00", endTime: "11:00" },
      { date: "2026-12-10", startTime: "13:00", endTime: "14:30" },
    ]);
    const unrelated = event(
      studyTitle(exam),
      "2026-11-20",
      "09:00",
      "10:00",
      "personal",
    );
    expect(plannedStudyMinutes([final, ...added, unrelated], exam)).toBe(210);
  });
});

describe("examCountdown", () => {
  it("counts the days until the exam", () => {
    expect(examCountdown(EXAM_DAY, TODAY)).toBe("In 9 days");
    expect(examCountdown("2026-12-03", TODAY)).toBe("Tomorrow");
    expect(examCountdown(TODAY, TODAY)).toBe("Today");
  });

  it("isn't thrown off by the clock change", () => {
    expect(daysBetween("2026-10-31", "2026-11-02")).toBe(2);
  });
});

describe("upcomingExams", () => {
  const today = event("CS 124 Final", TODAY, "13:00", "16:00", "exam");
  const farAway = event(
    "Spring midterm",
    "2027-01-05",
    "13:00",
    "14:00",
    "exam",
  );
  const shift = event("Retail shift", "2026-12-04", "13:00", "17:00", "work");
  const events = [final, today, farAway, shift];

  it("lists exams in the next four weeks that haven't ended, soonest first", () => {
    const names = upcomingExams(events, TODAY, at(15)).map((exam) => exam.name);
    expect(names).toEqual(["CS 124 Final", "ECON 202 Final"]);
  });

  it("drops an exam once it has ended", () => {
    const names = upcomingExams(events, TODAY, at(16)).map((exam) => exam.name);
    expect(names).toEqual(["ECON 202 Final"]);
  });

  it("follows Show, like the rest of Today", () => {
    expect(upcomingExams(events, TODAY, at(15), new Set(["exam"]))).toEqual([]);
  });
});
