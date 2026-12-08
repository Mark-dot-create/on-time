import { describe, expect, it } from "vitest";
import type { AppData } from "./cloudData";
import { NO_PLACES } from "./places";
import { isSetupComplete, setupProgress, setupSteps } from "./setupSteps";
import type { ScheduleEvent } from "./types";

const NOTHING_YET: AppData = {
  events: [],
  home: { address: "" },
  canvas: { feedUrl: "" },
  places: NO_PLACES,
};

function event(source: ScheduleEvent["source"]): ScheduleEvent {
  return {
    id: source,
    source,
    category: source === "import" ? "class" : "work",
    title: source,
    date: "2026-11-16",
    startTime: "10:00",
    endTime: "10:50",
  };
}

function doneIds(data: AppData): string[] {
  return setupSteps(data)
    .filter((step) => step.done)
    .map((step) => step.id);
}

describe("setupSteps", () => {
  it("lists schedule, apartment, Canvas, with nothing done for a new person", () => {
    const steps = setupSteps(NOTHING_YET);
    expect(steps.map((step) => step.id)).toEqual([
      "schedule",
      "apartment",
      "canvas",
    ]);
    expect(doneIds(NOTHING_YET)).toEqual([]);
    expect(isSetupComplete(steps)).toBe(false);
    expect(setupProgress(steps)).toBe("0 of 3 done");
  });

  it("marks each step done on its own", () => {
    expect(doneIds({ ...NOTHING_YET, events: [event("import")] })).toEqual([
      "schedule",
    ]);
    expect(
      doneIds({ ...NOTHING_YET, home: { address: "512 E Green St" } }),
    ).toEqual(["apartment"]);
    expect(
      doneIds({
        ...NOTHING_YET,
        canvas: {
          feedUrl: "https://canvas.illinois.edu/feeds/calendars/user_1.ics",
        },
      }),
    ).toEqual(["canvas"]);
  });

  it("doesn't count events added by hand or homework as importing the schedule", () => {
    expect(
      doneIds({ ...NOTHING_YET, events: [event("manual"), event("canvas")] }),
    ).toEqual([]);
  });

  it("is complete once all three are done", () => {
    const steps = setupSteps({
      events: [event("import")],
      home: { address: "512 E Green St" },
      canvas: {
        feedUrl: "https://canvas.illinois.edu/feeds/calendars/user_1.ics",
      },
      places: NO_PLACES,
    });
    expect(isSetupComplete(steps)).toBe(true);
    expect(setupProgress(steps)).toBe("3 of 3 done");
  });
});
