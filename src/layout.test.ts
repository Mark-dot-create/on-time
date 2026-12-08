import { describe, expect, it } from "vitest";
import { gridHours, nameLines, placeOverlapping } from "./layout";
import {
  manualEventFromInput,
  occurrencesOn,
  type Occurrence,
} from "./schedule";

function occurrence(
  title: string,
  startTime: string,
  endTime: string,
): Occurrence {
  const event = manualEventFromInput({
    title,
    category: "personal",
    date: "2026-10-11",
    startTime,
    endTime,
    location: "",
    repeatsWeekly: false,
  });
  return occurrencesOn([event], event.date)[0];
}

function lanesByTitle(occurrences: Occurrence[]) {
  return Object.fromEntries(
    placeOverlapping(occurrences).map(({ occurrence, lane, laneCount }) => [
      occurrence.title,
      [lane, laneCount],
    ]),
  );
}

describe("placeOverlapping", () => {
  it("gives events that do not overlap the full width", () => {
    expect(
      lanesByTitle([
        occurrence("Lecture", "09:00", "09:50"),
        occurrence("Lab", "10:00", "10:50"),
      ]),
    ).toEqual({ Lecture: [0, 1], Lab: [0, 1] });
  });

  it("puts overlapping events side by side", () => {
    expect(
      lanesByTitle([
        occurrence("Retail work", "18:00", "20:30"),
        occurrence("Homework", "19:00", "19:30"),
        occurrence("Reading", "20:00", "20:45"),
      ]),
    ).toEqual({ "Retail work": [0, 2], Homework: [1, 2], Reading: [1, 2] });
  });
});

describe("the hours the week grid shows", () => {
  const lecture = occurrence("Lecture", "10:00", "10:50");

  it("is 8:00–18:00 for a usual week", () => {
    expect(gridHours([lecture], null)).toEqual({ firstHour: 8, lastHour: 18 });
  });

  it("stretches to fit an evening exam", () => {
    const exam = occurrence("Exam", "19:00", "21:00");
    expect(gridHours([lecture, exam], null).lastHour).toBe(21);
  });

  it("keeps now on the grid in the evening and early morning, with no event then", () => {
    expect(gridHours([lecture], 19 * 60 + 30).lastHour).toBe(20);
    expect(gridHours([lecture], 7 * 60 + 10).firstHour).toBe(6);
  });

  it("never goes past midnight or before it", () => {
    expect(gridHours([lecture], 23 * 60 + 50).lastHour).toBe(24);
    expect(gridHours([lecture], 10).firstHour).toBe(0);
  });
});

describe("nameLines", () => {
  // At 78 px an hour, as the week grid draws it.
  const minutes = (count: number) => (count / 60) * 78;

  it("keeps a 50-minute class's name on one line, under the time and above the place", () => {
    expect(nameLines(minutes(50), true)).toBe(1);
  });

  it("lets a longer block's name wrap onto the lines it has room for", () => {
    expect(nameLines(minutes(80), true)).toBe(3);
    expect(nameLines(minutes(60), false)).toBe(2);
  });

  it("never goes past three lines, or below one", () => {
    expect(nameLines(minutes(120), false)).toBe(3);
    expect(nameLines(26, true)).toBe(1);
  });
});
