import { el } from "./dom";

/** A finger has to travel this far sideways before a press counts as a swipe. */
const SWIPE_START_PX = 10;
/** How long the event takes to slide open, closed, or away. */
const SETTLE_MS = 160;
/** A tap can follow a swipe by about this long; after that it is a new tap. */
const TAP_AFTER_SWIPE_MS = 400;
/** Width of the button a swipe uncovers. */
const BUTTON_WIDTH_PX = 76;

/** The button a swipe uncovers. */
export interface SwipeAction {
  label: string;
  /** Amber for canceling, green for finishing, gray for putting back. */
  tone: "warn" | "good" | "plain";
  run: () => void;
}

/** How far an event slides, for its width. */
export interface SwipeLayout {
  /** How far the event slides to show its button. */
  openWidth: number;
  /** A swipe at least this far does the action straight away. */
  fullSwipe: number;
}

export function swipeLayout(width: number): SwipeLayout {
  // A narrow block in the iPad's week grid opens three quarters of the way.
  const openWidth = Math.round(Math.min(BUTTON_WIDTH_PX, width * 0.75));
  const fullSwipe = Math.round(
    Math.min(Math.max(openWidth + 40, width * 0.6), width * 0.9),
  );
  return { openWidth, fullSwipe };
}

const justSwiped = new WeakSet<Element>();
/** How to forget each event's press, when a long press starts dragging it instead. */
const swipeStoppers = new WeakMap<Element, () => void>();

/**
 * Stops `element` from turning the press under way into a swipe, because a
 * long press started dragging it to a new time (dragToChange).
 */
export function stopSwipe(element: Element): void {
  swipeStoppers.get(element)?.();
}
/** The one event whose button is showing, and how to close it. */
let openSwipe: { element: Element; close: () => void } | null = null;
/** Whether a finger is moving an event right now. */
let dragging = false;

/**
 * Whether an event is being swiped or has its button showing. Redrawing the
 * week then would snap it shut under the finger, so the once-a-minute redraw
 * waits.
 */
export function isSwiping(): boolean {
  return dragging || (openSwipe !== null && openSwipe.element.isConnected);
}

/**
 * True when a tap on this element shouldn't open the event: it's the tail end
 * of a swipe, or the event's button is showing (the tap closes it).
 */
export function consumeSwipe(element: Element): boolean {
  if (justSwiped.delete(element)) {
    return true;
  }
  if (openSwipe?.element === element) {
    openSwipe.close();
    return true;
  }
  return false;
}

interface Drag {
  pointerId: number;
  startX: number;
  startY: number;
  /** Where the event was when the finger went down: closed (0) or open. */
  startOffset: number;
  moving: boolean;
}

/**
 * Lets a finger (or Apple Pencil) swipe `element` to the left, like Mail on
 * the iPhone: a short swipe uncovers `action` as a button, and a long swipe
 * does it straight away. A mouse can't, so nothing changes on a computer.
 * Swiping up or down still scrolls the page.
 *
 * The button is placed beside the element inside its positioned parent.
 */
export function makeSwipeable(element: HTMLElement, action: SwipeAction): void {
  element.classList.add("is-swipeable");
  let offset = 0;
  let reveal: HTMLElement | null = null;
  let drag: Drag | null = null;

  swipeStoppers.set(element, () => {
    drag = null;
  });

  const layout = () => swipeLayout(element.offsetWidth);

  const showReveal = () => {
    if (reveal) {
      return;
    }
    reveal = el("div", "swipe-reveal");
    reveal.style.top = `${element.offsetTop}px`;
    reveal.style.height = `${element.offsetHeight}px`;
    const button = el("button", `swipe-action is-${action.tone}`, action.label);
    button.type = "button";
    button.addEventListener("click", () => act());
    reveal.append(button);
    element.before(reveal);
  };

  const hideReveal = () => {
    reveal?.remove();
    reveal = null;
  };

  /** Slides the element `next` pixels left and fills the gap with the button. */
  const place = (next: number) => {
    offset = next;
    element.style.transform = next ? `translateX(${-next}px)` : "";
    if (reveal) {
      reveal.style.left = `${element.offsetLeft + element.offsetWidth - next}px`;
      reveal.style.width = `${next}px`;
    }
  };

  const settleTo = (target: number, after?: () => void) => {
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    element.classList.add("is-swipe-settling");
    reveal?.classList.add("is-swipe-settling");
    place(target);
    window.setTimeout(
      () => {
        element.classList.remove("is-swipe-settling");
        reveal?.classList.remove("is-swipe-settling");
        after?.();
      },
      reducedMotion ? 0 : SETTLE_MS,
    );
  };

  /** A tap anywhere else, or scrolling, closes the button. */
  const onOutsidePress = (event: PointerEvent) => {
    const target = event.target as Node;
    if (!element.contains(target) && !reveal?.contains(target)) {
      close();
    }
  };
  const onScroll = () => close();

  const stopWatching = () => {
    if (openSwipe?.element === element) {
      openSwipe = null;
    }
    document.removeEventListener("pointerdown", onOutsidePress, true);
    document.removeEventListener("scroll", onScroll, true);
  };

  const close = () => {
    stopWatching();
    settleTo(0, hideReveal);
  };

  const open = () => {
    if (openSwipe && openSwipe.element !== element) {
      openSwipe.close();
    }
    if (openSwipe?.element !== element) {
      openSwipe = { element, close };
      document.addEventListener("pointerdown", onOutsidePress, true);
      document.addEventListener("scroll", onScroll, {
        capture: true,
        passive: true,
      });
    }
    settleTo(layout().openWidth);
  };

  /** Slides the event away with the button filling the gap, then does the action. */
  const act = () => {
    stopWatching();
    settleTo(element.offsetWidth, () => {
      hideReveal();
      action.run();
      // The week is normally redrawn by now; if this element is still on the
      // page, it goes back where it was.
      element.style.transform = "";
      offset = 0;
    });
  };

  element.addEventListener("pointerdown", (event) => {
    if (drag || !event.isPrimary || event.pointerType === "mouse") {
      return;
    }
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startOffset: offset,
      moving: false,
    };
  });

  element.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const left = drag.startX - event.clientX;
    const vertical = Math.abs(event.clientY - drag.startY);
    if (!drag.moving) {
      if (vertical > SWIPE_START_PX && vertical >= Math.abs(left)) {
        // Scrolling, not swiping.
        drag = null;
        return;
      }
      if (Math.abs(left) < SWIPE_START_PX || Math.abs(left) <= vertical) {
        return;
      }
      if (drag.startOffset === 0 && left < 0) {
        // A swipe to the right on a closed event does nothing.
        drag = null;
        return;
      }
      drag.moving = true;
      dragging = true;
      showReveal();
      try {
        // Keeps the swipe going if the finger slides off the element.
        element.setPointerCapture(drag.pointerId);
      } catch {
        // The touch already ended; the swipe ends with it.
      }
    }
    place(Math.min(Math.max(drag.startOffset + left, 0), element.offsetWidth));
  });

  element.addEventListener("pointerup", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const moved = drag.moving;
    drag = null;
    if (!moved) {
      return;
    }
    dragging = false;
    // The tap that ends a swipe shouldn't also open the event.
    justSwiped.add(element);
    window.setTimeout(() => justSwiped.delete(element), TAP_AFTER_SWIPE_MS);
    const { openWidth, fullSwipe } = layout();
    if (offset >= fullSwipe) {
      act();
    } else if (offset >= openWidth / 2) {
      open();
    } else {
      close();
    }
  });

  // The browser took the touch over, to scroll for example.
  element.addEventListener("pointercancel", () => {
    const moved = drag?.moving === true;
    drag = null;
    if (moved) {
      dragging = false;
      close();
    }
  });
}
