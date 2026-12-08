import { describe, expect, it } from "vitest";
import { dragRange } from "./dragToAdd";

/** The grid's usual hours, 8:00–18:00, in minutes. */
const grid = { start: 8 * 60, end: 18 * 60 };

const at = (hours: number, minutes = 0) => hours * 60 + minutes;

describe("dragRange", () => {
  it("covers from the slot pressed to the slot under the pointer", () => {
    expect(dragRange(at(10, 20), at(11, 40), grid)).toEqual({
      start: at(10, 15),
      end: at(11, 45),
    });
  });

  it("gives the same range when the drag goes upward", () => {
    expect(dragRange(at(11, 40), at(10, 20), grid)).toEqual({
      start: at(10, 15),
      end: at(11, 45),
    });
  });

  it("is one quarter hour when the pointer stays in the slot it pressed", () => {
    expect(dragRange(at(14, 2), at(14, 9), grid)).toEqual({
      start: at(14),
      end: at(14, 15),
    });
  });

  it("stops at the grid's last hour when the pointer goes below it", () => {
    expect(dragRange(at(17), at(19, 30), grid)).toEqual({
      start: at(17),
      end: at(18),
    });
  });

  it("stops at the grid's first hour when the pointer goes above it", () => {
    expect(dragRange(at(9), at(6), grid)).toEqual({
      start: at(8),
      end: at(9, 15),
    });
  });

  it("ends at 23:59 rather than 24:00 on a grid that runs to midnight", () => {
    const lateGrid = { start: at(8), end: at(24) };
    expect(dragRange(at(22), at(23, 55), lateGrid)).toEqual({
      start: at(22),
      end: at(23, 59),
    });
  });
});
