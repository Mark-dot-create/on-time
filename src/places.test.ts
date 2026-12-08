import { describe, expect, it } from "vitest";
import { buildingNameOf, buildingsToLookUp, NO_PLACES } from "./places";
import { manualEventFromInput, updateDay, seriesFields } from "./schedule";
import type { Category, ScheduleEvent } from "./types";

function event(
  title: string,
  location: string,
  category: Category = "class",
): ScheduleEvent {
  return manualEventFromInput({
    title,
    category,
    date: "2026-11-17",
    startTime: "09:30",
    endTime: "10:20",
    location,
    repeatsWeekly: true,
  });
}

describe("buildingNameOf", () => {
  it("drops the room number", () => {
    expect(buildingNameOf("Lawson Computer Science Building B151")).toBe(
      "Lawson Computer Science Building",
    );
    expect(buildingNameOf("Siebel Center 1404")).toBe("Siebel Center");
  });

  it("keeps a name with no room number", () => {
    expect(buildingNameOf("Purdue Memorial Union")).toBe(
      "Purdue Memorial Union",
    );
  });
});

describe("buildingsToLookUp", () => {
  const lawson = event("CS 18000", "Lawson Computer Science Building B151");

  it("lists class buildings the app doesn't know, once each", () => {
    const lab = event("CS 18000 lab", "Lawson Computer Science Building B160");
    expect(buildingsToLookUp([lawson, lab], NO_PLACES)).toEqual([
      "Lawson Computer Science Building",
    ]);
  });

  it("skips the UIUC buildings the app already knows", () => {
    expect(
      buildingsToLookUp([event("ECON 202", "Wohlers Hall 141")], NO_PLACES),
    ).toEqual([]);
  });

  it("skips buildings already tried, found or not", () => {
    const tried = {
      near: "40.4,-86.9",
      found: { "lawson computer science building": null },
    };
    expect(buildingsToLookUp([lawson], tried)).toEqual([]);
  });

  it("looks up exams too, but not Mark's other events like a shift at Target", () => {
    const exam = event("CS 18000 exam", "Elliott Hall of Music", "exam");
    const shift = event("Retail work", "Target", "work");
    expect(buildingsToLookUp([exam, shift], NO_PLACES)).toEqual([
      "Elliott Hall of Music",
    ]);
  });

  it("includes a different room for one day, like an exam somewhere else", () => {
    const moved = updateDay(lawson, "2026-11-19", {
      ...seriesFields(lawson),
      category: "exam",
      location: "Wetherill Laboratory of Chemistry 104",
    });
    expect(buildingsToLookUp([moved], NO_PLACES)).toEqual([
      "Lawson Computer Science Building",
      "Wetherill Laboratory of Chemistry",
    ]);
  });
});
