import { describe, expect, it } from "vitest";
import {
  addMonths,
  formatDuration,
  formatWeekRange,
  instantIn,
  isInWeek,
  monthGrid,
  startOfWeek,
} from "./dates";

describe("picking a date in the week picker", () => {
  it("shows the Monday–Sunday week that contains it", () => {
    // A Thursday in December.
    expect(startOfWeek("2026-12-10")).toBe("2026-12-07");
    expect(formatWeekRange(startOfWeek("2026-12-10"))).toEqual({
      days: "Dec 7 – 13",
      year: 2026,
    });
  });

  it("puts a Sunday in the week that started the Monday before", () => {
    expect(startOfWeek("2026-10-25")).toBe("2026-10-19");
  });

  it("finds a week that crosses into a new month or year", () => {
    expect(startOfWeek("2027-01-01")).toBe("2026-12-28");
    expect(formatWeekRange("2026-12-28")).toEqual({
      days: "Dec 28 – Jan 3",
      year: 2027,
    });
  });
});

describe("isInWeek", () => {
  it("includes Monday through Sunday and nothing outside", () => {
    expect(isInWeek("2026-10-19", "2026-10-19")).toBe(true);
    expect(isInWeek("2026-10-25", "2026-10-19")).toBe(true);
    expect(isInWeek("2026-10-18", "2026-10-19")).toBe(false);
    expect(isInWeek("2026-10-26", "2026-10-19")).toBe(false);
  });
});

describe("the month calendar", () => {
  it("lays out a month in six Monday–Sunday weeks", () => {
    const october = monthGrid("2026-10-01");
    expect(october).toHaveLength(6);
    // October 1, 2026 is a Thursday, so the first row starts Monday, Sep 28.
    expect(october[0][0]).toBe("2026-09-28");
    expect(october[0][3]).toBe("2026-10-01");
    expect(october[5][6]).toBe("2026-11-08");
  });

  it("steps between months, across the new year too", () => {
    expect(addMonths("2026-10-01", 1)).toBe("2026-11-01");
    expect(addMonths("2026-12-01", 1)).toBe("2027-01-01");
    expect(addMonths("2026-01-01", -1)).toBe("2025-12-01");
  });
});

describe("how long until or how long left", () => {
  it("reads naturally under and over an hour", () => {
    expect(formatDuration(27)).toBe("27 min");
    expect(formatDuration(60)).toBe("1 h");
    expect(formatDuration(95)).toBe("1 h 35 min");
  });
});

describe("instantIn", () => {
  it("turns a clock time in a time zone into the moment it happens", () => {
    // Central time is 6 hours behind UTC in November, 5 in July.
    expect(
      instantIn("2026-11-17", "10:55", "America/Chicago").toISOString(),
    ).toBe("2026-11-17T16:55:00.000Z");
    expect(
      instantIn("2026-07-01", "10:00", "America/Chicago").toISOString(),
    ).toBe("2026-07-01T15:00:00.000Z");
    expect(
      instantIn(
        "2026-11-17",
        "09:25",
        "America/Indiana/Indianapolis",
      ).toISOString(),
    ).toBe("2026-11-17T14:25:00.000Z");
  });

  it("gets the day of the clock change right", () => {
    // Daylight time ended at 2:00 on Nov 1, 2026; 9:00 that morning was standard time.
    expect(
      instantIn("2026-11-01", "09:00", "America/Chicago").toISOString(),
    ).toBe("2026-11-01T15:00:00.000Z");
  });
});
