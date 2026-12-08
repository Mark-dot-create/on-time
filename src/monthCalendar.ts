import {
  addMonths,
  formatFullDate,
  formatMonthShort,
  formatMonthYear,
  fromDateKey,
  monthGrid,
  startOfMonth,
} from "./dates";
import { el } from "./dom";
import { CHEVRON_DOWN, CHEVRON_LEFT, CHEVRON_RIGHT } from "./icons";
import type { DateKey } from "./types";

/** What a month calendar highlights. */
export interface CalendarView {
  /** The Monday of the week on screen; its row is shaded. */
  weekStart: DateKey;
  /** The day the calendar opens on: the picked day, or today, when in the week on screen. */
  focusDate: DateKey;
  today: DateKey;
}

export interface MonthCalendar {
  element: HTMLElement;
  /** Redraws for a new view. The month shown follows the week on screen when it changes. */
  update: (view: CalendarView) => void;
  /** Goes back to the days of the focus day's month, for when the calendar is opened again. */
  showFocusMonth: () => void;
  /** Puts keyboard focus on the focus day. */
  focusDay: () => void;
}

const WEEKDAY_INITIALS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * "days" shows one month to pick a day from; "months" shows a year's twelve
 * months, so a far-off date is a few clicks away instead of one month at a time.
 */
type Mode = "days" | "months";

/**
 * A small month calendar where any day can be picked. Today is circled and the
 * week on screen is shaded. Clicking the month's name switches to picking a
 * month and year.
 */
export function createMonthCalendar(
  onPickDay: (day: DateKey) => void,
): MonthCalendar {
  let view: CalendarView | null = null;
  let mode: Mode = "days";
  /** The first day of the month on display. */
  let month: DateKey = "";
  /** What was last drawn, so redraws that change nothing are skipped. */
  let drawn = "";

  const element = el("section", "month-calendar");
  element.setAttribute("aria-label", "Choose a date");

  // The header stays put so its buttons keep keyboard focus while the rest redraws.
  const header = el("div", "month-header");
  const title = el("button", "month-title");
  title.type = "button";
  title.title = "Choose month and year";
  const titleText = el("span");
  title.append(titleText);
  title.insertAdjacentHTML("beforeend", CHEVRON_DOWN);
  title.addEventListener("click", () => {
    mode = mode === "days" ? "months" : "days";
    draw();
  });
  // In "months" the arrows step a whole year.
  const stepButton = (direction: 1 | -1, icon: string) => {
    const button = el("button", "icon-button month-step");
    button.type = "button";
    button.innerHTML = icon;
    button.addEventListener("click", () => {
      month = addMonths(month, direction * (mode === "days" ? 1 : 12));
      draw();
    });
    return button;
  };
  const previous = stepButton(-1, CHEVRON_LEFT);
  const next = stepButton(1, CHEVRON_RIGHT);
  header.append(title, previous, next);

  const days = el("div", "month-days");
  const weekdays = el("div", "month-weekdays");
  weekdays.setAttribute("aria-hidden", "true");
  weekdays.append(...WEEKDAY_INITIALS.map((day) => el("span", undefined, day)));
  const weeks = el("div", "month-weeks");
  days.append(weekdays, weeks);

  const months = el("div", "month-months");
  // Both views share one spot, so switching between them never changes the calendar's height.
  const body = el("div", "month-body");
  body.append(days, months);
  element.append(header, body);

  function draw() {
    const current = view;
    if (!current) {
      return;
    }
    // The app redraws every minute; skip it when nothing here changed.
    const key = `${mode}|${month}|${current.weekStart}|${current.today}`;
    if (key === drawn) {
      return;
    }
    drawn = key;
    const pickingMonth = mode === "months";
    title.setAttribute("aria-expanded", String(pickingMonth));
    titleText.textContent = pickingMonth
      ? month.slice(0, 4)
      : formatMonthYear(month);
    previous.setAttribute(
      "aria-label",
      pickingMonth ? "Previous year" : "Previous month",
    );
    next.setAttribute("aria-label", pickingMonth ? "Next year" : "Next month");
    days.classList.toggle("is-inactive", pickingMonth);
    months.classList.toggle("is-inactive", !pickingMonth);
    if (pickingMonth) {
      drawMonths(current.today);
    } else {
      drawDays(current);
    }
  }

  function drawDays(current: CalendarView) {
    weeks.replaceChildren(
      ...monthGrid(month).map((week) => {
        const row = el("div", "month-week");
        row.classList.toggle("is-shown", week[0] === current.weekStart);
        row.append(...week.map((day) => dayButton(day, current.today)));
        return row;
      }),
    );
  }

  function dayButton(day: DateKey, today: DateKey): HTMLButtonElement {
    const button = el(
      "button",
      "month-day",
      String(fromDateKey(day).getDate()),
    );
    button.type = "button";
    button.dataset.date = day;
    button.setAttribute("aria-label", formatFullDate(day));
    button.classList.toggle("is-other-month", startOfMonth(day) !== month);
    if (day === today) {
      button.classList.add("is-today");
      button.setAttribute("aria-current", "date");
    }
    button.addEventListener("click", () => onPickDay(day));
    return button;
  }

  function drawMonths(today: DateKey) {
    const january = `${month.slice(0, 4)}-01-01`;
    months.replaceChildren(
      ...Array.from({ length: 12 }, (_, index) => {
        const choice = addMonths(january, index);
        const button = el("button", "month-choice", formatMonthShort(choice));
        button.type = "button";
        button.dataset.month = choice;
        button.setAttribute("aria-label", formatMonthYear(choice));
        button.classList.toggle("is-selected", choice === month);
        if (choice === startOfMonth(today)) {
          button.classList.add("is-this-month");
          button.setAttribute("aria-current", "date");
        }
        button.addEventListener("click", () => {
          month = choice;
          mode = "days";
          draw();
          // The month buttons are gone now; keep keyboard focus in the calendar.
          title.focus();
        });
        return button;
      }),
    );
  }

  return {
    element,
    update(nextView) {
      if (!view || nextView.weekStart !== view.weekStart) {
        month = startOfMonth(nextView.focusDate);
        mode = "days";
      }
      view = nextView;
      draw();
    },
    showFocusMonth() {
      if (view) {
        month = startOfMonth(view.focusDate);
        mode = "days";
        draw();
      }
    },
    focusDay() {
      element
        .querySelector<HTMLElement>(`[data-date="${view?.focusDate}"]`)
        ?.focus();
    },
  };
}
