import { el } from "./dom";
import { createDrawer } from "./drawer";
import { CHECK, CHEVRON_DOWN } from "./icons";
import { createMonthCalendar, type CalendarView } from "./monthCalendar";
import type { Semester } from "./semesters";
import type { Category, DateKey } from "./types";
import { weekHoursText, type WeekHours } from "./weekHours";

export interface SidebarView extends CalendarView {
  /** Kinds of events switched off under Show. */
  hidden: ReadonlySet<Category>;
  /** The courses in the semester on screen, listed under Courses. */
  courses: readonly string[];
  /** Courses switched off under Courses. */
  hiddenCourses: ReadonlySet<string>;
  /** The semesters with imported classes, newest first. */
  semesters: readonly Semester[];
  /** The semester the week on screen is part of, or null between semesters. */
  semester: Semester | null;
  /** What the week on screen holds, shown beside each kind under Show. */
  weekHours: WeekHours;
}

export interface SidebarOptions {
  onPickDay: (day: DateKey) => void;
  onPickSemester: (semester: Semester) => void;
  onSetShown: (category: Category, shown: boolean) => void;
  onShowAll: () => void;
  onSetCourseShown: (course: string, shown: boolean) => void;
  onShowAllCourses: () => void;
}

export interface Sidebar {
  update: (view: SidebarView) => void;
  /** Slides the sidebar in from the left, for screens too narrow to keep it beside the week. */
  openDrawer: () => void;
}

/** The order under Show: what Mark checks most first. */
const SHOW_ORDER: readonly Category[] = [
  "class",
  "exam",
  "homework",
  "work",
  "meeting",
  "personal",
];

const SHOW_LABELS: Record<Category, string> = {
  class: "Classes",
  exam: "Exams",
  homework: "Homework",
  work: "Work",
  meeting: "Meetings",
  personal: "Personal",
};

/**
 * Fills the page's sidebar and builds the drawer phones use. Both show the
 * same semester picker, month calendar, and Show list, kept in step by
 * update().
 */
export function createSidebar(
  aside: HTMLElement,
  options: SidebarOptions,
): Sidebar {
  const inline = createSidebarContent(options, () => {});
  aside.append(inline.element);

  const drawer = createDrawer("left", "On Time", "Calendar and filters");
  // Picking a day or a semester closes the drawer so the week behind it is in view.
  const inDrawer = createSidebarContent(options, drawer.close);
  drawer.body.append(inDrawer.element);

  return {
    update(view) {
      inline.update(view);
      inDrawer.update(view);
    },
    openDrawer() {
      inDrawer.showFocusMonth();
      drawer.open();
    },
  };
}

/** What the semester picker shows for a week that is in no semester. */
const BETWEEN_SEMESTERS = "Between semesters";

function createSidebarContent(options: SidebarOptions, beforeJump: () => void) {
  const calendar = createMonthCalendar((day) => {
    beforeJump();
    options.onPickDay(day);
  });

  // A label around the select names it without needing an id, since the
  // sidebar is built twice (beside the week and in the drawer).
  const semesterPicker = el("label", "semester-picker");
  const semesterSelect = el("select", "semester-select");
  const selectFrame = el("span", "semester-select-frame");
  selectFrame.innerHTML = CHEVRON_DOWN;
  selectFrame.prepend(semesterSelect);
  semesterPicker.append(el("span", "sidebar-heading", "Semester"), selectFrame);
  let semesters: readonly Semester[] = [];
  semesterSelect.addEventListener("change", () => {
    const picked = semesters.find(
      (semester) => semester.name === semesterSelect.value,
    );
    if (picked) {
      beforeJump();
      options.onPickSemester(picked);
    }
  });

  /** Rebuilds the choices only when they change, so an open list isn't disturbed. */
  function updateSemesters(view: SidebarView) {
    semesterPicker.hidden = view.semesters.length === 0;
    const names = (list: readonly Semester[]) =>
      list.map((semester) => semester.name).join("|");
    if (names(view.semesters) !== names(semesters)) {
      // Shown, but not offered, while the week on screen is in no semester.
      const between = new Option(BETWEEN_SEMESTERS, "");
      between.disabled = true;
      between.hidden = true;
      semesterSelect.replaceChildren(
        between,
        ...view.semesters.map((semester) => new Option(semester.name)),
      );
    }
    semesters = view.semesters;
    semesterSelect.value = view.semester?.name ?? "";
  }

  const show = createFilterSection(
    "Show",
    "Show every kind of event",
    options.onShowAll,
  );
  const checkboxes = new Map<Category, HTMLInputElement>();
  const hoursLabels = new Map<Category, HTMLElement>();
  for (const category of SHOW_ORDER) {
    const option = createCheckOption(
      `cat-${category}`,
      SHOW_LABELS[category],
      (shown) => options.onSetShown(category, shown),
    );
    checkboxes.set(category, option.checkbox);
    const hours = el("span", "show-hours");
    option.label.append(hours);
    hoursLabels.set(category, hours);
    show.list.append(option.item);
  }

  /** "13 h 20 min" beside Classes, "3 due" beside Homework, for the week on screen. */
  function updateHours(view: SidebarView) {
    for (const [category, label] of hoursLabels) {
      const text = weekHoursText(view.weekHours, category);
      label.textContent = text;
      label.title = text ? `${SHOW_LABELS[category]}: ${text} this week` : "";
    }
  }

  // One checkbox per course in the semester on screen, rebuilt when that changes.
  const courses = createFilterSection(
    "Courses",
    "Show every course",
    options.onShowAllCourses,
  );
  let courseCheckboxes = new Map<string, HTMLInputElement>();
  function updateCourses(view: SidebarView) {
    courses.section.hidden = view.courses.length === 0;
    if (view.courses.join("|") !== [...courseCheckboxes.keys()].join("|")) {
      courseCheckboxes = new Map();
      courses.list.replaceChildren(
        ...view.courses.map((course) => {
          const option = createCheckOption("cat-class", course, (shown) =>
            options.onSetCourseShown(course, shown),
          );
          courseCheckboxes.set(course, option.checkbox);
          return option.item;
        }),
      );
    }
    for (const [course, checkbox] of courseCheckboxes) {
      checkbox.checked = !view.hiddenCourses.has(course);
    }
    courses.showAll.hidden = !view.courses.some((course) =>
      view.hiddenCourses.has(course),
    );
  }

  const element = el("div", "sidebar-content");
  element.append(
    semesterPicker,
    calendar.element,
    show.section,
    courses.section,
  );

  return {
    element,
    update(view: SidebarView) {
      updateSemesters(view);
      calendar.update(view);
      for (const [category, checkbox] of checkboxes) {
        checkbox.checked = !view.hidden.has(category);
      }
      show.showAll.hidden = view.hidden.size === 0;
      updateHours(view);
      updateCourses(view);
    },
    showFocusMonth: calendar.showFocusMonth,
  };
}

/** A filter list under its heading, with a Show all link while something is off. */
function createFilterSection(
  title: string,
  showAllLabel: string,
  onShowAll: () => void,
) {
  const section = el("section", "show-filters");
  const heading = el("div", "show-heading");
  const showAll = el("button", "link-button show-all", "Show all");
  showAll.type = "button";
  // Two lists each have a "Show all", so a screen reader says which.
  showAll.setAttribute("aria-label", showAllLabel);
  showAll.addEventListener("click", onShowAll);
  heading.append(el("h2", "sidebar-heading", title), showAll);
  const list = el("ul", "show-list");
  section.append(heading, list);
  return { section, list, showAll };
}

/** One colored checkbox in a filter list; checked means it shows. */
function createCheckOption(
  colorClass: string,
  name: string,
  onChange: (shown: boolean) => void,
) {
  const checkbox = el("input");
  checkbox.type = "checkbox";
  checkbox.addEventListener("change", () => onChange(checkbox.checked));
  const box = el("span", "check-box");
  box.innerHTML = CHECK;
  const label = el("label", `show-option color-check ${colorClass}`);
  label.append(checkbox, box, el("span", "show-name", name));
  const item = el("li");
  item.append(label);
  return { item, label, checkbox };
}
