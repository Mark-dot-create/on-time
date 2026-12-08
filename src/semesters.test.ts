import { describe, expect, it } from "vitest";
import { parseClassSchedule } from "./ics";
import { manualEventFromInput } from "./schedule";
import {
  coursesIn,
  semesterName,
  semesterOfWeek,
  semestersIn,
  semesterStartingPoint,
} from "./semesters";
import type { ScheduleEvent } from "./types";
import fallSchedule from "./test-fixtures/sample-schedule.ics?raw";
import springSchedule from "./test-fixtures/sample-schedule-spring.ics?raw";

const fallClasses = parseClassSchedule(fallSchedule);
const springClasses = parseClassSchedule(springSchedule);
const bothSemesters = semestersIn([...fallClasses, ...springClasses]);
const [spring, fall] = bothSemesters;

describe("semesterName", () => {
  it("names a semester from the first day a class meets", () => {
    expect(semesterName("2026-08-24")).toBe("Fall 2026");
    expect(semesterName("2027-01-19")).toBe("Spring 2027");
    expect(semesterName("2027-06-14")).toBe("Summer 2027");
    expect(semesterName("2026-12-21")).toBe("Winter 2026–27");
  });

  it("counts a second-half class as part of the same semester", () => {
    expect(semesterName("2026-10-19")).toBe("Fall 2026");
    expect(semesterName("2027-03-22")).toBe("Spring 2027");
  });
});

describe("semestersIn", () => {
  it("lists each imported semester once, newest first, with its first and last day of classes", () => {
    expect(bothSemesters).toEqual([
      { name: "Spring 2027", firstDate: "2027-01-19", lastDate: "2027-05-05" },
      { name: "Fall 2026", firstDate: "2026-08-24", lastDate: "2026-12-09" },
    ]);
  });

  it("has none before a schedule is imported, whatever Mark added by hand", () => {
    const shift = manualEventFromInput({
      title: "Retail work",
      category: "work",
      date: "2026-10-17",
      startTime: "18:00",
      endTime: "20:30",
      location: "",
      repeatsWeekly: true,
    });
    const homework: ScheduleEvent = {
      ...shift,
      id: "homework",
      source: "canvas",
      category: "homework",
    };
    expect(semestersIn([shift, homework])).toEqual([]);
  });
});

describe("semesterOfWeek", () => {
  it("is the semester whose classes run that week", () => {
    expect(semesterOfWeek(bothSemesters, "2026-11-09")).toBe(fall);
    expect(semesterOfWeek(bothSemesters, "2027-01-18")).toBe(spring);
  });

  it("still counts break weeks inside a semester", () => {
    expect(semesterOfWeek(bothSemesters, "2026-11-23")).toBe(fall);
    expect(semesterOfWeek(bothSemesters, "2027-03-15")).toBe(spring);
  });

  it("is null between semesters", () => {
    expect(semesterOfWeek(bothSemesters, "2026-12-21")).toBeNull();
    expect(semesterOfWeek(bothSemesters, "2027-06-07")).toBeNull();
  });
});

describe("semesterStartingPoint", () => {
  it("is today for the semester under way", () => {
    expect(semesterStartingPoint(fall, "2026-11-15")).toBe("2026-11-15");
  });

  it("is the first day of classes for a semester that hasn't started or is over", () => {
    expect(semesterStartingPoint(spring, "2026-11-15")).toBe("2027-01-19");
    expect(semesterStartingPoint(fall, "2027-02-01")).toBe("2026-08-24");
  });
});

describe("coursesIn", () => {
  const shift = manualEventFromInput({
    title: "Retail work",
    category: "work",
    date: "2026-10-17",
    startTime: "18:00",
    endTime: "20:30",
    location: "",
    repeatsWeekly: true,
  });
  const everything = [...fallClasses, ...springClasses, shift];

  it("lists the semester's courses once each, in order", () => {
    expect(coursesIn(everything, fall)).toEqual([
      "ASTR 100",
      "KIN 104",
      "MATH 221",
    ]);
    expect(coursesIn(everything, spring)).toEqual(["ECON 102", "MATH 231"]);
  });

  it("lists a course with two sections once", () => {
    const lab = { ...fallClasses[0], id: "lab", crn: "99999", section: "AYB" };
    expect(coursesIn([...fallClasses, lab], fall)).toEqual([
      "ASTR 100",
      "KIN 104",
      "MATH 221",
    ]);
  });

  it("lists nothing between semesters", () => {
    expect(coursesIn(everything, null)).toEqual([]);
  });
});
