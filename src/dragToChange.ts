import { formatClockTime, fromMinutes, toMinutes } from "./dates";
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
import type { Occurrence } from "./schedule";
import { isSwiping, stopSwipe } from "./swipeGesture";
import type { ClockTime, DateKey } from "./types";

/** Which part of an event is dragged: the middle moves it, an edge changes its start or end. */
export type DragKind = "move" | "start" | "end";

/** A click right after letting go of a drag belongs to the drag, not to whatever is under the pointer. */
const CLICK_AFTER_DRAG_MS = 400;

/**
 * Where a dragged time lands: on the nearest quarter hour, like drag to add,
 * but only once the pointer has gone half a quarter hour, so a small wobble
 * keeps a class's own time (11:50 stays 11:50).
 */
function snapped(original: number, dragged: number): number {
  return Math.abs(dragged - original) < SNAP_MINUTES / 2
    ? original
    : Math.round(dragged / SNAP_MINUTES) * SNAP_MINUTES;
}

function clamp(value: number, lowest: number, highest: number): number {
  return Math.min(Math.max(value, lowest), highest);
}

/**
 * An event's new time after the pointer moved `deltaMinutes` down (or up, when
 * negative). Moving keeps its length; an edge can't pass the other one, so the
 * event stays at least a quarter hour long (or as long as it was, if shorter).
 * It stays within the hours on screen and ends by 23:59.
 */
export function draggedRange(
  kind: DragKind,
  original: MinuteRange,
  deltaMinutes: number,
  grid: MinuteRange,
): MinuteRange {
  const latestEnd = Math.min(grid.end, LAST_MINUTE_OF_DAY);
  if (kind === "move") {
    const length = original.end - original.start;
    const start = clamp(
      snapped(original.start, original.start + deltaMinutes),
      grid.start,
      latestEnd - length,
    );
    return { start, end: start + length };
  }
  const shortest = Math.min(SNAP_MINUTES, original.end - original.start);
  if (kind === "start") {
    return {
      start: clamp(
        snapped(original.start, original.start + deltaMinutes),
        grid.start,
        original.end - shortest,
      ),
      end: original.end,
    };
  }
  return {
    start: original.start,
    end: clamp(
      snapped(original.end, original.end + deltaMinutes),
      original.start + shortest,
      latestEnd,
    ),
  };
}

export interface DragToChangeOptions {
  /** The event a block in the week grid shows, or undefined when it can't be dragged. */
  occurrenceOf: (block: Element) => Occurrence | undefined;
  /** Runs when a drag ends on a new day or time. */
  onChange: (
    occurrence: Occurrence,
    date: DateKey,
    startTime: ClockTime,
    endTime: ClockTime,
  ) => void;
}

interface Drag {
  occurrence: Occurrence;
  kind: DragKind;
  block: HTMLElement;
  pointerId: number;
  isTouch: boolean;
  startX: number;
  startY: number;
  /** The time of day where the pointer went down. */
  anchorMinutes: number;
  original: MinuteRange;
  /** False until the press has turned into a drag. */
  started: boolean;
  /** Where the event would land if let go now. */
  landing: { date: DateKey; range: MinuteRange } | null;
  longPressTimer: number | undefined;
  preview: HTMLElement;
  previewTime: HTMLElement;
}

/** Whether an event is being dragged right now. */
let changing = false;

/**
 * Whether an event is being dragged. Redrawing the week then would drop the
 * faded block under the pointer, so the once-a-minute redraw waits.
 */
export function isChangingEvent(): boolean {
  return changing;
}

/** The day column under the pointer, or the nearest one past either end of the week. */
function columnAt(container: HTMLElement, clientX: number): HTMLElement | null {
  const columns = [...container.querySelectorAll<HTMLElement>(".day-column")];
  return (
    columns.find((column) => clientX < column.getBoundingClientRect().right) ??
    columns.at(-1) ??
    null
  );
}

/** Keeps the click that ends a drag from also opening the event under the pointer. */
function swallowNextClick() {
  const swallow = (click: MouseEvent) => {
    click.stopPropagation();
    click.preventDefault();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(
    () => window.removeEventListener("click", swallow, { capture: true }),
    CLICK_AFTER_DRAG_MS,
  );
}

/**
 * Lets Mark drag an event in the week grid, like Outlook: the middle moves it
 * to another time or day, and the top or bottom edge changes when it starts
 * or ends. `onChange` runs when it's let go. A plain click still opens the
 * event; with a finger, the drag starts after a short press, so swiping still
 * scrolls the page and swiping left still cancels.
 *
 * The listeners sit on `container`, which outlives the grid's redraws.
 */
export function enableDragToChange(
  container: HTMLElement,
  options: DragToChangeOptions,
): void {
  let drag: Drag | null = null;

  const update = (clientX: number, clientY: number) => {
    if (!drag) {
      return;
    }
    // Moving can go to another day; an edge stays on the event's own day.
    const column =
      drag.kind === "move"
        ? columnAt(container, clientX)
        : columnFor(container, drag.occurrence.date);
    if (!column?.dataset.date) {
      return;
    }
    const range = draggedRange(
      drag.kind,
      drag.original,
      minutesAt(column, clientY) - drag.anchorMinutes,
      gridOf(column),
    );
    drag.landing = { date: column.dataset.date, range };
    drag.previewTime.textContent = `${formatClockTime(fromMinutes(range.start))} – ${formatClockTime(fromMinutes(range.end))}`;
    placePreview(drag.preview, column, range);
  };

  const begin = () => {
    if (!drag) {
      return;
    }
    drag.started = true;
    changing = true;
    drag.block.classList.add("is-being-changed");
    document.documentElement.classList.add(
      drag.kind === "move" ? "is-moving-event" : "is-resizing-event",
    );
  };

  const stop = () => {
    if (!drag) {
      return;
    }
    window.clearTimeout(drag.longPressTimer);
    drag.preview.remove();
    drag.block.classList.remove("is-being-changed");
    document.documentElement.classList.remove(
      "is-moving-event",
      "is-resizing-event",
    );
    drag = null;
    changing = false;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", stop);
    window.removeEventListener("keydown", onKeyDown);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    if (drag.started) {
      update(event.clientX, event.clientY);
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
      begin();
      update(event.clientX, event.clientY);
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    if (!drag.started) {
      // A plain click or tap: the event opens as usual.
      stop();
      return;
    }
    update(event.clientX, event.clientY);
    const { occurrence, landing, original } = drag;
    stop();
    swallowNextClick();
    if (
      landing &&
      (landing.date !== occurrence.date ||
        landing.range.start !== original.start ||
        landing.range.end !== original.end)
    ) {
      options.onChange(
        occurrence,
        landing.date,
        fromMinutes(landing.range.start),
        fromMinutes(landing.range.end),
      );
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !drag) {
      return;
    }
    const wasDragging = drag.started;
    stop();
    if (wasDragging) {
      // Letting go after Esc shouldn't open the event either.
      window.addEventListener("pointerup", swallowNextClick, { once: true });
    }
  };

  container.addEventListener("pointerdown", (event) => {
    const target = event.target as Element;
    const block = target.closest<HTMLElement>(".grid-event");
    const occurrence = block ? options.occurrenceOf(block) : undefined;
    const column = block?.closest<HTMLElement>(".day-column");
    const isMainButton = event.pointerType !== "mouse" || event.button === 0;
    if (
      drag ||
      !block ||
      !occurrence ||
      !column ||
      !event.isPrimary ||
      !isMainButton
    ) {
      return;
    }
    const handle = target.closest(".resize-handle");
    const kind: DragKind = handle
      ? handle.classList.contains("is-top")
        ? "start"
        : "end"
      : "move";
    // A finger or an Apple Pencil, which can also swipe.
    const isTouch = event.pointerType !== "mouse";
    const { clientX: startX, clientY: startY } = event;
    const previewTime = el("span");
    const preview = el("div", "drag-selection is-change");
    preview.append(previewTime, el("small", undefined, occurrence.name));
    drag = {
      occurrence,
      kind,
      block,
      pointerId: event.pointerId,
      isTouch,
      startX,
      startY,
      anchorMinutes: minutesAt(column, startY),
      original: {
        start: toMinutes(occurrence.startTime),
        end: toMinutes(occurrence.endTime),
      },
      started: false,
      landing: null,
      longPressTimer: isTouch
        ? window.setTimeout(() => {
            if (isSwiping()) {
              // The finger is already swiping the event left.
              stop();
              return;
            }
            stopSwipe(block);
            begin();
            update(startX, startY);
          }, LONG_PRESS_MS)
        : undefined,
      preview,
      previewTime,
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", onKeyDown);
  });

  // Once a finger is dragging an event, it must not scroll the page too.
  container.addEventListener(
    "touchmove",
    (event) => {
      if (drag?.started) {
        event.preventDefault();
      }
    },
    { passive: false },
  );
}
