import { describe, expect, it } from "vitest";
import { taskFromInput } from "./homework";
import {
  manualEventFromInput,
  occurrencesOn,
  skipDay,
  type Occurrence,
} from "./schedule";
import { putBack, swipeChange, swipeKind } from "./swipe";
import { swipeLayout } from "./swipeGesture";
import type { ScheduleEvent } from "./types";

const exam = manualEventFromInput({
  title: "ECON exam",
  category: "exam",
  date: "2026-11-19",
  startTime: "19:00",
  endTime: "20:30",
  location: "",
  repeatsWeekly: false,
});

const shift = manualEventFromInput({
  title: "Retail work",
  category: "work",
  date: "2026-10-17",
  startTime: "18:00",
  endTime: "20:30",
  location: "",
  repeatsWeekly: true,
});

const mathClass: ScheduleEvent = {
  id: "math",
  source: "import",
  category: "class",
  title: "Elementary Linear Algebra",
  courseCode: "MATH 225",
  date: "2026-08-25",
  startTime: "15:00",
  endTime: "15:50",
  repeat: { weekdays: [2, 4], untilDate: "2026-12-09" },
};

const canvasHomework: ScheduleEvent = {
  id: "hw",
  source: "canvas",
  category: "homework",
  title: "Problem Set 9",
  uid: "event-assignment-9",
  date: "2026-11-19",
  startTime: "23:09",
  endTime: "23:59",
};

const task = taskFromInput({
  title: "Study for ECON midterm",
  date: "2026-11-19",
  dueTime: "21:00",
});

const SATURDAY = "2026-11-21";
const THURSDAY = "2026-11-19";

function on(event: ScheduleEvent, date: string): Occurrence {
  return occurrencesOn([event], date)[0];
}

describe("what a swipe does", () => {
  it("cancels a weekly event or a class on that day", () => {
    expect(swipeKind(on(shift, SATURDAY))).toBe("cancel");
    expect(swipeKind(on(mathClass, THURSDAY))).toBe("cancel");
  });

  it("cancels a one-time event Mark added, and never deletes it", () => {
    expect(swipeKind(on(exam, THURSDAY))).toBe("cancel");
  });

  it("brings a canceled day back", () => {
    expect(swipeKind(on(skipDay(mathClass, THURSDAY), THURSDAY))).toBe(
      "restore",
    );
  });

  it("checks homework off, or back on, whether it came from Canvas or is a task Mark added", () => {
    expect(swipeKind(on(canvasHomework, THURSDAY))).toBe("done");
    expect(swipeKind(on({ ...canvasHomework, done: true }, THURSDAY))).toBe(
      "not-done",
    );
    expect(swipeKind(on(task, THURSDAY))).toBe("done");
  });
});

describe("what the button does", () => {
  it("Cancel crosses a class out on that day only, and keeps it on the calendar", () => {
    const change = swipeChange([mathClass], on(mathClass, THURSDAY), "cancel");
    expect(occurrencesOn(change.events, THURSDAY)).toHaveLength(1);
    expect(on(change.events[0], THURSDAY).skipped).toBe(true);
    expect(on(change.events[0], "2026-11-17").skipped).toBe(false);
    expect(change.message).toBe("Canceled MATH 225 on Thursday, Nov 19");
  });

  it("Cancel keeps a one-time event on the calendar, crossed out", () => {
    const change = swipeChange([exam, shift], on(exam, THURSDAY), "cancel");
    expect(change.events).toHaveLength(2);
    expect(on(change.events[0], THURSDAY).skipped).toBe(true);
    expect(change.message).toBe("Canceled ECON exam on Thursday, Nov 19");
  });

  it("Restore brings a canceled class back", () => {
    const canceled = skipDay(mathClass, THURSDAY);
    const change = swipeChange([canceled], on(canceled, THURSDAY), "restore");
    expect(on(change.events[0], THURSDAY).skipped).toBe(false);
    expect(change.message).toBe("MATH 225 is back on Nov 19");
  });
});

describe("Undo", () => {
  it("un-cancels a canceled day", () => {
    const { events } = swipeChange([shift], on(shift, SATURDAY), "cancel");
    expect(on(putBack(events, shift)[0], SATURDAY).skipped).toBe(false);
  });

  it("keeps whatever else changed in the meantime", () => {
    const { events } = swipeChange([shift], on(shift, SATURDAY), "cancel");
    expect(putBack([...events, canvasHomework], shift)).toEqual([
      shift,
      canvasHomework,
    ]);
  });

  it("adds back an event deleted from the form", () => {
    expect(putBack([shift], exam)).toEqual([shift, exam]);
  });
});

describe("how far a swipe goes", () => {
  it("opens a phone row just wide enough for its button", () => {
    expect(swipeLayout(343)).toEqual({ openWidth: 76, fullSwipe: 206 });
  });

  it("opens a narrow iPad block three quarters of the way, so the button fits", () => {
    expect(swipeLayout(94)).toEqual({ openWidth: 71, fullSwipe: 85 });
  });

  it("always opens part way, and needs a longer swipe to act at once, never longer than the event", () => {
    for (let width = 60; width <= 420; width += 7) {
      const { openWidth, fullSwipe } = swipeLayout(width);
      expect(openWidth).toBeGreaterThan(0);
      expect(fullSwipe).toBeGreaterThan(openWidth);
      expect(fullSwipe).toBeLessThanOrEqual(width);
    }
  });
});
