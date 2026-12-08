import {
  daysOfWeek,
  formatClockTime,
  formatDuration,
  formatMonthDay,
  formatWeekdayLong,
  formatWeekdayShort,
  fromDateKey,
  fromMinutes,
  toMinutes,
} from "./dates";
import { el, externalLink } from "./dom";
import { gridHours, nameLines, placeOverlapping } from "./layout";
import {
  fullName,
  nowProgress,
  nowSlot,
  occurrencesOn,
  ownTimeText,
  visibleOccurrencesOn,
  type NowProgress,
  type NowSlot,
  type Occurrence,
  type PhoneClock,
} from "./schedule";
import { SWIPE_LABELS, swipeKind, type SwipeKind } from "./swipe";
import { consumeSwipe, makeSwipeable, type SwipeAction } from "./swipeGesture";
import type { Category, DateKey, ScheduleEvent } from "./types";
import {
  dayWeatherText,
  formatDegrees,
  WEATHER_CREDIT_URL,
  type DayWeather,
} from "./weather";
import { weatherIcon } from "./weatherIcons";
import { renderWeatherSky } from "./weatherSky";

const HOUR_HEIGHT_PX = 78;
const MIN_EVENT_HEIGHT_PX = 26;

export interface WeekViewOptions {
  weekStart: DateKey;
  events: ScheduleEvent[];
  today: DateKey;
  nowMinutes: number;
  /** Kinds of events switched off under Show. */
  hiddenCategories: ReadonlySet<Category>;
  /** Courses switched off under Courses; only their classes hide. */
  hiddenCourses: ReadonlySet<string>;
  /** Each day's weather, for the days the forecast covers. */
  weather: ReadonlyMap<DateKey, DayWeather>;
  /** Where the phone is: the week is on its clock. */
  clock: PhoneClock;
  onEventClick: (occurrence: Occurrence) => void;
  /** A finger swiped the event to the left (phone or iPad) and tapped its button, or swiped all the way. */
  onEventSwipe: (occurrence: Occurrence, kind: SwipeKind) => void;
  onShowAll: () => void;
}

/** Amber for canceling, green for finishing, gray for putting back. */
const SWIPE_TONES: Record<SwipeKind, SwipeAction["tone"]> = {
  cancel: "warn",
  restore: "plain",
  done: "good",
  "not-done": "plain",
};

/** The event each block in the week grid shows, for blocks that can be dragged. */
const draggableBlocks = new WeakMap<Element, Occurrence>();

/**
 * The event a block in the week grid shows, when it can be dragged to a new
 * time or day (dragToChange). Homework only marks a due time, and a canceled
 * day stays where it was, so neither can.
 */
export function draggableOccurrence(block: Element): Occurrence | undefined {
  return draggableBlocks.get(block);
}

interface DayPlan {
  date: DateKey;
  occurrences: Occurrence[];
}

/** Draws the week twice: a grid for wide screens and a day-by-day list for phones. */
export function renderWeekView(
  container: HTMLElement,
  options: WeekViewOptions,
): void {
  const days: DayPlan[] = daysOfWeek(options.weekStart).map((date) => ({
    date,
    occurrences: visibleOccurrencesOn(
      options.events,
      date,
      options.hiddenCategories,
      options.hiddenCourses,
      options.clock,
    ),
  }));
  const weekIsEmpty = days.every((day) => day.occurrences.length === 0);

  const children: HTMLElement[] = [];
  if (weekIsEmpty) {
    children.push(renderEmptyWeekNote(days, options));
  }
  children.push(renderGrid(days, options), renderAgenda(days, options));
  if (days.some((day) => options.weather.has(day.date))) {
    children.push(renderWeatherCredit());
  }
  container.replaceChildren(...children);
}

/** Says whether the week is free or only looks free because of what's hidden under Show. */
function renderEmptyWeekNote(
  days: DayPlan[],
  options: WeekViewOptions,
): HTMLElement {
  const hasHiddenEvents = days.some(
    (day) => occurrencesOn(options.events, day.date, options.clock).length > 0,
  );
  if (!hasHiddenEvents) {
    return el("p", "week-note", "Nothing scheduled this week.");
  }
  const note = el("p", "week-note", "Everything this week is hidden. ");
  const showAll = el("button", "link-button", "Show all");
  showAll.type = "button";
  showAll.addEventListener("click", options.onShowAll);
  note.append(showAll);
  return note;
}

function renderGrid(days: DayPlan[], options: WeekViewOptions): HTMLElement {
  const todayInWeek = days.some((day) => day.date === options.today);
  const { firstHour, lastHour } = gridHours(
    days.flatMap((day) => day.occurrences),
    todayInWeek ? options.nowMinutes : null,
  );
  const minutesToPx = (minutes: number) =>
    ((minutes - firstHour * 60) / 60) * HOUR_HEIGHT_PX;

  const grid = el("section", "week-grid");
  grid.setAttribute("aria-label", "Week grid");
  grid.style.setProperty("--hour-height", `${HOUR_HEIGHT_PX}px`);

  const header = el("div", "grid-header");
  header.append(el("div", "gutter-spacer"));
  for (const day of days) {
    const heading = el("div", "day-heading");
    heading.classList.toggle("is-today", day.date === options.today);
    heading.append(
      el("span", "day-name", formatWeekdayShort(day.date)),
      el("span", "day-number", String(fromDateKey(day.date).getDate())),
    );
    const weather = options.weather.get(day.date);
    if (weather) {
      heading.append(renderDayWeather(weather));
    }
    header.append(heading);
  }

  const body = el("div", "grid-body");
  body.style.height = `${(lastHour - firstHour) * HOUR_HEIGHT_PX}px`;
  // Dragging out a new event (dragToAdd) or dragging one (dragToChange) reads
  // the hours from here, and each day from its column.
  body.dataset.firstHour = String(firstHour);
  body.dataset.lastHour = String(lastHour);

  const gutter = el("div", "time-gutter");
  for (let hour = firstHour + 1; hour < lastHour; hour++) {
    const label = el("span", "hour-label", `${hour}:00`);
    label.style.top = `${minutesToPx(hour * 60)}px`;
    gutter.append(label);
  }
  body.append(gutter);

  for (const day of days) {
    const column = el("div", "day-column");
    column.dataset.date = day.date;
    const isToday = day.date === options.today;
    column.classList.toggle("is-today", isToday);
    const weather = options.weather.get(day.date);
    if (weather) {
      // First, so the day's events are drawn on top of it.
      column.append(renderWeatherSky(weather.kind, day.date));
    }

    for (const { occurrence, lane, laneCount } of placeOverlapping(
      day.occurrences,
    )) {
      const start = toMinutes(occurrence.startTime);
      const height = Math.max(
        minutesToPx(toMinutes(occurrence.endTime)) - minutesToPx(start),
        MIN_EVENT_HEIGHT_PX,
      );
      const now = nowProgress(occurrence, options.today, options.nowMinutes);
      const block = renderEventButton(occurrence, options, "grid-event", now);
      block.classList.toggle("is-short", height < 48);
      block.style.top = `${minutesToPx(start)}px`;
      block.style.height = `${height}px`;
      block.style.left = `${(lane / laneCount) * 100}%`;
      block.style.width = `${100 / laneCount}%`;
      block.append(
        renderTimeRange(occurrence),
        renderName(occurrence, "event-name", occurrence.name),
      );
      const meta = metaText(occurrence);
      if (meta) {
        block.append(el("span", "event-meta", meta));
      }
      // A long name wraps onto the lines the block has room for (style.css).
      block.style.setProperty(
        "--name-lines",
        String(nameLines(height, meta !== "")),
      );
      if (!isHomework(occurrence) && !occurrence.skipped) {
        // Dragging the top or bottom edge changes when it starts or ends.
        block.classList.add("is-draggable");
        block.append(
          renderResizeHandle("is-top"),
          renderResizeHandle("is-bottom"),
        );
        draggableBlocks.set(block, occurrence);
      }
      column.append(block);
      if (now) {
        // On the block's top edge, so a short block keeps room for its name
        // and place. Side by side with another event, only "Now" fits.
        const pill = renderNowPill(now, laneCount > 1);
        pill.style.top = block.style.top;
        pill.style.left = `calc(${block.style.left} + 10px)`;
        column.append(pill);
      }
    }

    const nowTop = minutesToPx(options.nowMinutes);
    if (isToday && nowTop >= 0 && options.nowMinutes <= lastHour * 60) {
      const nowLine = el("div", "now-line");
      nowLine.style.top = `${nowTop}px`;
      nowLine.append(renderNowTime(options.nowMinutes));
      column.append(nowLine);
    }
    body.append(column);
  }

  grid.append(header, body);
  return grid;
}

function renderAgenda(days: DayPlan[], options: WeekViewOptions): HTMLElement {
  const agenda = el("section", "agenda");
  agenda.setAttribute("aria-label", "Week list");

  for (const day of days) {
    const section = el("section", "agenda-day");
    section.dataset.date = day.date;
    section.classList.toggle("is-today", day.date === options.today);
    section.classList.toggle("is-past", day.date < options.today);
    const weather = options.weather.get(day.date);
    if (weather) {
      section.classList.add("has-sky");
      section.append(renderWeatherSky(weather.kind, day.date));
    }

    const heading = el("h3", "agenda-heading");
    heading.append(
      el("span", "agenda-weekday", formatWeekdayLong(day.date)),
      el("span", "agenda-date", formatMonthDay(day.date)),
    );
    if (day.date === options.today) {
      heading.append(el("span", "today-pill", "Today"));
    }
    if (weather) {
      heading.append(renderDayWeather(weather));
    }
    section.append(heading);

    if (day.occurrences.length === 0) {
      section.append(el("p", "agenda-free", "Nothing scheduled"));
    } else {
      const list = el("ul", "agenda-list");
      const isToday = day.date === options.today;
      const slot = isToday
        ? nowSlot(day.occurrences, options.today, options.nowMinutes)
        : null;
      for (const [index, occurrence] of day.occurrences.entries()) {
        if (slot?.index === index) {
          list.append(renderNowMarker(slot, options.nowMinutes));
        }
        const now = nowProgress(occurrence, options.today, options.nowMinutes);
        const item = renderEventButton(occurrence, options, "agenda-item", now);
        const time = el("span", "agenda-time");
        time.append(
          ...(isHomework(occurrence)
            ? [
                el("strong", undefined, formatClockTime(occurrence.endTime)),
                el("small", undefined, "due"),
              ]
            : [
                el("strong", undefined, formatClockTime(occurrence.startTime)),
                el("small", undefined, formatClockTime(occurrence.endTime)),
              ]),
        );
        const details = el("span", "agenda-details");
        if (now) {
          details.append(renderNowPill(now));
          item.append(el("span", "now-progress"));
        }
        details.append(
          renderName(
            occurrence,
            "agenda-name",
            // Homework's course is already on the line below.
            isHomework(occurrence) ? occurrence.name : fullName(occurrence),
          ),
        );
        const meta = metaText(occurrence);
        if (meta) {
          details.append(el("span", "agenda-meta", meta));
        }
        item.append(time, details);
        // Events already over today fade, the way past days do.
        item.classList.toggle(
          "is-over",
          isToday &&
            !isHomework(occurrence) &&
            toMinutes(occurrence.endTime) <= options.nowMinutes,
        );
        const row = el("li", "agenda-row");
        row.append(item);
        list.append(row);
      }
      if (slot?.index === day.occurrences.length) {
        list.append(renderNowMarker(slot, options.nowMinutes));
      }
      section.append(list);
    }
    agenda.append(section);
  }
  return agenda;
}

/** `now` is set when the event is happening right now; its block then stands out. */
function renderEventButton(
  occurrence: Occurrence,
  options: WeekViewOptions,
  className: string,
  now: NowProgress | null,
): HTMLButtonElement {
  const button = el("button", `${className} cat-${occurrence.category}`);
  button.type = "button";
  button.classList.toggle("is-skipped", occurrence.skipped);
  button.classList.toggle("is-done", occurrence.event.done === true);
  button.classList.toggle("is-now", now !== null);
  if (now) {
    button.style.setProperty("--elapsed", `${Math.round(now.elapsed * 100)}%`);
  }
  const meta = metaText(occurrence);
  button.setAttribute(
    "aria-label",
    `${isExam(occurrence) ? "Exam: " : ""}${fullName(occurrence)}, ${formatWeekdayLong(occurrence.date)} ${formatClockTime(
      occurrence.startTime,
    )} to ${formatClockTime(occurrence.endTime)}${meta ? `, ${meta}` : ""}${
      now ? `, happening now, ${formatDuration(now.minutesLeft)} left` : ""
    }`,
  );
  button.title = fullName(occurrence);
  button.addEventListener("click", () => {
    // The tap that ends a swipe shouldn't also open the event.
    if (!consumeSwipe(button)) {
      options.onEventClick(occurrence);
    }
  });
  const swipe = swipeKind(occurrence);
  makeSwipeable(button, {
    label: SWIPE_LABELS[swipe],
    tone: SWIPE_TONES[swipe],
    run: () => options.onEventSwipe(occurrence, swipe),
  });
  return button;
}

function renderResizeHandle(edge: "is-top" | "is-bottom"): HTMLElement {
  const handle = el("span", `resize-handle ${edge}`);
  handle.setAttribute("aria-hidden", "true");
  return handle;
}

/** "☁ 13° −4°": the day's weather icon with its high and low. */
export function renderDayWeather(weather: DayWeather): HTMLElement {
  const area = el("span", "day-weather");
  area.innerHTML = weatherIcon(weather.kind);
  area.append(
    el("span", "day-high", formatDegrees(weather.high)),
    el("span", "day-low", formatDegrees(weather.low)),
  );
  const text = dayWeatherText(weather);
  area.title = text;
  area.setAttribute("role", "img");
  area.setAttribute("aria-label", text);
  return area;
}

/** Open-Meteo asks for credit wherever its weather shows. */
export function renderWeatherCredit(): HTMLElement {
  const credit = el("p", "weather-credit", "Weather by ");
  credit.append(
    externalLink("Open-Meteo.com", WEATHER_CREDIT_URL, "credit-link"),
    ".",
  );
  return credit;
}

/** The time now, "15:58", where the now line starts. */
function renderNowTime(nowMinutes: number): HTMLElement {
  return el("span", "now-time", formatClockTime(fromMinutes(nowMinutes)));
}

/** "15:58 · MATH 225 in 2 min", on a line between the event that ended and the next one. */
function renderNowMarker(slot: NowSlot, nowMinutes: number): HTMLElement {
  const nextText = slot.next
    ? `${slot.next.name} in ${formatDuration(toMinutes(slot.next.startTime) - nowMinutes)}`
    : "Nothing else today";
  const marker = el("li", "agenda-now");
  marker.append(
    renderNowTime(nowMinutes),
    el("span", "agenda-now-next", nextText),
  );
  marker.setAttribute(
    "aria-label",
    `Now, ${formatClockTime(fromMinutes(nowMinutes))}. ${nextText}`,
  );
  return marker;
}

/** "Now · 27 min left". The button's label already says it, so screen readers skip this. */
function renderNowPill(now: NowProgress, short = false): HTMLElement {
  const pill = el(
    "span",
    "now-pill",
    short ? "Now" : `Now · ${formatDuration(now.minutesLeft)} left`,
  );
  pill.setAttribute("aria-hidden", "true");
  return pill;
}

function isExam(occurrence: Occurrence): boolean {
  return occurrence.category === "exam" && !occurrence.skipped;
}

/** The name, with an "Exam" label in front so an exam does not rely on color alone. */
export function renderName(
  occurrence: Occurrence,
  className: string,
  text: string,
): HTMLElement {
  const name = el("span", className);
  if (isExam(occurrence)) {
    name.append(el("span", "exam-label", "Exam"));
  }
  name.append(text);
  return name;
}

/** The small line under the name: "Canceled" on a canceled day, else where it is. */
/**
 * The small line under the name. An event on another clock starts it with its
 * own time, which stays in view when a narrow block cuts the line short.
 */
function metaText(occurrence: Occurrence): string {
  const about = occurrence.skipped
    ? "Canceled"
    : isHomework(occurrence)
      ? (occurrence.event.courseCode ?? "")
      : occurrence.location;
  return [ownTimeText(occurrence), about].filter(Boolean).join(" · ");
}

function isHomework(occurrence: Occurrence): boolean {
  return occurrence.category === "homework";
}

/** The start time is the big part; the end time sits next to it, smaller. */
function renderTimeRange(occurrence: Occurrence): HTMLElement {
  if (isHomework(occurrence)) {
    // Homework is about when it's due: "Due 23:59".
    const due = el("span", "event-time");
    due.append(
      el("small", undefined, "Due "),
      formatClockTime(occurrence.endTime),
    );
    return due;
  }
  const time = el("span", "event-time", formatClockTime(occurrence.startTime));
  time.append(
    el("small", undefined, ` – ${formatClockTime(occurrence.endTime)}`),
  );
  return time;
}
