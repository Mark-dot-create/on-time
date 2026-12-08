import type { DateKey } from "./types";

/** A drag lands on quarter hours (Mark's choice over 5 or 30 minutes). */
export const SNAP_MINUTES = 15;
/** A mouse has to travel this far before a press counts as a drag, not a click. */
export const MOUSE_DRAG_START_PX = 5;
/** A finger has to rest this long before it drags, so swiping still scrolls. */
export const LONG_PRESS_MS = 400;
/** A finger that moves this far before then is scrolling (or swiping). */
export const LONG_PRESS_SLOP_PX = 10;
/** An event can't end at 24:00, so the latest it can end is 23:59. */
export const LAST_MINUTE_OF_DAY = 23 * 60 + 59;

export interface MinuteRange {
  start: number;
  end: number;
}

/**
 * A day's column in the week grid, as it is on screen right now: the grid is
 * redrawn every minute, and a drag has to survive that.
 */
export function columnFor(
  container: HTMLElement,
  date: DateKey,
): HTMLElement | null {
  return container.querySelector<HTMLElement>(
    `.day-column[data-date="${date}"]`,
  );
}

/** The hours the week grid shows, which weekView writes on the grid. */
export function gridOf(column: HTMLElement): MinuteRange {
  const body = column.parentElement!;
  return {
    start: Number(body.dataset.firstHour) * 60,
    end: Number(body.dataset.lastHour) * 60,
  };
}

/** The time of day at a height in a day's column, in minutes, not rounded. */
export function minutesAt(column: HTMLElement, clientY: number): number {
  const grid = gridOf(column);
  const box = column.getBoundingClientRect();
  return (
    grid.start + ((clientY - box.top) / box.height) * (grid.end - grid.start)
  );
}

/** Draws the outline of the time being dragged in a day's column. */
export function placePreview(
  preview: HTMLElement,
  column: HTMLElement,
  range: MinuteRange,
): void {
  const grid = gridOf(column);
  const percent = (minutes: number) =>
    `${((minutes - grid.start) / (grid.end - grid.start)) * 100}%`;
  preview.style.top = percent(range.start);
  preview.style.height = percent(grid.start + range.end - range.start);
  if (preview.parentElement !== column) {
    column.append(preview);
  }
}
