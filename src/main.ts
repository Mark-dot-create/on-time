import "./style.css";
import type { Account } from "./account";
import { createAccountDialog } from "./accountDialog";
import { MIN_NEW_PASSWORD_LENGTH } from "./accountErrors";
import { createAssistantPanel } from "./assistantPanel";
import { fetchBusTrip } from "./bus";
import { calendarTitle, MAX_NAME_LENGTH } from "./calendarTitle";
import type { CloudSync, SyncChange } from "./cloudSync";
import { normalizeCanvasFeedUrl, replaceCanvasHomework } from "./canvas";
import { createCanvasDialog } from "./canvasDialog";
import { fetchCanvasHomework } from "./canvasSync";
import { isEmpty, type AppData } from "./cloudData";
import { createDatePopover } from "./datePopover";
import {
  addDays,
  deviceTimeZone,
  formatClockTime,
  formatWeekRange,
  isInWeek,
  isValidClockTime,
  isValidDateKey,
  startOfWeek,
  toDateKey,
} from "./dates";
import type { DeviceReminders } from "./deviceReminder";
import { el } from "./dom";
import { tripStart } from "./directions";
import { enableDragToAdd } from "./dragToAdd";
import { enableDragToChange, isChangingEvent } from "./dragToChange";
import { createEventDialog } from "./eventDialog";
import { createPrivacyDialog } from "./privacyDialog";
import { createSettingDialog } from "./settingDialog";
import { accountsAvailable } from "./supabaseConfig";
import { findBuildingOnMap, findOnMap } from "./geocode";
import { buildingsToLookUp, NO_PLACES, placeKey } from "./places";
import { createHomeDialog } from "./homeDialog";
import {
  countDueToday,
  homeworkKey,
  pastDueHomework,
  upcomingHomework,
} from "./homework";
import { createHomeworkPanel } from "./homeworkPanel";
import { parseClassSchedule } from "./ics";
import { LEAVE_HEADS_UP_MINUTES } from "./leaveReminder";
import {
  CALENDAR,
  CHECKLIST,
  CHEVRON_LEFT,
  CHEVRON_RIGHT,
  CLOSE,
  MENU,
  PALETTE,
  PERSON,
  SPARKLE,
} from "./icons";
import type { CalendarView } from "./monthCalendar";
import { moveOccurrence, undoMove } from "./moveEvent";
import {
  reminderSupport,
  type LeaveReminderStatus,
  type ReminderObstacle,
  type ReminderStatus,
} from "./reminderSupport";
import {
  landingOnOwnClock,
  occurrencesOn,
  ownOccurrence,
  withTimeZones,
  type Occurrence,
  type PhoneClock,
} from "./schedule";
import { importClasses } from "./scheduleImport";
import {
  coursesIn,
  semesterOfWeek,
  semestersIn,
  semesterStartingPoint,
} from "./semesters";
import { createSettingsPanel } from "./settingsPanel";
import { renderSetupChecklist } from "./setupChecklist";
import {
  isSetupComplete,
  setupProgress,
  setupSteps,
  type SetupStepId,
} from "./setupSteps";
import { createSidebar } from "./sidebar";
import { putBack, swipeChange, type SwipeKind } from "./swipe";
import { takeTappedLink } from "./tappedLink";
import { isSwiping } from "./swipeGesture";
import {
  loadAccountName,
  loadCanvasSettings,
  loadEvents,
  loadHiddenCategories,
  loadHiddenCourses,
  loadHome,
  loadPlaces,
  loadHomeworkCollapsed,
  loadLeaveReminders,
  loadReminderTime,
  loadSetupDismissed,
  loadSidebarCollapsed,
  loadTheme,
  saveAccountName,
  saveCanvasSettings,
  saveEvents,
  saveHiddenCategories,
  saveHiddenCourses,
  saveHome,
  savePlaces,
  saveHomeworkCollapsed,
  saveLeaveReminders,
  saveReminderTime,
  saveSetupDismissed,
  saveSidebarCollapsed,
  saveTheme,
} from "./storage";
import { createBusCache } from "./today";
import { applyTheme, isThemeId, THEMES, type ThemeId } from "./theme";
import { renderTodayView } from "./todayView";
import type {
  Category,
  ClockTime,
  DateKey,
  LatLng,
  ScheduleEvent,
} from "./types";
import {
  currentForecast,
  forecastArea,
  type DayWeather,
  type Forecast,
} from "./weather";
import { weekHours } from "./weekHours";
import { draggableOccurrence, renderWeekView } from "./weekView";

document.querySelector<HTMLDivElement>("#app")!.innerHTML = `
  <header class="app-header">
    <div class="brand">
      <button type="button" class="icon-button menu-button" data-action="menu" aria-controls="sidebar">${MENU}</button>
      <span class="brand-mark" aria-hidden="true"></span>
      <h1 class="calendar-title"></h1>
    </div>
    <nav class="week-nav" aria-label="Choose week">
      <button type="button" class="icon-button" data-action="previous-week" aria-label="Previous week">${CHEVRON_LEFT}</button>
      <button type="button" class="button secondary small" data-action="this-week">Today</button>
      <button type="button" class="icon-button" data-action="next-week" aria-label="Next week">${CHEVRON_RIGHT}</button>
      <button type="button" class="week-picker" data-action="pick-date" aria-haspopup="dialog" title="Go to a date">
        <span class="week-label"></span>
        ${CALENDAR}
      </button>
    </nav>
    <div class="view-switch" role="group" aria-label="Today or week">
      <button type="button" class="view-switch-button" data-action="show-today">Today</button>
      <button type="button" class="view-switch-button" data-action="show-week">Week</button>
    </div>
    <label class="icon-button theme-button" title="Theme">
      ${PALETTE}
      <select class="theme-picker" aria-label="Theme"></select>
    </label>
    <button type="button" class="icon-button homework-button" data-action="homework" aria-controls="homework-column">
      ${CHECKLIST}
      <span class="homework-button-label">Homework</span>
      <span class="count-badge" aria-hidden="true" hidden></span>
    </button>
    <div class="header-actions">
      <button type="button" class="icon-button" data-action="settings" aria-label="Account and settings" title="Account and settings">${PERSON}</button>
      <button type="button" class="button secondary" data-action="import">Import schedule</button>
      <button type="button" class="button secondary assistant-button" data-action="assistant" aria-label="Ask AI" title="Ask AI to add or change events">${SPARKLE}<span class="assistant-button-label">Ask AI</span></button>
      <button type="button" class="button primary" data-action="add">Add event</button>
    </div>
  </header>
  <div class="app-body">
    <aside class="sidebar" id="sidebar" aria-label="Calendar and filters"></aside>
    <main class="main-column">
      <section class="setup-card" aria-label="Finish setting up" hidden></section>
      <section class="today-view" aria-label="Today"></section>
      <div class="week-view"></div>
    </main>
    <aside class="homework-column" id="homework-column" aria-label="Homework"></aside>
  </div>
  <input type="file" class="import-input" accept=".ics,text/calendar" hidden />
  <div class="toast" role="status" aria-live="polite"></div>
`;

const titleHeading = document.querySelector<HTMLElement>(".calendar-title")!;
const weekLabel = document.querySelector<HTMLElement>(".week-label")!;
const weekPicker = document.querySelector<HTMLButtonElement>(".week-picker")!;
const menuButton = document.querySelector<HTMLButtonElement>(".menu-button")!;
const homeworkButton =
  document.querySelector<HTMLButtonElement>(".homework-button")!;
const homeworkCount =
  homeworkButton.querySelector<HTMLElement>(".count-badge")!;
const weekViewContainer = document.querySelector<HTMLElement>(".week-view")!;
const todayContainer = document.querySelector<HTMLElement>(".today-view")!;
const viewSwitch = document.querySelector<HTMLElement>(".view-switch")!;
const setupCard = document.querySelector<HTMLElement>(".setup-card")!;
enableDragToAdd(weekViewContainer, (date, startTime, endTime) =>
  eventDialog.openForNew(date, { startTime, endTime }),
);
enableDragToChange(weekViewContainer, {
  occurrenceOf: draggableOccurrence,
  onChange: moveByDragging,
});
const sidebar = createSidebar(
  document.querySelector<HTMLElement>(".sidebar")!,
  {
    onPickDay: goToDate,
    onPickSemester: (semester) =>
      goToDate(semesterStartingPoint(semester, todayKey())),
    onSetShown: setCategoryShown,
    onShowAll: showAllCategories,
    onSetCourseShown: setCourseShown,
    onShowAllCourses: showAllCourses,
  },
);
const datePopover = createDatePopover(goToDate);
const homeworkPanel = createHomeworkPanel(
  document.querySelector<HTMLElement>(".homework-column")!,
  {
    onSetDone: setHomeworkDone,
    onOpen: openHomework,
    onConnectCanvas: () => canvasDialog.open(),
    onAddTask: () => eventDialog.openForNewTask(todayKey()),
    onHide: hideHomeworkColumn,
  },
);
/** Opens homework or a task in the event dialog, from the homework list or the Today screen. */
function openHomework(homework: ScheduleEvent) {
  eventDialog.openForOccurrence(occurrencesOn([homework], homework.date)[0]);
}
const importInput = document.querySelector<HTMLInputElement>(".import-input")!;
const toast = document.querySelector<HTMLDivElement>(".toast")!;

let events: ScheduleEvent[] = loadEvents();
let home = loadHome();
let theme = loadTheme();
applyTheme(theme);
const themePicker = document.querySelector<HTMLSelectElement>(".theme-picker")!;
for (const { id, label } of THEMES) {
  themePicker.add(new Option(label, id));
}
themePicker.value = theme;
themePicker.addEventListener("change", () => {
  if (isThemeId(themePicker.value)) {
    setTheme(themePicker.value);
  }
});
/** Class buildings looked up on the map near the apartment. */
let places = loadPlaces();
let canvas = loadCanvasSettings();
/** Kinds of events switched off under Show, remembered on this device only. */
let hiddenCategories = loadHiddenCategories();
/** Courses switched off under Courses, remembered on this device only. */
let hiddenCourses = loadHiddenCourses();
/**
 * Overdue homework checked off in the list since the app opened. It stays in
 * the Past due group, crossed out, so a mistaken tap can be undone there.
 */
const justCheckedHomework = new Set<string>();
/** Whether ☰ hid the left sidebar for a wider week, remembered on this device. */
let sidebarCollapsed = loadSidebarCollapsed();
/** The same width as the CSS rule that puts the sidebar beside the week instead of in a drawer. */
const sidebarBesideWeek = window.matchMedia("(min-width: 1100px)");
/** Whether the homework button hid the homework column for a wider week, remembered on this device. */
let homeworkCollapsed = loadHomeworkCollapsed();
/** The same width as the CSS rule that puts the homework list beside the week instead of in a drawer. */
const homeworkBesideWeek = window.matchMedia("(min-width: 1400px)");
/** The same width as the CSS rule that shows the day list instead of the week grid. */
const phoneLayout = window.matchMedia("(max-width: 760px)");
/** On phones, the Today screen or the week list. The app opens on Today. */
type PhoneView = "today" | "week";
let phoneView: PhoneView = "today";
/** Whether the "Finish setting up" card was closed on this device. */
let setupDismissed = loadSetupDismissed();
/** What the homework button's badge counts ("2 past due"), for its spoken label. */
let homeworkCounts: string[] = [];

/** Homework is fetched again when the app is opened or comes back after this long. */
const CANVAS_REFRESH_MINUTES = 30;
let weekStart = startOfWeek(todayKey());
/** The last day picked in a month calendar, which opens on it while its week is on screen. */
let pickedDate: DateKey | null = null;

/** Supabase code, loaded only when accounts are set up (see accounts.ts). */
const accounts = accountsAvailable ? import("./accounts") : null;
let account: Account | null = null;
/** The name in the header; the last one shown here until the account loads, so it doesn't flash. */
let accountName = accountsAvailable ? loadAccountName() : "";
let cloud: CloudSync | null = null;

/** When this device's daily reminder goes off, or null when it's off here. */
let reminderTime = loadReminderTime();
/** Whether this device gets a notification when it's time to leave for an event. */
let leaveReminders = loadLeaveReminders();
/** Evening leaves time to do what's due tonight and to see what's due tomorrow. */
const DEFAULT_REMINDER_TIME = "20:00";

/** The forecast for the day headings; null until it arrives, or when it can't. */
let forecast: Forecast | null = null;
const NO_WEATHER: ReadonlyMap<DateKey, DayWeather> = new Map();
/** The Today screen's bus on wet days, asked about at most every 15 minutes; an answer redraws it. */
const busFor = createBusCache(fetchBusTrip, () => {
  if (!isSwiping()) {
    render();
  }
});

/** A copy of this device's data from just before signing in, in case it's ever needed. */
const BACKUP_KEY = "on-time:backup-before-sign-in:v1";

function todayKey() {
  return toDateKey(new Date());
}

/** Where this phone is, so Week and Today show every event on its clock. */
function phoneClock(): PhoneClock {
  return { here: deviceTimeZone(), home };
}

/** Opens an event tapped on Week or Today, on its own clock, where changes are saved. */
function openTapped(occurrence: Occurrence) {
  eventDialog.openForOccurrence(ownOccurrence(occurrence));
}

function deviceData(): AppData {
  return { events, home, canvas, places };
}

/**
 * Saves everything on this device and, when signed in, to the account too.
 * Returns false if this device refused to save.
 */
function saveAll(): boolean {
  const saved =
    saveEvents(events) &&
    saveHome(home) &&
    saveCanvasSettings(canvas) &&
    savePlaces(places);
  cloud?.save(deviceData());
  // A new class, place, or apartment may have buildings to look up.
  void lookUpPlaces();
  return saved;
}

/** Shows data that came from the account and keeps a copy on this device. */
function applyData(data: AppData) {
  events = data.events;
  home = data.home;
  canvas = data.canvas;
  places = data.places;
  saveEvents(events);
  saveHome(home);
  saveCanvasSettings(canvas);
  savePlaces(places);
  fillInTimeZones();
  render();
  void refreshWeather();
  void lookUpPlaces();
}

function render() {
  const now = new Date();
  const today = toDateKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const isEmptyCalendar = events.length === 0;
  document.body.classList.toggle("is-empty", isEmptyCalendar);
  // A new calendar shows the welcome, which takes the week's place, so no Today yet.
  document.body.classList.toggle(
    "shows-today",
    phoneView === "today" && !isEmptyCalendar,
  );
  updateViewSwitch(isEmptyCalendar);
  titleHeading.textContent = calendarTitle(accountName);
  // A long name is cut short with "…"; hovering shows all of it.
  titleHeading.title = titleHeading.textContent;
  const weekRange = formatWeekRange(weekStart);
  weekLabel.replaceChildren(
    weekRange.days,
    el("span", "week-year", `, ${weekRange.year}`),
  );
  const semesters = semestersIn(events);
  const semester = semesterOfWeek(semesters, weekStart);
  sidebar.update({
    ...calendarView(),
    hidden: hiddenCategories,
    semesters,
    semester,
    courses: coursesIn(events, semester),
    hiddenCourses,
    weekHours: weekHours(events, weekStart, phoneClock()),
  });
  updateMenuButton();
  renderHomework(today, nowMinutes);

  renderSetupCard(isEmptyCalendar);
  if (isEmptyCalendar) {
    todayContainer.replaceChildren();
    renderEmptyState();
    return;
  }
  renderWeekView(weekViewContainer, {
    weekStart,
    events,
    today,
    nowMinutes,
    hiddenCategories,
    hiddenCourses,
    weather: forecast?.days ?? NO_WEATHER,
    clock: phoneClock(),
    onEventClick: openTapped,
    onEventSwipe: swipeEvent,
    onShowAll: showEverything,
  });
  renderToday(today, nowMinutes);
}

/** Marks which of Today and Week is showing; a calendar with nothing in it has only the welcome. */
function updateViewSwitch(isEmptyCalendar: boolean) {
  viewSwitch.hidden = isEmptyCalendar;
  for (const button of viewSwitch.querySelectorAll<HTMLElement>(
    "[data-action]",
  )) {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.action === `show-${phoneView}`),
    );
  }
}

/**
 * The Today screen, drawn only while it shows (on phones), so a wide screen
 * never asks about buses for it.
 */
function renderToday(today: DateKey, nowMinutes: number) {
  if (phoneView !== "today" || !phoneLayout.matches) {
    todayContainer.replaceChildren();
    return;
  }
  renderTodayView(todayContainer, {
    events,
    today,
    nowMinutes,
    hiddenCategories,
    hiddenCourses,
    home,
    places,
    forecast,
    pastDue: pastDueHomework(events, today, justCheckedHomework),
    busFor,
    clock: phoneClock(),
    onOpenEvent: openTapped,
    onSetHomeworkDone: setHomeworkDone,
    onOpenHomework: openHomework,
    onOpenHomeworkList: openHomeworkList,
    onSetHome: () => homeDialog.open(),
  });
}

/**
 * Switches the phone between the Today screen and the week list. Both start
 * from this week, so Week also does what Today in the week bar does on wider
 * screens (that button is hidden on phones). Week scrolls to now, Today to the top.
 */
function showPhoneView(view: PhoneView) {
  phoneView = view;
  weekStart = startOfWeek(todayKey());
  pickedDate = null;
  render();
  if (view === "week") {
    scrollToNow();
  } else {
    window.scrollTo({ top: 0 });
  }
}

/**
 * ☰ hides and shows the sidebar where it sits beside the week, and opens it as
 * a drawer on narrower screens. Its dot means something is switched off under
 * Show or Courses while those lists are out of sight.
 */
function updateMenuButton() {
  const besideWeek = sidebarBesideWeek.matches;
  document.body.classList.toggle("sidebar-collapsed", sidebarCollapsed);
  const label = !besideWeek
    ? "Calendar and filters"
    : sidebarCollapsed
      ? "Show sidebar"
      : "Hide sidebar";
  const showsDot = hidesSomething() && !(besideWeek && !sidebarCollapsed);
  menuButton.classList.toggle("has-hidden", showsDot);
  menuButton.title = label;
  menuButton.setAttribute(
    "aria-label",
    showsDot ? `${label} (some events hidden)` : label,
  );
  if (besideWeek) {
    menuButton.setAttribute("aria-expanded", String(!sidebarCollapsed));
  } else {
    menuButton.removeAttribute("aria-expanded");
  }
}

/**
 * The homework list, and on the button that opens it how many are due today
 * or past due (red when any are past due).
 */
function renderHomework(today: DateKey, nowMinutes: number) {
  const days = upcomingHomework(events, today);
  const pastDue = pastDueHomework(events, today, justCheckedHomework);
  homeworkPanel.update({
    days,
    pastDue,
    today,
    nowMinutes,
    canvasConnected: canvas.feedUrl !== "",
  });
  const dueToday = countDueToday(days, today);
  const late = pastDue.filter((homework) => !homework.done).length;
  homeworkCount.hidden = dueToday + late === 0;
  homeworkCount.textContent = String(dueToday + late);
  homeworkCount.classList.toggle("is-late", late > 0);
  homeworkCounts = [
    ...(late > 0 ? [`${late} past due`] : []),
    ...(dueToday > 0 ? [`${dueToday} due today`] : []),
  ];
  updateHomeworkButton();
}

/**
 * The homework button hides and shows the homework column where it sits beside
 * the week, the way ☰ does for the left sidebar, and opens the list as a
 * drawer on narrower screens.
 */
function updateHomeworkButton() {
  const besideWeek = homeworkBesideWeek.matches;
  document.body.classList.toggle("homework-collapsed", homeworkCollapsed);
  const label = !besideWeek
    ? "Homework"
    : homeworkCollapsed
      ? "Show homework"
      : "Hide homework";
  homeworkButton.title = label;
  homeworkButton.setAttribute(
    "aria-label",
    [label, ...homeworkCounts].join(", "),
  );
  if (besideWeek) {
    homeworkButton.setAttribute("aria-expanded", String(!homeworkCollapsed));
  } else {
    homeworkButton.removeAttribute("aria-expanded");
  }
}

/**
 * The Hide button in the homework column's heading. Focus moves to the top
 * bar's Homework button, which brings the column back, so it isn't lost.
 */
function hideHomeworkColumn() {
  homeworkCollapsed = true;
  saveHomeworkCollapsed(true);
  updateHomeworkButton();
  homeworkButton.focus();
}

/** Brings the homework list into view, for when Mark taps a reminder. */
function openHomeworkList() {
  if (!homeworkBesideWeek.matches) {
    homeworkPanel.openDrawer();
  } else if (homeworkCollapsed) {
    homeworkCollapsed = false;
    saveHomeworkCollapsed(false);
    updateHomeworkButton();
  }
}

function setHomeworkDone(
  homework: ScheduleEvent,
  done: boolean,
  offerUndo = false,
) {
  if (done) {
    justCheckedHomework.add(homeworkKey(homework));
  } else {
    justCheckedHomework.delete(homeworkKey(homework));
  }
  updateEvents(
    events.map((event) =>
      event.id === homework.id ? { ...event, done } : event,
    ),
    done
      ? `"${homework.title}" is done`
      : `"${homework.title}" is back on your list`,
    offerUndo
      ? { label: "Undo", run: () => setHomeworkDone(homework, !done) }
      : undefined,
  );
}

/**
 * Acts on an event swiped to the left on a phone or an iPad. Nothing asks
 * "are you sure?"; the message offers Undo instead.
 */
function swipeEvent(shown: Occurrence, kind: SwipeKind) {
  const occurrence = ownOccurrence(shown);
  const { event } = occurrence;
  if (kind === "done" || kind === "not-done") {
    setHomeworkDone(event, kind === "done", true);
    return;
  }
  const change = swipeChange(events, occurrence, kind);
  updateEvents(
    change.events,
    change.message,
    undoTo(event, change.undoneMessage),
  );
}

/**
 * Acts on an event dragged to a new time or day in the week grid. Only that
 * day changes, straight away, and the message offers Undo (Mark's choice).
 */
function moveByDragging(
  occurrence: Occurrence,
  date: DateKey,
  startTime: ClockTime,
  endTime: ClockTime,
) {
  const landing = landingOnOwnClock(
    occurrence,
    { date, startTime, endTime },
    deviceTimeZone(),
  );
  if (!landing) {
    showToast(
      "It can't go there: on its own clock it would run past midnight.",
      "error",
    );
    return;
  }
  const move = moveOccurrence(events, ownOccurrence(occurrence), landing);
  if (!move) {
    return;
  }
  updateEvents(move.events, move.message, {
    label: "Undo",
    run: () => updateEvents(undoMove(events, move), move.undoneMessage),
  });
}

/** An Undo button that puts `before` back the way it was. */
function undoTo(before: ScheduleEvent, undoneMessage: string): ToastAction {
  return {
    label: "Undo",
    run: () => updateEvents(putBack(events, before), undoneMessage),
  };
}

/** The week on screen and the day in it to open the month calendar on. */
function calendarView(): CalendarView {
  const today = todayKey();
  const focusDate =
    [pickedDate, today].find((day) => day && isInWeek(day, weekStart)) ??
    weekStart;
  return { weekStart, focusDate, today };
}

function setCategoryShown(category: Category, shown: boolean) {
  const next = new Set(hiddenCategories);
  if (shown) {
    next.delete(category);
  } else {
    next.add(category);
  }
  updateHiddenCategories(next);
}

function showAllCategories() {
  updateHiddenCategories(new Set());
}

function updateHiddenCategories(next: Set<Category>) {
  hiddenCategories = next;
  // Only a display preference, so a refused save just means it resets next time.
  saveHiddenCategories(hiddenCategories);
  render();
}

function setCourseShown(course: string, shown: boolean) {
  const next = new Set(hiddenCourses);
  if (shown) {
    next.delete(course);
  } else {
    next.add(course);
  }
  updateHiddenCourses(next);
}

function showAllCourses() {
  updateHiddenCourses(new Set());
}

function updateHiddenCourses(next: Set<string>) {
  hiddenCourses = next;
  // Like Show, a refused save just means it resets next time.
  saveHiddenCourses(hiddenCourses);
  render();
}

/** For a week where everything is switched off: turns Show and Courses all back on. */
function showEverything() {
  hiddenCategories = new Set();
  hiddenCourses = new Set();
  saveHiddenCategories(hiddenCategories);
  saveHiddenCourses(hiddenCourses);
  render();
}

/** Whether Show, or Courses for the semester on screen, has anything switched off. */
function hidesSomething(): boolean {
  const semester = semesterOfWeek(semestersIn(events), weekStart);
  return (
    hiddenCategories.size > 0 ||
    coursesIn(events, semester).some((course) => hiddenCourses.has(course))
  );
}

/** Starts the setup step a person picked from the welcome or the setup card. */
function startSetupStep(id: SetupStepId) {
  if (id === "schedule") {
    importInput.click();
  } else if (id === "apartment") {
    homeDialog.open();
  } else {
    canvasDialog.open();
  }
}

/**
 * Above the week, the setup steps still left, until all three are done or the
 * card is closed. A calendar with nothing in it shows the welcome instead.
 */
function renderSetupCard(isEmptyCalendar: boolean) {
  const steps = setupSteps(deviceData());
  setupCard.hidden =
    isEmptyCalendar || setupDismissed || isSetupComplete(steps);
  if (setupCard.hidden) {
    setupCard.replaceChildren();
    return;
  }
  const header = el("div", "setup-card-header");
  const close = el("button", "icon-button setup-close");
  close.type = "button";
  close.setAttribute("aria-label", "Close setup steps");
  close.innerHTML = CLOSE;
  close.addEventListener("click", () => {
    setupDismissed = true;
    saveSetupDismissed(true);
    render();
    showToast(
      "Setup steps closed. Apartment and Canvas are under Account and settings.",
    );
  });
  header.append(
    el("h2", "setup-card-title", "Finish setting up"),
    el("span", "setup-progress", setupProgress(steps)),
    close,
  );
  setupCard.replaceChildren(
    header,
    renderSetupChecklist(steps, startSetupStep),
  );
}

function renderEmptyState() {
  const card = el("section", "empty-state");
  card.append(
    el("div", "empty-icon"),
    el("h2", undefined, "Welcome to On Time"),
    el(
      "p",
      undefined,
      "Your classes, your homework, and when to leave for each one. Three steps get you set up.",
    ),
    renderSetupChecklist(setupSteps(deviceData()), startSetupStep),
  );
  const addOwn = el("p", "empty-footnote");
  const addButton = el("button", "link-button", "add an event yourself");
  addButton.type = "button";
  addButton.addEventListener("click", () => eventDialog.openForNew(todayKey()));
  addOwn.append(
    "Or skip the import and ",
    addButton,
    ", like a shift or a club meeting.",
  );
  card.append(addOwn);

  if (accountsAvailable && !account) {
    // On a new phone, signing in is how the calendar gets there.
    const signIn = el("p", "empty-footnote");
    const signInButton = el("button", "link-button", "Sign in");
    signInButton.type = "button";
    signInButton.addEventListener("click", () => accountDialog.open());
    signIn.append("Already use On Time? ", signInButton);
    card.append(signIn);
  }
  card.append(
    el(
      "p",
      "empty-footnote",
      account
        ? `Signed in as ${account.email}. Your calendar syncs across your devices.`
        : "Your schedule is saved on this device only.",
    ),
  );
  weekViewContainer.replaceChildren(card);
}

let toastTimer: number | undefined;

/** A button in the confirmation message, like Undo. */
interface ToastAction {
  label: string;
  run: () => void;
}

function showToast(
  message: string,
  kind: "info" | "error" = "info",
  action?: ToastAction,
) {
  toast.replaceChildren(message);
  if (action) {
    const button = el("button", "toast-action", action.label);
    button.type = "button";
    button.addEventListener("click", () => {
      toast.classList.remove("is-visible");
      action.run();
    });
    toast.append(button);
  }
  toast.classList.toggle("has-action", action !== undefined);
  toast.classList.toggle("is-error", kind === "error");
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  // A longer message stays up longer, so there is time to read it.
  const readingTime = message.length * 60;
  toastTimer = window.setTimeout(
    () => toast.classList.remove("is-visible"),
    // Undo needs time to be noticed and reached.
    Math.max(kind === "error" || action ? 7000 : 4000, readingTime),
  );
}

/** Saves the new list, redraws, and tells Mark what happened. */
function updateEvents(
  nextEvents: ScheduleEvent[],
  successMessage: string,
  action?: ToastAction,
) {
  // Something just added is on this phone's clock; edits keep their own.
  events = withTimeZones(events, nextEvents, deviceTimeZone());
  render();
  if (saveAll()) {
    showToast(successMessage, "info", action);
  } else {
    showToast(
      "Couldn't save on this device, so this change will be lost when you close the page.",
      "error",
    );
  }
}

async function importSchedule(file: File) {
  let text: string;
  try {
    text = await file.text();
  } catch {
    showToast("Couldn't read that file. Try choosing it again.", "error");
    return;
  }

  const classes = parseClassSchedule(text);
  if (classes.length === 0) {
    showToast(
      "No classes found in that file. Choose the .ics you exported from UIUC Registration.",
      "error",
    );
    return;
  }

  const result = importClasses(events, classes, todayKey());
  weekStart = result.weekStart;
  updateEvents(result.events, result.message);
}

const eventDialog = createEventDialog({
  clock: phoneClock,
  onAdd(added, message) {
    updateEvents([...events, added], message);
  },
  onAddMany(added, message, undoneMessage) {
    const addedIds = new Set(added.map((event) => event.id));
    updateEvents([...events, ...added], message, {
      label: "Undo",
      run: () =>
        updateEvents(
          events.filter((event) => !addedIds.has(event.id)),
          undoneMessage,
        ),
    });
    // Like Ask AI's Do it: show where they went.
    if (added.length > 0) {
      goToDate(added[0].date);
    }
  },
  events: () => events,
  onReplace(replacement, message, undoneMessage) {
    const before = events.find((event) => event.id === replacement.id);
    updateEvents(
      events.map((event) =>
        event.id === replacement.id ? replacement : event,
      ),
      message,
      before && undoneMessage ? undoTo(before, undoneMessage) : undefined,
    );
  },
  onDelete(deleted, message, undoneMessage) {
    updateEvents(
      events.filter((event) => event.id !== deleted.id),
      message,
      undoTo(deleted, undoneMessage),
    );
  },
  tripStartFor: (occurrence) => tripStart(events, occurrence, home, places),
  places: () => places,
  forecast: () =>
    home.location ? currentForecast(home.location) : Promise.resolve(null),
  // After saving the address, reopen the event so its directions update.
  onSetHome: (occurrence) =>
    homeDialog.open(() => eventDialog.openForOccurrence(occurrence)),
  reminderHint: eventReminderHint,
});

const assistantPanel = createAssistantPanel({
  getEvents: () => events,
  today: todayKey,
  onApply(apply, message, date) {
    updateEvents(apply(events), message);
    if (date) {
      goToDate(date);
    }
  },
  isSignedIn: () => account !== null,
  getAccessToken: async () => (await accounts)?.accessToken() ?? null,
  onSignIn: () => accountDialog.open(),
});

const canvasDialog = createCanvasDialog({
  getFeedUrl: () => canvas.feedUrl,
  onSave: connectCanvas,
});

/** Connects Canvas and imports its homework, or with "" disconnects it. */
async function connectCanvas(link: string): Promise<string | null> {
  if (!link) {
    canvas = { feedUrl: "" };
    updateEvents(
      events.filter((event) => event.source !== "canvas"),
      "Canvas disconnected",
    );
    return null;
  }
  const feedUrl = normalizeCanvasFeedUrl(link);
  if (!feedUrl) {
    return "That isn't a Canvas calendar link.";
  }
  const result = await fetchCanvasHomework(feedUrl);
  if (!result.ok) {
    return result.message;
  }
  canvas = { feedUrl, lastSynced: new Date().toISOString() };
  const count = result.homework.length;
  updateEvents(
    replaceCanvasHomework(events, result.homework),
    count === 0
      ? "Canvas connected. It has no assignments with due dates yet."
      : `Imported ${count} assignment${count === 1 ? "" : "s"} from Canvas`,
  );
  return null;
}

/** Quietly fetches homework again if it has been a while. Failures wait for the next try. */
async function refreshCanvasIfStale() {
  const minutesSince = canvas.lastSynced
    ? (Date.now() - Date.parse(canvas.lastSynced)) / 60_000
    : Infinity;
  if (!canvas.feedUrl || minutesSince < CANVAS_REFRESH_MINUTES) {
    return;
  }
  const result = await fetchCanvasHomework(canvas.feedUrl);
  if (result.ok) {
    canvas = { ...canvas, lastSynced: new Date().toISOString() };
    events = replaceCanvasHomework(events, result.homework);
    saveAll();
    render();
  }
}

const homeDialog = createHomeDialog({
  getAddress: () => home.address,
  onSave: updateHome,
});

/** Saves the apartment and looks it up on the map so walking times can be estimated. */
async function updateHome(address: string): Promise<void> {
  if (!address) {
    home = { address: "" };
    persistHome("Apartment address removed");
    return;
  }
  let location: LatLng | null = null;
  let searchFailed = false;
  try {
    location = await findOnMap(address);
  } catch {
    searchFailed = true;
  }
  // Saved where the apartment is entered, since that's nearly always at home.
  const timeZone = deviceTimeZone();
  home = location ? { address, location, timeZone } : { address, timeZone };
  if (location) {
    persistHome("Apartment saved. Walking times are on.");
  } else if (searchFailed) {
    persistHome(
      "Apartment saved, but the map search didn't answer, so there are no walking times yet. Save it again later.",
      "error",
    );
  } else {
    persistHome(
      "Apartment saved, but it wasn't found on the map. Check the house number and street, like 512 E Green St, Champaign.",
      "error",
    );
  }
}

function persistHome(message: string, kind: "info" | "error" = "info") {
  void refreshWeather();
  if (saveAll()) {
    showToast(message, kind);
  } else {
    showToast(
      "Couldn't save on this device, so the address will be lost when you close the page.",
      "error",
    );
  }
}

/** OpenStreetMap asks for at most one search a second. */
const MAP_SEARCH_GAP_MS = 1100;
let lookingUpPlaces = false;

/**
 * Looks up, one a second, the class buildings the app doesn't know, near the
 * apartment, so they get walking times at any school. Each answer is saved
 * with the calendar, so it's looked up once and reminders work on every
 * device. Offline, it stops and the next save tries again.
 */
async function lookUpPlaces() {
  if (lookingUpPlaces) {
    return;
  }
  lookingUpPlaces = true;
  try {
    for (;;) {
      const near = home.location;
      if (!near) {
        return;
      }
      // The same rounded area the forecast uses: about 10 km.
      const area = forecastArea(near);
      const book = places.near === area ? places : { near: area, found: {} };
      const [name] = buildingsToLookUp(events, book);
      if (!name) {
        return;
      }
      let found;
      try {
        found = await findBuildingOnMap(name, near);
      } catch {
        return;
      }
      // Skipped if the apartment moved to another area meanwhile.
      if (home.location && forecastArea(home.location) === area) {
        const latest = places.near === area ? places : book;
        places = {
          near: area,
          found: { ...latest.found, [placeKey(name)]: found },
        };
        saveAll();
        render();
      }
      await new Promise((resolve) => setTimeout(resolve, MAP_SEARCH_GAP_MS));
    }
  } finally {
    lookingUpPlaces = false;
  }
}

/**
 * A calendar saved before time zones were kept gets them, once: the apartment
 * takes this device's, and every event the apartment's, since that's where
 * they were made. Each reminder can then come at its own event's time.
 */
function fillInTimeZones() {
  const before = { home, events };
  if (home.address && !home.timeZone) {
    home = { ...home, timeZone: deviceTimeZone() };
  }
  events = withTimeZones([], events, home.timeZone ?? deviceTimeZone());
  if (home !== before.home || events !== before.events) {
    saveAll();
  }
}

/** An address saved before walking times existed gets looked up once, quietly. */
async function findSavedHomeOnMap() {
  if (!home.address || home.location) {
    return;
  }
  try {
    const location = await findOnMap(home.address);
    if (location) {
      home = { ...home, location };
      saveAll();
      void refreshWeather();
    }
  } catch {
    // Offline or the search is down; the next save or reload tries again.
  }
}

const privacyDialog = createPrivacyDialog();

const accountDialog = createAccountDialog({
  signIn: async (email, password) => (await accounts!).signIn(email, password),
  createAccount: async (email, password, name) =>
    (await accounts!).createAccount(email, password, name),
  sendPasswordReset: async (email) =>
    (await accounts!).sendPasswordReset(email),
  showPrivacy: () => privacyDialog.open(),
});

/** Opens when Mark arrives from a password-reset email link. */
const newPasswordDialog = createSettingDialog({
  title: "Set a new password",
  noteMarkup: "You're signed in from your reset link. Choose a new password.",
  label: "New password",
  placeholder: "At least 8 characters",
  inputType: "password",
  autocomplete: "new-password",
  maxLength: 200,
  busyLabel: "Saving…",
  getValue: () => "",
  validate: (password) =>
    password.length < MIN_NEW_PASSWORD_LENGTH
      ? `Use a password with at least ${MIN_NEW_PASSWORD_LENGTH} characters.`
      : null,
  onSave: async (password) => {
    const failure = await (await accounts!).setNewPassword(password);
    if (!failure) {
      showToast("Password changed");
    }
    return failure;
  },
});

const nameDialog = createSettingDialog({
  title: "Your name",
  noteMarkup:
    "The top of the app calls this your calendar, like “Mark's Calendar”. It's saved to your account.",
  label: "Name",
  placeholder: "Mark",
  inputType: "text",
  autocomplete: "given-name",
  maxLength: MAX_NAME_LENGTH,
  busyLabel: "Saving…",
  getValue: () => account?.name ?? "",
  validate: () => null,
  onSave: async (name) => {
    const failure = await (await accounts!).setAccountName(name);
    if (!failure) {
      showToast(
        name
          ? `Now showing “${calendarTitle(name)}”`
          : "Name removed. Showing “Calendar”.",
      );
    }
    return failure;
  },
});

/** What stands in the way of reminders on this device, or null when nothing does. */
function reminderObstacle(): ReminderObstacle | null {
  const support = reminderSupport();
  if (support !== "ok") {
    return { kind: support };
  }
  return account ? null : { kind: "sign-in-first" };
}

function reminderStatus(): ReminderStatus {
  return (
    reminderObstacle() ??
    (reminderTime ? { kind: "on", time: reminderTime } : { kind: "off" })
  );
}

function leaveReminderStatus(): LeaveReminderStatus {
  return (
    reminderObstacle() ??
    (home.location
      ? { kind: leaveReminders ? "on" : "off" }
      : { kind: "set-apartment-first" })
  );
}

/**
 * Why an event's reminder won't show on this device, for the event form. The
 * server sends it to every device with Daily reminder or Leave reminders on.
 */
function eventReminderHint(): string | null {
  switch (reminderObstacle()?.kind) {
    case "sign-in-first":
      return "Sign in to get reminders. They come as notifications from your synced calendar, even with On Time closed.";
    case "needs-home-screen":
      return "On iPhone and iPad, reminders only show in On Time added to the Home Screen from Safari.";
    case "blocked":
      return "Notifications are blocked for On Time on this device. Allow them in the device's or browser's settings.";
    case "unsupported":
      return "This browser can't show notifications. The reminder still comes on your devices that can.";
  }
  return reminderTime || leaveReminders
    ? null
    : "Notifications are off on this device. To get reminders here, turn on Leave reminders or Daily reminder in Account and settings.";
}

/**
 * Asks for the OK to show notifications. An iPhone only asks right after a
 * tap, so nothing may be awaited before this. Resolves to a message to show
 * when Mark said no, or null when notifications are allowed.
 */
async function notificationRefusal(): Promise<string | null> {
  return (await Notification.requestPermission()) === "granted"
    ? null
    : "On Time needs your OK to show notifications. If you weren't asked, allow them in this device's or browser's settings.";
}

/**
 * Saves which reminders this device gets, on the server and on the device.
 * Resolves to a message to show, or null when it worked.
 */
async function saveReminders(
  next: DeviceReminders,
  dailyTimeChanged = false,
): Promise<string | null> {
  if (!account) {
    return "Sign in first, so reminders can see your calendar.";
  }
  const failure = await (
    await accounts!
  ).saveDeviceReminders(account.uid, next, dailyTimeChanged);
  if (failure) {
    return failure;
  }
  reminderTime = next.dailyTime;
  saveReminderTime(reminderTime);
  leaveReminders = next.leave;
  saveLeaveReminders(leaveReminders);
  return null;
}

/**
 * Turns this device's daily reminder on or moves it, or with "" turns it off.
 * Resolves to a message to show in the form, or null when it worked.
 */
async function setReminder(time: string): Promise<string | null> {
  const failure =
    (time ? await notificationRefusal() : null) ??
    (await saveReminders(
      { dailyTime: time || null, leave: leaveReminders },
      true,
    ));
  if (failure) {
    return failure;
  }
  showToast(
    time
      ? `Daily reminder set for ${formatClockTime(time)} on this device`
      : "Daily reminder is off on this device",
  );
  return null;
}

/** Recolors the app at once and remembers the choice on this device. */
function setTheme(picked: ThemeId) {
  theme = picked;
  applyTheme(picked);
  if (!saveTheme(picked)) {
    showToast(
      "This browser didn't save the theme, so it will go back to Original next time.",
      "error",
    );
  }
}

/** Turns this device's leave reminders on or off, and says how it went. */
async function setLeaveReminders(on: boolean) {
  const failure =
    (on ? await notificationRefusal() : null) ??
    (await saveReminders({ dailyTime: reminderTime, leave: on }));
  if (failure) {
    showToast(failure, "error");
    return;
  }
  showToast(
    on
      ? `Leave reminders are on for this device. You'll hear ${LEAVE_HEADS_UP_MINUTES} minutes before it's time to leave.`
      : "Leave reminders are off on this device",
  );
}

const reminderDialog = createSettingDialog({
  title: "Daily reminder",
  noteMarkup:
    "One notification a day with the homework and tasks you haven't checked off: past due, due today, and due tomorrow. When none of those are left, it stays quiet. Each device has its own reminder.",
  label: "Remind me at",
  placeholder: "",
  inputType: "time",
  autocomplete: "off",
  maxLength: 5,
  busyLabel: "Setting up…",
  saveLabel: () => (reminderTime ? "Save" : "Turn on"),
  removeLabel: "Turn off",
  getValue: () => reminderTime ?? "",
  defaultValue: DEFAULT_REMINDER_TIME,
  validate: (time) => (isValidClockTime(time) ? null : "Pick a time."),
  onSave: setReminder,
});

const SYNC_MESSAGES: Record<SyncChange, string | null> = {
  uploaded: "Signed in. Your calendar is now saved to your account.",
  loaded: "Signed in. Loaded your calendar from your account.",
  updated: null,
};

/** Starts syncing when someone signs in, and stops when they sign out. */
function onAccountChange(
  next: Account | null,
  startCloudSync: typeof import("./accounts").startCloudSync,
) {
  const sameAccount = next !== null && next.uid === account?.uid;
  account = next;
  accountName = next?.name ?? "";
  saveAccountName(accountName);
  if (sameAccount) {
    // Only the name changed, so syncing carries on as it was.
    render();
    return;
  }
  cloud?.stop();
  cloud = null;
  if (next) {
    try {
      window.localStorage.setItem(BACKUP_KEY, JSON.stringify(deviceData()));
    } catch {
      // A backup is a nice-to-have; syncing works without it.
    }
    cloud = startCloudSync(next.uid, {
      getDeviceData: deviceData,
      onRemoteChange(data, change) {
        applyData(data);
        // Nothing to save yet on a fresh device, so just say signed in.
        const message =
          change === "uploaded" && isEmpty(data)
            ? "Signed in."
            : SYNC_MESSAGES[change];
        if (message) {
          showToast(message);
        }
      },
      onError: (message) => showToast(message, "error"),
    });
    refreshThisDevice();
  }
  render();
}

/** The time zone this device was in when it last told the server. */
let reportedTimeZone = deviceTimeZone();

/**
 * Tells the server this device's notification address and time zone again,
 * so the daily reminder follows the phone's clock on a trip.
 */
function refreshThisDevice() {
  const reminders = { dailyTime: reminderTime, leave: leaveReminders };
  if (!account || (!reminders.dailyTime && !reminders.leave)) {
    return;
  }
  const { uid } = account;
  reportedTimeZone = deviceTimeZone();
  void accounts?.then(({ refreshDeviceReminders }) =>
    refreshDeviceReminders(uid, reminders),
  );
}

async function signOut() {
  const ok = window.confirm(
    "Sign out? Your calendar will be removed from this device, but it stays in your account.",
  );
  if (!ok || !accounts) {
    return;
  }
  const { removeDeviceReminders, signOutOfAccount } = await accounts;
  await cloud?.flush();
  await turnOffDeviceReminders(removeDeviceReminders);
  await signOutOfAccount();
  clearCalendarOnDevice();
  showToast("Signed out. Your calendar is safe in your account.");
}

/** Someone signed out, or whose account is gone, shouldn't get its reminders here. */
async function turnOffDeviceReminders(
  removeDeviceReminders: () => Promise<string | null>,
) {
  if (!reminderTime && !leaveReminders) {
    return;
  }
  await removeDeviceReminders();
  reminderTime = null;
  saveReminderTime(null);
  leaveReminders = false;
  saveLeaveReminders(false);
}

/** Empties the calendar on this device once the account has left it. */
function clearCalendarOnDevice() {
  applyData({
    events: [],
    home: { address: "" },
    canvas: { feedUrl: "" },
    places: NO_PLACES,
  });
}

/**
 * Deletes the signed-in account and everything saved in it, once the password
 * is right. Then this device starts empty, like after signing out (Mark's
 * choice), and the copy saved when it first signed in goes too. Resolves to a
 * message for the form, or null when the account is deleted.
 */
async function deleteAccount(password: string): Promise<string | null> {
  if (!accounts || !account) {
    return "You're signed out already.";
  }
  const { email } = account;
  const {
    confirmPassword,
    deleteSignedInAccount,
    forgetDeletedAccount,
    removeDeviceReminders,
  } = await accounts;
  const wrongPassword = await confirmPassword(email, password);
  if (wrongPassword) {
    return wrongPassword;
  }
  // A change still waiting to be saved would otherwise land after the delete.
  await cloud?.flush();
  const failure = await deleteSignedInAccount();
  if (failure) {
    return failure;
  }
  await turnOffDeviceReminders(removeDeviceReminders);
  await forgetDeletedAccount();
  clearCalendarOnDevice();
  try {
    window.localStorage.removeItem(BACKUP_KEY);
  } catch {
    // Storage is blocked, so there was no copy saved either.
  }
  showToast("Your account is deleted, with everything saved in it.");
  return null;
}

const deleteAccountDialog = createSettingDialog({
  title: "Delete your account?",
  noteMarkup:
    "<p>This deletes your account and everything saved in it, on every device: your calendar, apartment, Canvas link, and reminders. <strong>It can't be undone.</strong></p><p>This device will start empty.</p>",
  label: "Password",
  placeholder: "Your On Time password",
  inputType: "password",
  autocomplete: "current-password",
  maxLength: 200,
  busyLabel: "Deleting…",
  saveLabel: () => "Delete account",
  saveStyle: "destructive",
  getValue: () => "",
  validate: (password) =>
    password ? null : "Enter your password to delete your account.",
  onSave: deleteAccount,
});

const settingsPanel = createSettingsPanel({
  accountsAvailable,
  getAccount: () => account,
  getHome: () => home,
  getCanvas: () => canvas,
  getReminderStatus: reminderStatus,
  getLeaveReminderStatus: leaveReminderStatus,
  onSignIn: () => accountDialog.open(),
  onSignOut: () => void signOut(),
  onEditName: () => nameDialog.open(),
  onEditHome: () => homeDialog.open(),
  onEditCanvas: () => canvasDialog.open(),
  onEditReminder: () => reminderDialog.open(),
  onSetLeaveReminders: (on) => void setLeaveReminders(on),
  onShowPrivacy: () => privacyDialog.open(),
  onDeleteAccount: () => deleteAccountDialog.open(),
});

/**
 * Where "now" is, best first: the now line on the grid, or on phones the event
 * happening now, the now line between events, or else today.
 */
const NOW_MARKERS = [
  ".now-line",
  ".agenda-item.is-now",
  ".agenda-now",
  ".agenda-day.is-today",
];

/** Scrolls "now" to the middle of the screen, in whichever layout is showing. */
function scrollToNow() {
  NOW_MARKERS.map((selector) =>
    weekViewContainer.querySelector<HTMLElement>(selector),
  )
    // The other layout is hidden, and hidden elements have no offsetParent.
    .find((marker) => marker !== null && marker.offsetParent !== null)
    ?.scrollIntoView({ block: "center" });
}

/** Shows the week that contains the day and, on phones, scrolls the day list to it. */
function goToDate(day: DateKey) {
  phoneView = "week";
  pickedDate = day;
  weekStart = startOfWeek(day);
  render();
  if (day === weekStart) {
    window.scrollTo({ top: 0 });
    return;
  }
  // The day list is hidden on wide screens, where the whole week is in view anyway.
  weekViewContainer
    .querySelector(`.agenda-day[data-date="${day}"]`)
    ?.scrollIntoView({ block: "start" });
}

const actions: Record<string, () => void> = {
  "previous-week": () => {
    weekStart = addDays(weekStart, -7);
    render();
  },
  "next-week": () => {
    weekStart = addDays(weekStart, 7);
    render();
  },
  "this-week": () => {
    weekStart = startOfWeek(todayKey());
    render();
    scrollToNow();
  },
  "show-today": () => showPhoneView("today"),
  "show-week": () => showPhoneView("week"),
  settings: () => settingsPanel.open(),
  assistant: () => assistantPanel.open(),
  import: () => importInput.click(),
  // A new event starts on the day picked or today, when in view, else the Monday shown.
  add: () => eventDialog.openForNew(calendarView().focusDate),
  "pick-date": () => datePopover.open(weekPicker, calendarView()),
  menu: () => {
    if (sidebarBesideWeek.matches) {
      sidebarCollapsed = !sidebarCollapsed;
      saveSidebarCollapsed(sidebarCollapsed);
      updateMenuButton();
    } else {
      sidebar.openDrawer();
    }
  },
  homework: () => {
    if (homeworkBesideWeek.matches) {
      homeworkCollapsed = !homeworkCollapsed;
      saveHomeworkCollapsed(homeworkCollapsed);
      updateHomeworkButton();
    } else {
      homeworkPanel.openDrawer();
    }
  },
};

document.querySelector(".app-header")!.addEventListener("click", (click) => {
  const button = (click.target as Element).closest<HTMLElement>(
    "[data-action]",
  );
  const action = button?.dataset.action;
  if (action && actions[action]) {
    actions[action]();
  }
});

importInput.addEventListener("change", () => {
  const file = importInput.files?.[0];
  // Clearing the input lets the same file be chosen again for a re-import.
  importInput.value = "";
  if (file) {
    void importSchedule(file);
  }
});

sidebarBesideWeek.addEventListener("change", updateMenuButton);
homeworkBesideWeek.addEventListener("change", updateHomeworkButton);
phoneLayout.addEventListener("change", () => render());

// Keep the "now" line and the Today highlight current while the app stays open,
// but not in the middle of a swipe or a drag, which the redraw would interrupt.
window.setInterval(() => {
  if (!isSwiping() && !isChangingEvent()) {
    render();
  }
  void refreshWeather();
}, 60_000);
/**
 * Coming back to the app after this long opens a phone on Today again, the way
 * a fresh start does; a quick look at another app keeps the week list in place.
 */
const BACK_TO_TODAY_MINUTES = 30;
/** When the app last went into the background. */
let hiddenAt: number | null = null;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") {
    hiddenAt = Date.now();
    return;
  }
  const awayMinutes = hiddenAt === null ? 0 : (Date.now() - hiddenAt) / 60_000;
  hiddenAt = null;
  if (
    phoneLayout.matches &&
    phoneView === "week" &&
    awayMinutes >= BACK_TO_TODAY_MINUTES
  ) {
    showPhoneView("today");
  } else {
    render();
  }
  void openLeftByTap();
  void refreshCanvasIfStale();
  void refreshWeather();
  void cloud?.refresh();
  // Back from a flight, the app usually resumes rather than starting fresh.
  if (deviceTimeZone() !== reportedTimeZone) {
    refreshThisDevice();
  }
});

/**
 * Gets the forecast near the apartment for the day headings (fetched at most
 * every half hour) and redraws the week when it changes. With no apartment on
 * the map there's no weather (Mark's choice), since it could be any town.
 */
async function refreshWeather() {
  const latest = home.location ? await currentForecast(home.location) : null;
  if (latest !== forecast) {
    forecast = latest;
    if (!isSwiping()) {
      render();
    }
  }
}

function openLink(link: string) {
  openFromLink(new URL(link, window.location.origin).searchParams);
}

/** Opens what a notification tapped in the last two minutes is about, if any. */
async function openLeftByTap() {
  const link = await takeTappedLink();
  if (link) {
    openLink(link);
  }
}

/**
 * Shows what a tapped notification is about: the homework list for the daily
 * reminder, or the event's details (with Getting there) for a leave reminder.
 * Resolves to false when the link names nothing to show.
 */
function openFromLink(search: URLSearchParams): boolean {
  const target = search.get("open");
  if (target === "homework") {
    openHomeworkList();
    return true;
  }
  const date = search.get("date") ?? "";
  if (target !== "event" || !isValidDateKey(date)) {
    return false;
  }
  const occurrence = occurrencesOn(events, date).find(
    (candidate) => candidate.event.id === search.get("id"),
  );
  if (!occurrence) {
    showToast("That event isn't on your calendar anymore", "error");
    return true;
  }
  if (phoneLayout.matches && date === todayKey()) {
    // On a phone, today's event is on the Today screen, behind its details.
    showPhoneView("today");
  } else {
    goToDate(date);
  }
  eventDialog.openForOccurrence(occurrence);
  return true;
}

render();
scrollToNow();
// A tapped reminder opens the app with a link, messages a copy already open,
// or leaves its link for the app to find as it comes forward (iPhones).
if (openFromLink(new URLSearchParams(window.location.search))) {
  window.history.replaceState(null, "", window.location.pathname);
  // Already open, so the link left for later is thrown away.
  void takeTappedLink();
} else {
  void openLeftByTap();
}
navigator.serviceWorker?.addEventListener("message", (message) => {
  const link: unknown = message.data?.open;
  if (typeof link === "string") {
    void takeTappedLink();
    openLink(link);
  }
});
fillInTimeZones();
void findSavedHomeOnMap();
void lookUpPlaces();
void refreshCanvasIfStale();
void refreshWeather();
void accounts?.then(
  ({ watchAccount, watchPasswordRecovery, startCloudSync }) => {
    watchAccount((next) => onAccountChange(next, startCloudSync));
    watchPasswordRecovery(() => newPasswordDialog.open());
  },
);
