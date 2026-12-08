import {
  addDays,
  formatClockTime,
  formatMonthDay,
  formatWeekdayLong,
  formatWeekdayShort,
} from "./dates";
import { el } from "./dom";
import { createDrawer } from "./drawer";
import {
  countLeft,
  homeworkKey,
  isLate,
  PAST_DUE_DAYS,
  type HomeworkDay,
} from "./homework";
import { CHECK, CHEVRON_RIGHT } from "./icons";
import type { DateKey, ScheduleEvent } from "./types";

export interface HomeworkView {
  days: HomeworkDay[];
  /** Unchecked homework from the last week, shown in red above today. */
  pastDue: ScheduleEvent[];
  today: DateKey;
  nowMinutes: number;
  canvasConnected: boolean;
}

export interface HomeworkPanelOptions {
  onSetDone: (homework: ScheduleEvent, done: boolean) => void;
  onOpen: (homework: ScheduleEvent) => void;
  onConnectCanvas: () => void;
  onAddTask: () => void;
  /** Hides the column beside the week, from the Hide button in its heading. */
  onHide: () => void;
}

export interface HomeworkPanel {
  update: (view: HomeworkView) => void;
  /** Slides the list in from the right, for screens too narrow to keep it beside the week. */
  openDrawer: () => void;
}

/**
 * Fills the right-hand homework column and builds the drawer narrower screens
 * use. Both show the same list, kept in step by update().
 */
export function createHomeworkPanel(
  column: HTMLElement,
  options: HomeworkPanelOptions,
): HomeworkPanel {
  const inline = createHomeworkList(options, true);
  column.append(inline.element);
  // The drawer's own title says "Homework", so its list leaves the heading out.
  const drawer = createDrawer("right", "Homework", "Homework");
  const inDrawer = createHomeworkList(options, false);
  drawer.body.append(inDrawer.element);
  return {
    update(view) {
      inline.update(view);
      inDrawer.update(view);
    },
    openDrawer: drawer.open,
  };
}

function createHomeworkList(options: HomeworkPanelOptions, withTitle: boolean) {
  const element = el("section", "homework-list");
  const heading = el("div", "panel-heading");
  const summary = el("span", "homework-left");
  if (withTitle) {
    heading.append(el("h2", "sidebar-heading", "Homework"));
  }
  heading.append(summary);
  // The column beside the week can be hidden right where it is, so nobody has
  // to find the top bar's Homework button first. The drawer has its own ×.
  if (withTitle) {
    const hide = el("button", "link-button homework-hide");
    hide.type = "button";
    hide.innerHTML = `Hide${CHEVRON_RIGHT}`;
    hide.setAttribute("aria-label", "Hide homework");
    hide.setAttribute("aria-controls", "homework-column");
    hide.addEventListener("click", options.onHide);
    heading.append(hide);
  }
  const addTask = el("button", "button secondary small homework-add");
  addTask.type = "button";
  addTask.textContent = "+ Add task";
  addTask.addEventListener("click", options.onAddTask);
  const content = el("div", "homework-days");
  element.append(heading, addTask, content);
  /** What was last drawn, so the once-a-minute redraw skips an unchanged list. */
  let drawn = "";

  function update(view: HomeworkView) {
    const itemKey = (homework: ScheduleEvent) => [
      homework.id,
      homework.title,
      courseLabel(homework),
      homework.endTime,
      homework.done,
      isLate(homework, view.today, view.nowMinutes),
    ];
    const key = JSON.stringify([
      view.today,
      view.canvasConnected,
      view.pastDue.map(itemKey),
      view.days.map((day) => day.items.map(itemKey)),
    ]);
    if (key === drawn) {
      return;
    }
    drawn = key;

    const isEmpty = view.days.length === 0 && view.pastDue.length === 0;
    const left =
      countLeft(view.days) +
      view.pastDue.filter((homework) => !homework.done).length;
    summary.textContent = isEmpty
      ? ""
      : left === 0
        ? "All done"
        : `${left} left`;

    // Redrawing replaces the buttons, so put keyboard focus back where it was.
    const focused = content.contains(document.activeElement)
      ? (document.activeElement as HTMLElement)
      : null;
    const focusedItem =
      focused?.closest<HTMLElement>("[data-uid]")?.dataset.uid;
    const focusedPart = focused?.matches("input") ? "input" : "button";

    content.replaceChildren(...renderContent(view));
    if (focusedItem) {
      content
        .querySelector<HTMLElement>(
          `[data-uid="${CSS.escape(focusedItem)}"] ${focusedPart}`,
        )
        ?.focus();
    }
  }

  function renderContent(view: HomeworkView): HTMLElement[] {
    const groups = view.days.map((day) => renderDay(day, view));
    if (view.pastDue.length > 0) {
      groups.unshift(renderPastDue(view));
    }
    if (groups.length > 0) {
      return groups;
    }
    if (view.canvasConnected) {
      return [el("p", "panel-note", "Nothing due from today on.")];
    }
    const note = el(
      "p",
      "panel-note",
      "Connect your Canvas calendar to see your homework here.",
    );
    const connect = el("button", "button secondary small", "Connect Canvas");
    connect.type = "button";
    connect.addEventListener("click", options.onConnectCanvas);
    return [note, connect];
  }

  function renderDay(day: HomeworkDay, view: HomeworkView): HTMLElement {
    const section = el("section", "homework-day");
    const heading = el("h3", "homework-day-heading");
    const name =
      day.date === view.today
        ? "Today"
        : day.date === addDays(view.today, 1)
          ? "Tomorrow"
          : formatWeekdayLong(day.date);
    heading.append(
      el("span", undefined, name),
      el("span", "homework-day-date", formatMonthDay(day.date)),
    );
    const list = el("ul", "homework-items");
    list.append(
      ...day.items.map((homework) =>
        renderHomeworkItem(homework, options, view.today, view.nowMinutes),
      ),
    );
    section.append(heading, list);
    return section;
  }

  /** Overdue homework not checked off yet, in red so it stands out. */
  function renderPastDue(view: HomeworkView): HTMLElement {
    const section = el("section", "homework-day is-past-due");
    const heading = el("h3", "homework-day-heading");
    heading.append(
      el("span", undefined, "Past due"),
      el("span", "homework-day-date", `Last ${PAST_DUE_DAYS} days`),
    );
    const list = el("ul", "homework-items");
    list.append(
      ...view.pastDue.map((homework) =>
        renderHomeworkItem(
          homework,
          options,
          view.today,
          view.nowMinutes,
          true,
        ),
      ),
    );
    section.append(heading, list);
    return section;
  }

  return { element, update };
}

/**
 * One homework row: a checkbox to check it off, and its title, subject, and
 * due time, which open it. The homework list and the Today screen share it.
 */
export function renderHomeworkItem(
  homework: ScheduleEvent,
  actions: Pick<HomeworkPanelOptions, "onSetDone" | "onOpen">,
  today: DateKey,
  nowMinutes: number,
  pastDue = false,
): HTMLElement {
  const item = el("li", "homework-item cat-homework");
  item.dataset.uid = homeworkKey(homework);
  item.classList.toggle("is-done", homework.done === true);
  const late = isLate(homework, today, nowMinutes);
  item.classList.toggle("is-late", late);

  const check = el("label", "homework-check color-check");
  const checkbox = el("input");
  checkbox.type = "checkbox";
  checkbox.checked = homework.done === true;
  checkbox.setAttribute("aria-label", `Done: ${homework.title}`);
  checkbox.addEventListener("change", () =>
    actions.onSetDone(homework, checkbox.checked),
  );
  const box = el("span", "check-box");
  box.innerHTML = CHECK;
  check.append(checkbox, box);

  const open = el("button", "homework-open");
  open.type = "button";
  const due = pastDue
    ? `${formatWeekdayShort(homework.date)} ${formatMonthDay(homework.date)}, ${formatClockTime(homework.endTime)}`
    : `${late ? "Past due " : ""}${formatClockTime(homework.endTime)}`;
  open.append(el("span", "homework-title", homework.title));
  const course = courseLabel(homework);
  if (course) {
    open.append(el("span", "homework-course", course));
  }
  open.append(el("span", "homework-meta", due));
  open.addEventListener("click", () => actions.onOpen(homework));

  item.append(check, open);
  return item;
}

/** "ECON 202" when Canvas's course name has one, otherwise the name as Canvas gives it. */
function courseLabel(homework: ScheduleEvent): string {
  return homework.courseCode ?? homework.courseName ?? "";
}
