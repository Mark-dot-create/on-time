import type { BusQuery } from "./busTypes";
import {
  daysBetween,
  formatClockTime,
  formatDuration,
  formatMonthDay,
  formatWeekdayLong,
  formatWeekdayShort,
  toMinutes,
} from "./dates";
import { busQueryFor, placeOf, tripStart, walkPlan } from "./directions";
import { el } from "./dom";
import { upcomingHomework } from "./homework";
import { renderHomeworkItem } from "./homeworkPanel";
import { BUS, WALK } from "./icons";
import {
  ownOccurrence,
  ownTimeText,
  type Occurrence,
  type PhoneClock,
} from "./schedule";
import { plannedStudyMinutes, upcomingExams } from "./studyPlan";
import {
  leaveAdvice,
  nextLabel,
  noWalkNote,
  planToday,
  type BusState,
  type LeaveAdvice,
} from "./today";
import type {
  Category,
  DateKey,
  Home,
  PlaceBook,
  ScheduleEvent,
} from "./types";
import type { DayWeather, Forecast } from "./weather";
import { renderDayWeather, renderName, renderWeatherCredit } from "./weekView";

export interface TodayViewOptions {
  events: ScheduleEvent[];
  today: DateKey;
  nowMinutes: number;
  /** Kinds of events switched off under Show. */
  hiddenCategories: ReadonlySet<Category>;
  /** Courses switched off under Courses. */
  hiddenCourses: ReadonlySet<string>;
  home: Home;
  places: PlaceBook;
  /** The forecast near the apartment, or null without one. */
  forecast: Forecast | null;
  /** Homework from the last week that isn't checked off. */
  pastDue: ScheduleEvent[];
  /** The bus for a trip, asked about at most every 15 minutes. */
  busFor: (query: BusQuery) => BusState;
  /** Where the phone is: Today is on its clock. */
  clock: PhoneClock;
  onOpenEvent: (occurrence: Occurrence) => void;
  onSetHomeworkDone: (homework: ScheduleEvent, done: boolean) => void;
  onOpenHomework: (homework: ScheduleEvent) => void;
  onOpenHomeworkList: () => void;
  onSetHome: () => void;
}

/**
 * The phone's Today screen (Mark picked "Next up" of two mockups): where to be
 * next in big type, with when and how to leave, then the rest of today and
 * what's due today.
 */
export function renderTodayView(
  container: HTMLElement,
  options: TodayViewOptions,
): void {
  const { today } = options;
  const plan = planToday(
    options.events,
    today,
    options.nowMinutes,
    options.hiddenCategories,
    options.hiddenCourses,
    options.clock,
  );
  const dayWeather = options.forecast?.days.get(today);
  let showsWeather = dayWeather !== undefined;

  const children: HTMLElement[] = [renderHeading(today, dayWeather)];
  if (plan.now) {
    children.push(renderNowLine(plan.now, options));
  }
  if (plan.next) {
    const next = renderNext(plan.next, options);
    showsWeather ||= next.showsWeather;
    children.push(label(nextLabel(plan.next.date, today)), ...next.elements);
  } else {
    children.push(
      label("Next"),
      el(
        "p",
        "today-empty",
        "Nothing on your calendar for the next two weeks.",
      ),
    );
  }
  if (plan.later.length > 0) {
    children.push(label("Later today"), renderLater(plan.later, options));
  }
  children.push(label("Due today"), renderDueToday(options));
  const exams = upcomingExams(
    options.events,
    today,
    options.nowMinutes,
    options.hiddenCategories,
    options.hiddenCourses,
    options.clock,
  );
  if (exams.length > 0) {
    children.push(
      label("Exams coming up"),
      renderExamsComingUp(exams, options),
    );
  }
  if (showsWeather) {
    children.push(renderWeatherCredit());
  }
  container.replaceChildren(...children);
}

/** "Thursday Nov 19", with the day's weather on the right. */
function renderHeading(
  today: DateKey,
  weather: DayWeather | undefined,
): HTMLElement {
  const heading = el("div", "today-heading");
  const title = el("h2", "today-title");
  title.append(
    el("span", "today-weekday", formatWeekdayLong(today)),
    el("span", "today-date", formatMonthDay(today)),
  );
  heading.append(title);
  if (weather) {
    heading.append(renderDayWeather(weather));
  }
  return heading;
}

function label(text: string): HTMLElement {
  return el("h3", "today-label", text);
}

/** "Now · REL 110 · until 14:50", above the card for what's next. */
function renderNowLine(
  now: Occurrence,
  options: TodayViewOptions,
): HTMLElement {
  const line = el("button", `today-now cat-${now.category}`);
  line.type = "button";
  line.append(
    el("span", "now-pill", "Now"),
    el(
      "span",
      undefined,
      `${now.name} · until ${formatClockTime(now.endTime)}`,
    ),
  );
  line.addEventListener("click", () => options.onOpenEvent(now));
  return line;
}

/**
 * The big card: start time, name, place, and when and how to leave. Tapping it
 * opens the event's details, with Walk and Bus links to Google Maps.
 */
function renderNext(
  next: Occurrence,
  options: TodayViewOptions,
): { elements: HTMLElement[]; showsWeather: boolean } {
  const isToday = next.date === options.today;
  const card = el("button", `today-next cat-${next.category}`);
  card.type = "button";
  card.classList.toggle("is-today", isToday);
  card.addEventListener("click", () => options.onOpenEvent(next));

  const top = el("span", "today-next-top");
  top.append(el("span", "today-start", formatClockTime(next.startTime)));
  if (isToday) {
    const minutes = toMinutes(next.startTime) - options.nowMinutes;
    top.append(el("span", "today-countdown", `in ${formatDuration(minutes)}`));
  }
  const name = renderName(next, "today-name", next.name);
  name.prepend(el("span", "today-dot"));
  const where = [next.location, `until ${formatClockTime(next.endTime)}`]
    .filter(Boolean)
    .join(" · ");
  card.append(top, name, el("span", "today-place", where));

  const ownTime = ownTimeText(next);
  if (ownTime) {
    // Far from home, so no "Leave by": just when it is there.
    card.append(el("span", "today-note", ownTime));
    return { elements: [card], showsWeather: false };
  }
  const place = placeOf(next, options.places);
  const start = tripStart(options.events, next, options.home, options.places);
  const walk = place && walkPlan(next, place, start, options.forecast);
  if (!walk) {
    const note = noWalkNote(start, place);
    if (!note) {
      return { elements: [card], showsWeather: false };
    }
    if (start.kind !== "current-location") {
      card.append(el("span", "today-note", note));
      return { elements: [card], showsWeather: false };
    }
    // A button can't sit inside the card's button, so this one goes below it.
    const hint = el("p", "today-hint", `${note} `);
    const setHome = el("button", "link-button", "Set apartment");
    setHome.type = "button";
    setHome.addEventListener("click", options.onSetHome);
    hint.append(setHome);
    return { elements: [card, hint], showsWeather: false };
  }

  // Buses are only looked up when the weather calls for one, as for reminders.
  const query = walk.weather?.wet ? busQueryFor(next, place, start) : null;
  const advice = leaveAdvice(
    next,
    start,
    walk,
    query ? options.busFor(query) : null,
    options.today,
    options.nowMinutes,
  );
  card.append(renderTravel(advice));
  if (advice.weather) {
    const line = el("span", "today-advice", advice.weather);
    line.classList.toggle("is-wet", advice.wet);
    card.append(line);
  }
  if (advice.bus?.source === "google") {
    // Google asks that its content be credited, as "Google Maps", right with it.
    card.append(el("span", "google-maps-credit", "Google Maps"));
  }
  return { elements: [card], showsWeather: walk.weather !== null };
}

/** "🚶 Leave by 10:43  12 min walk", or the bus with its route color. */
function renderTravel(advice: LeaveAdvice): HTMLElement {
  const travel = el("span", "today-travel");
  const leave = el("span", "today-leave");
  leave.classList.toggle("is-urgent", advice.urgent);
  leave.innerHTML = advice.bus ? BUS : WALK;
  leave.append(advice.headline);
  const how = el("span", "today-how");
  if (advice.bus) {
    const badge = el("span", "route-badge", advice.bus.route);
    badge.style.setProperty("--route-color", `#${advice.bus.routeColor}`);
    how.append(badge, ` at ${formatClockTime(advice.bus.boardTime)}`);
  } else {
    how.append(advice.how);
  }
  if (advice.from) {
    how.append(` from ${advice.from}`);
  }
  travel.append(leave, how);
  return travel;
}

/** The rest of today, one row each: start time, name and place, and when to leave. */
function renderLater(
  later: Occurrence[],
  options: TodayViewOptions,
): HTMLElement {
  const list = el("ul", "today-later");
  for (const occurrence of later) {
    const row = el("button", `today-row cat-${occurrence.category}`);
    row.type = "button";
    row.addEventListener("click", () => options.onOpenEvent(occurrence));
    const text = el("span", "today-row-text");
    text.append(
      renderName(
        occurrence,
        "today-row-name",
        [occurrence.name, occurrence.location].filter(Boolean).join(" · "),
      ),
    );
    const leave = laterLeaveText(occurrence, options);
    if (leave) {
      text.append(el("span", "today-row-leave", leave));
    }
    row.append(
      el("span", "today-row-time", formatClockTime(occurrence.startTime)),
      text,
    );
    const item = el("li");
    item.append(row);
    list.append(item);
  }
  return list;
}

/**
 * "Leave by 13:42 · 14 min walk" for a later event, walking only: the bus waits
 * until it's next, so the screen asks about one trip at a time. Snow or rain
 * still adds to the walk, since the forecast is already here.
 */
function laterLeaveText(
  occurrence: Occurrence,
  options: TodayViewOptions,
): string | null {
  const ownTime = ownTimeText(occurrence);
  if (ownTime) {
    return ownTime;
  }
  const place = placeOf(occurrence, options.places);
  const start = tripStart(
    options.events,
    occurrence,
    options.home,
    options.places,
  );
  if (start.kind === "same-building") {
    return `Same building as ${start.from.name}`;
  }
  const walk = place && walkPlan(occurrence, place, start, options.forecast);
  if (!walk) {
    return null;
  }
  const advice = leaveAdvice(
    occurrence,
    start,
    walk,
    null,
    options.today,
    options.nowMinutes,
  );
  return `${advice.headline} · ${advice.how}`;
}

/**
 * Homework and tasks due today, with the same checkboxes as the homework list,
 * and a red line for past due homework that opens the list.
 */
function renderDueToday(options: TodayViewOptions): HTMLElement {
  const box = el("div", "today-due");
  const late = options.pastDue.filter((homework) => !homework.done).length;
  if (late > 0) {
    const pastDue = el("button", "today-past-due");
    pastDue.type = "button";
    pastDue.append(
      el("span", undefined, `${late} past due`),
      el("span", "today-past-due-link", "See all homework"),
    );
    pastDue.addEventListener("click", options.onOpenHomeworkList);
    box.append(pastDue);
  }
  const due =
    upcomingHomework(options.events, options.today).find(
      (day) => day.date === options.today,
    )?.items ?? [];
  if (due.length === 0) {
    box.append(el("p", "today-empty", "Nothing due today."));
    return box;
  }
  const list = el("ul", "homework-items");
  list.append(
    ...due.map((homework) =>
      renderHomeworkItem(
        homework,
        {
          onSetDone: options.onSetHomeworkDone,
          onOpen: options.onOpenHomework,
        },
        options.today,
        options.nowMinutes,
      ),
    ),
  );
  box.append(list);
  return box;
}

/**
 * Exams in the next four weeks: how long until each, when and where it is,
 * and the study planned for it. Tapping one opens it, where study is planned.
 */
function renderExamsComingUp(
  exams: Occurrence[],
  options: TodayViewOptions,
): HTMLElement {
  const list = el("ul", "today-later today-exams");
  for (const exam of exams) {
    const row = el("button", "today-row cat-exam");
    row.type = "button";
    row.addEventListener("click", () => options.onOpenEvent(exam));
    // Study sessions are counted back from the exam's own day.
    const studied = plannedStudyMinutes(options.events, ownOccurrence(exam));
    const when = [
      `${formatWeekdayShort(exam.date)}, ${formatMonthDay(exam.date)}`,
      formatClockTime(exam.startTime),
      exam.location,
      studied > 0 ? `${formatDuration(studied)} study planned` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const text = el("span", "today-row-text");
    text.append(
      el("span", "today-row-name", exam.name),
      el("span", "today-row-leave", when),
    );
    row.append(
      el("span", "today-exam-when", daysLeft(exam.date, options.today)),
      text,
    );
    const item = el("li");
    item.append(row);
    list.append(item);
  }
  return list;
}

/** "Today", "Tomorrow", or "9 days", short enough for the left column. */
function daysLeft(date: DateKey, today: DateKey): string {
  const days = daysBetween(today, date);
  if (days <= 0) {
    return "Today";
  }
  return days === 1 ? "Tomorrow" : `${days} days`;
}
