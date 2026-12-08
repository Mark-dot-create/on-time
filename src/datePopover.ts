import { el } from "./dom";
import { createMonthCalendar, type CalendarView } from "./monthCalendar";
import type { DateKey } from "./types";

export interface DatePopover {
  /** Opens the calendar just below the button that was tapped. */
  open: (anchor: HTMLElement, view: CalendarView) => void;
}

/** Keeps the pop-up this far from the screen edges. */
const EDGE_GAP_PX = 16;

/** The month calendar that opens from the dates in the header. */
export function createDatePopover(
  onPickDay: (day: DateKey) => void,
): DatePopover {
  const dialog = el("dialog", "date-popover");
  dialog.setAttribute("aria-label", "Go to a date");
  const body = el("div", "date-popover-body");
  const calendar = createMonthCalendar((day) => {
    dialog.close();
    onPickDay(day);
  });
  body.append(calendar.element);
  dialog.append(body);
  // A click outside the calendar lands on the dialog's backdrop and closes it.
  dialog.addEventListener("click", (click) => {
    if (click.target === dialog) {
      dialog.close();
    }
  });
  document.body.append(dialog);

  return {
    open(anchor, view) {
      calendar.update(view);
      calendar.showFocusMonth();
      dialog.showModal();
      const button = anchor.getBoundingClientRect();
      const width = dialog.offsetWidth;
      // Lined up with the button, but pulled left when it would run off the screen.
      const left = Math.min(
        button.left,
        window.innerWidth - width - EDGE_GAP_PX,
      );
      dialog.style.top = `${button.bottom + 8}px`;
      dialog.style.left = `${Math.max(EDGE_GAP_PX, left)}px`;
      calendar.focusDay();
    },
  };
}
