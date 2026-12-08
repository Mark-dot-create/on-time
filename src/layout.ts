import { toMinutes } from "./dates";
import type { Occurrence } from "./schedule";

export interface PlacedOccurrence {
  occurrence: Occurrence;
  /** Which side-by-side lane the event sits in, starting at 0. */
  lane: number;
  /** How many lanes its group of overlapping events needs. */
  laneCount: number;
}

/**
 * Places one day's events so overlapping ones sit side by side instead of on
 * top of each other. Events that overlap form a group; each event takes the
 * first lane in its group that is free by the time it starts.
 */
export function placeOverlapping(
  occurrences: Occurrence[],
): PlacedOccurrence[] {
  const sorted = [...occurrences].sort(
    (a, b) =>
      toMinutes(a.startTime) - toMinutes(b.startTime) ||
      toMinutes(b.endTime) - toMinutes(a.endTime),
  );

  const placed: PlacedOccurrence[] = [];
  let group: PlacedOccurrence[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -1;

  const closeGroup = () => {
    for (const item of group) {
      item.laneCount = laneEnds.length;
    }
    placed.push(...group);
    group = [];
    laneEnds = [];
  };

  for (const occurrence of sorted) {
    const start = toMinutes(occurrence.startTime);
    const end = toMinutes(occurrence.endTime);
    if (start >= groupEnd) {
      closeGroup();
    }
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else {
      laneEnds[lane] = end;
    }
    group.push({ occurrence, lane, laneCount: 1 });
    groupEnd = Math.max(groupEnd, end);
  }
  closeGroup();
  return placed;
}

/** The grid always shows at least this range. */
const DEFAULT_FIRST_HOUR = 8;
const DEFAULT_LAST_HOUR = 18;
/** Room kept around the time now, so its line never sits on the grid's edge. */
const NOW_MARGIN_MINUTES = 30;

/**
 * The hours the week grid shows: 8:00–18:00, stretched to fit every event
 * and, in the week with today in it, the time now, so "now" is always on
 * the grid. `nowMinutes` is null for other weeks.
 */
export function gridHours(
  occurrences: Occurrence[],
  nowMinutes: number | null,
): { firstHour: number; lastHour: number } {
  const starts = occurrences.map(({ startTime }) => toMinutes(startTime));
  const ends = occurrences.map(({ endTime }) => toMinutes(endTime));
  if (nowMinutes !== null) {
    starts.push(nowMinutes - NOW_MARGIN_MINUTES);
    ends.push(nowMinutes + NOW_MARGIN_MINUTES);
  }
  const earliest = Math.min(...starts, DEFAULT_FIRST_HOUR * 60);
  const latest = Math.max(...ends, DEFAULT_LAST_HOUR * 60);
  return {
    firstHour: Math.max(0, Math.floor(earliest / 60)),
    lastHour: Math.min(24, Math.ceil(latest / 60)),
  };
}

/*
 * The heights of a week-grid block's parts, from style.css (16 px to a rem):
 * its padding and borders, the start time, a line of the name, and the place.
 */
const BLOCK_EDGES_PX = 14;
const TIME_LINE_PX = 19;
const NAME_LINE_PX = 16.4;
const PLACE_LINE_PX = 15;
/** Even on a long block, a name past three lines is cut off with "…". */
const MAX_NAME_LINES = 3;

/**
 * How many lines a block's name may wrap onto: as many as fit between the
 * start time and the place (kept on the block, Mark's choice on 2026-11-04),
 * at least one and at most three, so "Study for ECON 202 Final" isn't cut
 * off on a 2-hour block.
 */
export function nameLines(blockHeightPx: number, hasPlace: boolean): number {
  const room =
    blockHeightPx -
    BLOCK_EDGES_PX -
    TIME_LINE_PX -
    (hasPlace ? PLACE_LINE_PX : 0);
  return Math.max(1, Math.min(MAX_NAME_LINES, Math.floor(room / NAME_LINE_PX)));
}
