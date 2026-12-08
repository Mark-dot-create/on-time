import { describe, expect, it } from "vitest";
import { parseClassSchedule } from "./ics";
import {
  manualEventFromInput,
  occurrencesOn,
  updateSeries,
  seriesFields,
} from "./schedule";
import { importClasses } from "./scheduleImport";
import type { ScheduleEvent } from "./types";
import fallSchedule from "./test-fixtures/sample-schedule.ics?raw";
import springSchedule from "./test-fixtures/sample-schedule-spring.ics?raw";

const MID_NOVEMBER = "2026-11-15";

const retailShift = manualEventFromInput({
  title: "Retail work",
  category: "work",
  date: "2026-10-17",
  startTime: "18:00",
  endTime: "20:30",
  location: "",
  repeatsWeekly: true,
});

function titlesOn(events: ScheduleEvent[], date: string): string[] {
  return occurrencesOn(events, date).map((occurrence) => occurrence.title);
}

function classCount(events: ScheduleEvent[]): number {
  return events.filter((event) => event.source === "import").length;
}

/** A calendar with the Fall schedule and a retail shift, as Mark's has in November. */
function fallCalendar(): ScheduleEvent[] {
  return importClasses(
    [retailShift],
    parseClassSchedule(fallSchedule),
    MID_NOVEMBER,
  ).events;
}

describe("importing a class schedule", () => {
  it("stays on this week when the semester is under way", () => {
    const result = importClasses(
      [],
      parseClassSchedule(fallSchedule),
      MID_NOVEMBER,
    );
    // November 15 is a Sunday; its week starts Monday the 9th.
    expect(result.weekStart).toBe("2026-11-09");
    expect(result.message).toBe("Imported 3 courses");
  });

  it("says Updated when the same semester is imported again, without doubling the classes", () => {
    const result = importClasses(
      fallCalendar(),
      parseClassSchedule(fallSchedule),
      MID_NOVEMBER,
    );
    expect(classCount(result.events)).toBe(3);
    expect(result.message).toBe("Updated 3 courses · kept your 1 other event");
  });
});

describe("importing next semester's schedule", () => {
  const result = importClasses(
    fallCalendar(),
    parseClassSchedule(springSchedule),
    MID_NOVEMBER,
  );

  it("adds the Spring classes and keeps the Fall ones in their own weeks", () => {
    expect(classCount(result.events)).toBe(5);
    expect(titlesOn(result.events, "2026-11-16")).toEqual([
      "Intro to Astronomy",
      "Swimming",
    ]);
    expect(titlesOn(result.events, "2027-01-19")).toEqual(["Calculus II"]);
    expect(titlesOn(result.events, "2027-01-20")).toEqual([
      "Microeconomic Principles",
    ]);
  });

  it("keeps events added by hand", () => {
    expect(result.events).toContainEqual(retailShift);
  });

  it("opens the first week of classes and says when they start", () => {
    // Classes start Tuesday, January 19; that week's Monday is the 18th.
    expect(result.weekStart).toBe("2027-01-18");
    expect(result.message).toBe(
      "Imported 2 courses, starting Tue, Jan 19 · kept your earlier classes and 1 other event",
    );
  });

  it("shows no classes over winter break, between the two semesters", () => {
    expect(titlesOn(result.events, "2026-12-10")).toEqual([]);
    expect(titlesOn(result.events, "2027-01-15")).toEqual([]);
  });

  it("replaces only Spring when Spring is imported again", () => {
    const again = importClasses(
      result.events,
      parseClassSchedule(springSchedule),
      MID_NOVEMBER,
    );
    expect(classCount(again.events)).toBe(5);
    expect(again.message).toBe(
      "Updated 2 courses, starting Tue, Jan 19 · kept your earlier classes and 1 other event",
    );
  });

  it("keeps Spring, and Mark's changes to a Fall class, when Fall is imported again", () => {
    const astronomy = result.events.find(
      (event) => event.courseCode === "ASTR 100",
    )!;
    const renamed = updateSeries(astronomy, {
      ...seriesFields(astronomy),
      title: "Astro",
    });
    const again = importClasses(
      result.events.map((event) => (event === astronomy ? renamed : event)),
      parseClassSchedule(fallSchedule),
      MID_NOVEMBER,
    );
    expect(classCount(again.events)).toBe(5);
    expect(titlesOn(again.events, "2026-11-16")).toEqual(["Astro", "Swimming"]);
    expect(titlesOn(again.events, "2027-01-19")).toEqual(["Calculus II"]);
  });
});

describe("importing a semester that is already over", () => {
  it("opens its first week and says when it ended", () => {
    const result = importClasses(
      [],
      parseClassSchedule(fallSchedule),
      "2027-01-05",
    );
    expect(result.weekStart).toBe("2026-08-24");
    expect(result.message).toBe("Imported 3 courses, which ended Wed, Dec 9");
  });
});
