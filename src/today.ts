import type { BusAnswer, BusQuery, BusTrip } from "./busTypes";
import {
  addDays,
  formatClockTime,
  formatMonthDay,
  formatWeekdayLong,
  toMinutes,
} from "./dates";
import {
  chooseTravel,
  weatherMinutesText,
  type Place,
  type TripStart,
  type WalkPlan,
} from "./directions";
import {
  visibleOccurrencesOn,
  type Occurrence,
  type PhoneClock,
} from "./schedule";
import type { Category, DateKey, ScheduleEvent } from "./types";
import { ARRIVE_EARLY_MINUTES } from "./walking";
import { weatherText, type WalkWeather } from "./weather";

/** Once today's events are over, how far ahead the Today screen looks for the next one. */
export const LOOK_AHEAD_DAYS = 14;

/** What the Today screen shows. */
export interface TodayPlan {
  /** The event happening right now, if any. */
  now: Occurrence | null;
  /**
   * Where to go next: the next event today, or once today's are over, the
   * first one on a coming day (Mark's choice). Null when two weeks are empty.
   */
  next: Occurrence | null;
  /** Today's events after `next`. */
  later: Occurrence[];
}

/** Somewhere Mark goes: not homework, which only marks a due time, and not a canceled day. */
function isGoing(occurrence: Occurrence): boolean {
  return !occurrence.skipped && occurrence.category !== "homework";
}

/**
 * What's happening now, what's next, and the rest of today. Like the week, it
 * leaves out what's switched off under Show and Courses.
 */
export function planToday(
  events: ScheduleEvent[],
  today: DateKey,
  nowMinutes: number,
  hidden: ReadonlySet<Category> = new Set(),
  hiddenCourses: ReadonlySet<string> = new Set(),
  clock?: PhoneClock,
): TodayPlan {
  const goingOn = (date: DateKey) =>
    visibleOccurrencesOn(events, date, hidden, hiddenCourses, clock).filter(
      isGoing,
    );
  const todays = goingOn(today);
  const now =
    todays.find(
      (occurrence) =>
        toMinutes(occurrence.startTime) <= nowMinutes &&
        nowMinutes < toMinutes(occurrence.endTime),
    ) ?? null;
  const upcoming = todays.filter(
    (occurrence) => toMinutes(occurrence.startTime) > nowMinutes,
  );
  if (upcoming.length > 0) {
    return { now, next: upcoming[0], later: upcoming.slice(1) };
  }
  for (let ahead = 1; ahead <= LOOK_AHEAD_DAYS; ahead++) {
    const first = goingOn(addDays(today, ahead))[0];
    if (first) {
      return { now, next: first, later: [] };
    }
  }
  return { now, next: null, later: [] };
}

/** Above the big card: "Next" for today, then "Tomorrow", then "Monday, Nov 23". */
export function nextLabel(date: DateKey, today: DateKey): string {
  if (date === today) {
    return "Next";
  }
  if (date === addDays(today, 1)) {
    return "Tomorrow";
  }
  return `${formatWeekdayLong(date)}, ${formatMonthDay(date)}`;
}

/** The bus for a trip: the planner's answer, still being asked, or couldn't be asked. */
export type BusState = BusAnswer | "checking" | "failed";

/** When and how to leave, in the words the Today screen shows. */
export interface LeaveAdvice {
  /** "Leave by 10:43", "Leave now", or "Leave right after REL 110". */
  headline: string;
  /** "12 min walk", "15 min walk (+3 for snow)", or the bus: "13 Silver at 10:48". */
  how: string;
  /** Where the walk or the bus starts when it isn't home: "Davenport Hall 109", "Illini Union". */
  from: string | null;
  /** Shown in red: leave-by has passed, or the walk takes longer than the time between classes. */
  urgent: boolean;
  /** The bus to take, when it's the bus. */
  bus: BusTrip | null;
  /** "Rain unlikely (10%), so walk.", or null when the forecast doesn't cover the walk. */
  weather: string | null;
  /** Rain or snow is likely, so the weather line stands out. */
  wet: boolean;
}

/**
 * When and how to leave for an event, by the same rules as Getting there and
 * the leave reminder: walk, slower when rain or snow is likely, unless a direct
 * bus fits then. The weather is the walk's own forecast. `bus` is null when no
 * bus was asked about, as on a dry day.
 */
export function leaveAdvice(
  occurrence: Occurrence,
  start: TripStart,
  walk: WalkPlan,
  bus: BusState | null,
  today: DateKey,
  nowMinutes: number,
): LeaveAdvice {
  const { weather } = walk;
  const isToday = occurrence.date === today;
  const answer = bus === null || typeof bus === "string" ? null : bus;
  let travel = chooseTravel(weather, answer, start);
  // A bus that has already left is no help; walking may still make it.
  if (
    travel.mode === "bus" &&
    isToday &&
    nowMinutes >= toMinutes(travel.trip.leaveBy)
  ) {
    travel = { mode: "walk", weather };
  }
  const trip = travel.mode === "bus" ? travel.trip : null;
  const leaveBy = trip?.leaveBy ?? walk.leaveBy;
  const late = isToday && nowMinutes >= toMinutes(leaveBy);
  let headline = late ? "Leave now" : `Leave by ${formatClockTime(leaveBy)}`;
  let from = trip?.boardStop ?? null;
  let tooTight = false;
  if (!trip && start.kind === "previous" && walk.kind === "between-classes") {
    from = start.place.label;
    tooTight = walk.minutes >= walk.gapMinutes;
    if (!late && walk.minutes + ARRIVE_EARLY_MINUTES >= walk.gapMinutes) {
      headline = `Leave right after ${start.from.name}`;
    }
  }
  return {
    headline,
    how: trip
      ? `${trip.route} at ${formatClockTime(trip.boardTime)}`
      : `${walk.minutes} min walk${weatherMinutesText(walk)}`,
    from,
    urgent: late || tooTight,
    bus: trip,
    weather: weather ? weatherAdvice(weather, trip !== null, bus) : null,
    wet: weather?.wet === true,
  };
}

/** The same advice Getting there gives, without the time, which is right above it. */
function weatherAdvice(
  weather: WalkWeather,
  byBus: boolean,
  bus: BusState | null,
): string {
  const text = weatherText(weather);
  if (!weather.wet) {
    return `${text}, so walk.`;
  }
  if (byBus) {
    return `${text}, so take the bus and stay dry.`;
  }
  if (bus === "checking") {
    return `${text}. Checking buses…`;
  }
  if (bus === null || bus === "failed") {
    return `${text}.`;
  }
  return `${text}, but no bus fits, so walk.`;
}

/**
 * Why an event has no leave-by time, as the Getting there box says it, or
 * null when the event has no place at all.
 */
export function noWalkNote(
  start: TripStart,
  place: Place | null,
): string | null {
  if (!place) {
    return null;
  }
  if (start.kind === "same-building") {
    return `Same building as ${start.from.name}, so no walk.`;
  }
  if (start.kind === "current-location") {
    return "Set your apartment to see when to leave.";
  }
  if (start.kind === "home" && !start.location) {
    return "Your apartment isn't on the map yet, so there's no walking time.";
  }
  return "No walking time for this place yet.";
}

/** How long the Today screen keeps showing a bus answer before asking again. */
export const BUS_REFRESH_MINUTES = 15;

/**
 * Asks about each trip's bus at most every 15 minutes, however often the
 * screen redraws (once a minute), and calls `onAnswer` when an answer comes.
 * Google's answers aren't cached by fetchBusTrip, so without this a rainy day
 * outside MTD's timetable would ask Google 60 times an hour. Answers live only
 * in memory while the app is open, never saved.
 */
export function createBusCache(
  fetchTrip: (query: BusQuery) => Promise<BusAnswer>,
  onAnswer: () => void,
  now: () => number = Date.now,
): (query: BusQuery) => BusState {
  const refreshMs = BUS_REFRESH_MINUTES * 60_000;
  const known = new Map<string, { askedAt: number; state: BusState }>();
  return (query) => {
    const key = JSON.stringify(query);
    const time = now();
    for (const [otherKey, entry] of known) {
      if (otherKey !== key && time - entry.askedAt >= refreshMs) {
        known.delete(otherKey);
      }
    }
    const last = known.get(key);
    if (last && time - last.askedAt < refreshMs) {
      return last.state;
    }
    // Until the new answer comes, the last one stays on screen.
    const entry = { askedAt: time, state: last?.state ?? "checking" };
    known.set(key, entry);
    fetchTrip(query).then(
      (answer) => {
        entry.state = answer;
        onAnswer();
      },
      () => {
        entry.state = "failed";
        onAnswer();
      },
    );
    return entry.state;
  };
}
