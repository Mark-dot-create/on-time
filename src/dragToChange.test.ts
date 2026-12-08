import { describe, expect, it } from "vitest";
import { draggedRange } from "./dragToChange";

/** The grid's usual hours, 8:00–18:00, in minutes. */
const grid = { start: 8 * 60, end: 18 * 60 };

const at = (hours: number, minutes = 0) => hours * 60 + minutes;

/** A 50-minute class, 11:00–11:50. */
const econ = { start: at(11), end: at(11, 50) };

describe("draggedRange", () => {
  it("moves an event onto the nearest quarter hour, keeping its length", () => {
    expect(draggedRange("move", econ, 62, grid)).toEqual({
      start: at(12),
      end: at(12, 50),
    });
  });

  it("keeps the time it had when the pointer only wobbles", () => {
    expect(draggedRange("move", econ, 5, grid)).toEqual(econ);
    expect(draggedRange("end", econ, -7, grid)).toEqual(econ);
  });

  it("drags the bottom edge to the nearest quarter hour", () => {
    // 11:50 dragged 30 minutes lower is 12:20, nearest to 12:15.
    expect(draggedRange("end", econ, 30, grid)).toEqual({
      start: at(11),
      end: at(12, 15),
    });
  });

  it("drags the top edge without moving the end", () => {
    expect(draggedRange("start", econ, -60, grid)).toEqual({
      start: at(10),
      end: at(11, 50),
    });
  });

  it("keeps an event at least a quarter hour long when an edge goes past the other", () => {
    expect(draggedRange("end", econ, -120, grid)).toEqual({
      start: at(11),
      end: at(11, 15),
    });
    expect(draggedRange("start", econ, 120, grid)).toEqual({
      start: at(11, 35),
      end: at(11, 50),
    });
  });

  it("lets an event shorter than a quarter hour keep its length", () => {
    const short = { start: at(9), end: at(9, 10) };
    expect(draggedRange("end", short, -30, grid)).toEqual(short);
  });

  it("stays within the hours on screen", () => {
    expect(
      draggedRange("move", { start: at(17), end: at(17, 50) }, 120, grid),
    ).toEqual({ start: at(17, 10), end: at(18) });
    expect(
      draggedRange("move", { start: at(9), end: at(9, 50) }, -180, grid),
    ).toEqual({ start: at(8), end: at(8, 50) });
    expect(draggedRange("start", econ, -600, grid).start).toBe(at(8));
  });

  it("ends by 23:59 on a grid that runs to midnight", () => {
    const lateGrid = { start: at(8), end: at(24) };
    expect(
      draggedRange("end", { start: at(23), end: at(23, 30) }, 60, lateGrid),
    ).toEqual({ start: at(23), end: at(23, 59) });
  });
});
