import { describe, expect, it } from "vitest";
import { moveOccurrence, undoMove } from "./moveEvent";
import {
  courseOf,
  deletedDays,
  manualEventFromInput,
  occurrencesOn,
  updateDay,
  type Occurrence,
} from "./schedule";
import type { ScheduleEvent } from "./types";

const mathClass: ScheduleEvent = {
  id: "math",
  source: "import",
  category: "class",
  title: "Elementary Linear Algebra",
  courseCode: "MATH 225",
  crn: "41001",
  location: "Davenport Hall 217",
  date: "2026-08-25",
  startTime: "15:00",
  endTime: "15:50",
  repeat: { weekdays: [2, 4], untilDate: "2026-12-09" },
};

const exam = manualEventFromInput({
  title: "ECON exam",
  category: "exam",
  date: "2026-11-19",
  startTime: "19:00",
  endTime: "20:30",
  location: "",
  repeatsWeekly: false,
});

const TUESDAY = "2026-11-17";
const THURSDAY = "2026-11-19";
const FRIDAY = "2026-11-20";
const NEXT_TUESDAY = "2026-12-01";

function on(events: ScheduleEvent[], date: string): Occurrence {
  return occurrencesOn(events, date)[0];
}

/** "MATH 225 15:00–16:15" for each event on the day. */
function day(events: ScheduleEvent[], date: string): string[] {
  return occurrencesOn(events, date).map(
    (occurrence) =>
      `${occurrence.name} ${occurrence.startTime}–${occurrence.endTime}`,
  );
}

describe("dragging an event to a new time or day", () => {
  it("stretches a class on that day only, keeping UIUC's own time", () => {
    const move = moveOccurrence([mathClass], on([mathClass], THURSDAY), {
      date: THURSDAY,
      startTime: "15:00",
      endTime: "16:15",
    })!;
    expect(day(move.events, THURSDAY)).toEqual(["MATH 225 15:00–16:15"]);
    expect(day(move.events, TUESDAY)).toEqual(["MATH 225 15:00–15:50"]);
    expect(day(move.events, NEXT_TUESDAY)).toEqual(["MATH 225 15:00–15:50"]);
    expect(move.events[0].startTime).toBe("15:00");
    expect(move.events[0].endTime).toBe("15:50");
    expect(move.message).toBe(
      "MATH 225 is now 15:00–16:15 on Thursday, Nov 19 only",
    );
  });

  it("keeps the day's other changes, like a different room", () => {
    const fields = { ...on([mathClass], THURSDAY), location: "Lincoln Hall 1" };
    const changedRoom = updateDay(mathClass, THURSDAY, fields);
    const move = moveOccurrence([changedRoom], on([changedRoom], THURSDAY), {
      date: THURSDAY,
      startTime: "16:00",
      endTime: "16:50",
    })!;
    expect(on(move.events, THURSDAY).location).toBe("Lincoln Hall 1");
    expect(on(move.events, THURSDAY).startTime).toBe("16:00");
  });

  it("moves one of Mark's one-time events to another day", () => {
    const move = moveOccurrence([exam], on([exam], THURSDAY), {
      date: FRIDAY,
      startTime: "18:00",
      endTime: "19:30",
    })!;
    expect(move.events).toHaveLength(1);
    expect(day(move.events, THURSDAY)).toEqual([]);
    expect(day(move.events, FRIDAY)).toEqual(["ECON exam 18:00–19:30"]);
    expect(move.message).toBe("Moved ECON exam to Friday, Nov 20, 18:00–19:30");
  });

  it("moves one day of a class to another day, and that day only", () => {
    const move = moveOccurrence(
      [mathClass],
      on([mathClass], THURSDAY),
      { date: FRIDAY, startTime: "15:00", endTime: "15:50" },
      "copy",
    )!;
    expect(day(move.events, THURSDAY)).toEqual([]);
    expect(day(move.events, FRIDAY)).toEqual(["MATH 225 15:00–15:50"]);
    expect(day(move.events, NEXT_TUESDAY)).toEqual(["MATH 225 15:00–15:50"]);
    // Thursday can come back from Deleted days.
    expect(deletedDays(move.events[0])).toEqual([THURSDAY]);
    const copy = move.events.find((event) => event.id === "copy")!;
    expect(copy.location).toBe("Davenport Hall 217");
    // The copy hides with MATH 225 under Courses, and a re-import leaves it alone.
    expect(courseOf(copy)).toBe("MATH 225");
    expect(copy.source).toBe("manual");
    expect(move.message).toBe(
      "Moved MATH 225 to Friday, Nov 20, 15:00–15:50 only",
    );
  });

  it("keeps a moved day on the class's own time zone", () => {
    const onCampusTime = { ...mathClass, timeZone: "America/Chicago" };
    const move = moveOccurrence(
      [onCampusTime],
      on([onCampusTime], THURSDAY),
      { date: FRIDAY, startTime: "15:00", endTime: "15:50" },
      "copy",
    )!;
    const copy = move.events.find((event) => event.id === "copy")!;
    expect(copy.timeZone).toBe("America/Chicago");
  });

  it("undoes a move to another day, keeping what changed since", () => {
    const move = moveOccurrence(
      [mathClass, exam],
      on([mathClass], THURSDAY),
      { date: FRIDAY, startTime: "15:00", endTime: "15:50" },
      "copy",
    )!;
    const later = [...move.events, { ...exam, id: "new", title: "Shift" }];
    const undone = undoMove(later, move);
    expect(undone.find((event) => event.id === "copy")).toBeUndefined();
    expect(undone.find((event) => event.id === "math")).toEqual(mathClass);
    expect(undone.map((event) => event.id)).toContain("new");
    expect(move.undoneMessage).toBe(
      "MATH 225 is back on Thursday, Nov 19, 15:00–15:50",
    );
  });

  it("changes nothing when it lands where it was", () => {
    expect(
      moveOccurrence([mathClass], on([mathClass], THURSDAY), {
        date: THURSDAY,
        startTime: "15:00",
        endTime: "15:50",
      }),
    ).toBeNull();
  });
});
