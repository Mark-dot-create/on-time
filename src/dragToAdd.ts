import { formatClockTime, fromMinutes } from "./dates";
import { el } from "./dom";
import {
  columnFor,
  gridOf,
  LAST_MINUTE_OF_DAY,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP_PX,
  minutesAt,
  MOUSE_DRAG_START_PX,
  placePreview,
  SNAP_MINUTES,
  type MinuteRange,
} from "./gridDrag";
import type { ClockTime, DateKey } from "./types";

/**
 * The time range a drag covers: every quarter-hour slot from the one pressed
 * to the one under the pointer, whichever way the drag went. `grid` is the
 * hours on screen; a pointer outside them counts as the first or last slot.
 */
export function dragRange(
  anchorMinutes: number,
  pointerMinutes: number,
  grid: MinuteRange,
): MinuteRange {
  const slotStart = (minutes: number) => {
    const inGrid = Math.min(
      Math.max(minutes, grid.start),
      grid.end - SNAP_MINUTES,
    );
    return Math.floor(inGrid / SNAP_MINUTES) * SNAP_MINUTES;
  };
  const anchorSlot = slotStart(anchorMinutes);
  const pointerSlot = slotStart(pointerMinutes);
  return {
    start: Math.min(anchorSlot, pointerSlot),
    // An event can't end at 24:00, so a drag to midnight ends at 23:59.
    end: Math.min(
      Math.max(anchorSlot, pointerSlot) + SNAP_MINUTES,
      LAST_MINUTE_OF_DAY,
    ),
  };
}

interface Drag {
  date: DateKey;
  pointerId: number;
  isTouch: boolean;
  startX: number;
  startY: number;
  anchorMinutes: number;
  /** Null until the press has turned into a drag. */
  range: MinuteRange | null;
  longPressTimer: number | undefined;
  preview: HTMLElement;
}

/**
 * Lets Mark drag down an empty part of a day in the week grid to pick a time,
 * the way Outlook does. `onPick` runs when the drag ends. With a finger, the
 * drag starts after a short press, so a swipe still scrolls the page.
 *
 * The listeners sit on `container`, which outlives the grid: the grid is
 * redrawn every minute, and a drag has to survive that.
 */
export function enableDragToAdd(
  container: HTMLElement,
  onPick: (date: DateKey, startTime: ClockTime, endTime: ClockTime) => void,
): void {
  let drag: Drag | null = null;

  const update = (clientY: number) => {
    const column = drag && columnFor(container, drag.date);
    if (!drag || !column) {
      return;
    }
    const range = dragRange(
      drag.anchorMinutes,
      minutesAt(column, clientY),
      gridOf(column),
    );
    drag.range = range;
    drag.preview.textContent = `${formatClockTime(fromMinutes(range.start))} – ${formatClockTime(fromMinutes(range.end))}`;
    placePreview(drag.preview, column, range);
  };

  const stop = () => {
    if (!drag) {
      return;
    }
    window.clearTimeout(drag.longPressTimer);
    drag.preview.remove();
    drag = null;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", stop);
    window.removeEventListener("keydown", onKeyDown);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    if (drag.range) {
      update(event.clientY);
      return;
    }
    const distance = Math.hypot(
      event.clientX - drag.startX,
      event.clientY - drag.startY,
    );
    if (drag.isTouch) {
      if (distance > LONG_PRESS_SLOP_PX) {
        stop();
      }
    } else if (distance >= MOUSE_DRAG_START_PX) {
      update(event.clientY);
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    if (drag.range) {
      update(event.clientY);
    }
    const { date, range } = drag;
    stop();
    if (range) {
      onPick(date, fromMinutes(range.start), fromMinutes(range.end));
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      stop();
    }
  };

  container.addEventListener("pointerdown", (event) => {
    const target = event.target as Element;
    const column = target.closest<HTMLElement>(".day-column");
    const isMainButton = event.pointerType !== "mouse" || event.button === 0;
    if (
      drag ||
      !column?.dataset.date ||
      !event.isPrimary ||
      !isMainButton ||
      target.closest(".grid-event")
    ) {
      return;
    }
    const isTouch = event.pointerType === "touch";
    const startY = event.clientY;
    drag = {
      date: column.dataset.date,
      pointerId: event.pointerId,
      isTouch,
      startX: event.clientX,
      startY,
      anchorMinutes: minutesAt(column, startY),
      range: null,
      longPressTimer: isTouch
        ? window.setTimeout(() => update(startY), LONG_PRESS_MS)
        : undefined,
      preview: el("div", "drag-selection"),
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", onKeyDown);
  });

  // Once a finger is dragging out a time, it must not scroll the page too.
  container.addEventListener(
    "touchmove",
    (event) => {
      if (drag?.range) {
        event.preventDefault();
      }
    },
    { passive: false },
  );
}
