import type { BusAnswer, BusQuery } from "./busTypes";
import { formatClockTime, toMinutes } from "./dates";
import {
  busQueryFor,
  chooseTravel,
  placeOf,
  tripStart,
  walkPlan,
  weatherMinutesText,
} from "./directions";
import { NO_PLACES } from "./places";
import { occurrencesOn } from "./schedule";
import type { DateKey, Home, PlaceBook, ScheduleEvent } from "./types";
import { weatherText, type Forecast } from "./weather";

/** The notification comes this long before "leave by", to pack up and get out the door. */
export const LEAVE_HEADS_UP_MINUTES = 10;

/** One "time to leave" notification. */
export interface LeaveReminder {
  /** The same for every run that finds this trip, so it's sent only once. */
  key: string;
  title: string;
  body: string;
  /** Opens the app on this event's details, with its Getting there box. */
  url: string;
}

/** What the server knows about getting there, so a wet day can use the bus. */
export interface TravelConditions {
  /** The weather forecast, or null when it can't be had right now. */
  forecast: Forecast | null;
  /**
   * The bus for a trip, or null when it can't be planned right now.
   * `walkDue` says whether the walking reminder is due now: Google, used
   * outside MTD's timetable, is asked only then, once a trip.
   */
  planBus: (query: BusQuery, walkDue: boolean) => BusAnswer | null;
  /** Reminders already sent, by key; they're skipped, so nothing is asked about them again. */
  sent?: ReadonlySet<string>;
}

/**
 * The leave reminders that should be showing right now: today's events Mark
 * walks to, from the apartment or from a class that ended within the hour, from
 * the heads-up time until the event starts. When rain or snow is likely, the
 * walk takes longer, so it comes earlier; and when a direct bus fits, the
 * reminder is for that bus instead, until it has left.
 * Homework, canceled days, classes in the same building as the one before, and
 * places the app can't find on the map have no "leave by" time, so they have
 * no reminder.
 */
export function leaveRemindersDue(
  events: ScheduleEvent[],
  home: Home,
  today: DateKey,
  nowMinutes: number,
  conditions?: TravelConditions,
  places: PlaceBook = NO_PLACES,
): LeaveReminder[] {
  return occurrencesOn(events, today).flatMap((occurrence) => {
    const key = `${today} ${occurrence.startTime} ${occurrence.event.id}`;
    if (
      occurrence.skipped ||
      occurrence.category === "homework" ||
      conditions?.sent?.has(key)
    ) {
      return [];
    }
    const place = placeOf(occurrence, places);
    const trip = tripStart(events, occurrence, home, places);
    const walk =
      place && walkPlan(occurrence, place, trip, conditions?.forecast);
    const start = toMinutes(occurrence.startTime);
    if (!place || !walk || nowMinutes >= start) {
      return [];
    }
    const { weather } = walk;
    const walkDue =
      nowMinutes >= toMinutes(walk.leaveBy) - LEAVE_HEADS_UP_MINUTES;
    // Buses are only looked up when the weather calls for one.
    const query = weather?.wet ? busQueryFor(occurrence, place, trip) : null;
    let travel = chooseTravel(
      weather,
      query && conditions ? conditions.planBus(query, walkDue) : null,
      trip,
    );
    // A bus that has already left is no help; walking may still make it.
    if (travel.mode === "bus" && nowMinutes >= toMinutes(travel.trip.leaveBy)) {
      travel = { mode: "walk", weather };
    }
    const leaveBy = travel.mode === "bus" ? travel.trip.leaveBy : walk.leaveBy;
    // Google's bus is only known once the walk is due, so it goes out then.
    const fromGoogle = travel.mode === "bus" && travel.trip.source === "google";
    if (
      nowMinutes < toMinutes(leaveBy) - LEAVE_HEADS_UP_MINUTES &&
      !(fromGoogle && walkDue)
    ) {
      return [];
    }
    const wet = weather?.wet ? `${weatherText(weather)} · ` : "";
    const from = trip.kind === "previous" ? ` from ${trip.place.label}` : "";
    const how =
      travel.mode === "bus"
        ? `${travel.trip.route} from ${travel.trip.boardStop} at ${formatClockTime(travel.trip.boardTime)}${fromGoogle ? " (Google Maps)" : ""}`
        : `${walk.minutes} min walk${weatherMinutesText(walk)}${from} to ${place.label}`;
    const link = new URLSearchParams({
      open: "event",
      id: occurrence.event.id,
      date: today,
    });
    return [
      {
        key,
        title:
          nowMinutes < toMinutes(leaveBy)
            ? `Leave by ${formatClockTime(leaveBy)} for ${occurrence.name}`
            : `Leave now for ${occurrence.name}`,
        body: `${wet}${how} · starts ${formatClockTime(occurrence.startTime)}`,
        url: `/?${link}`,
      },
    ];
  });
}

/**
 * The keys of leave and event reminders to remember after sending some. Each
 * key starts with its event's day, so earlier days' are dropped and the list
 * stays short; tomorrow's stay, for a reminder sent the day before.
 */
export function sentKeysToKeep(
  alreadySent: string[],
  sentNow: string[],
  today: DateKey,
): string[] {
  return [
    ...alreadySent.filter(
      (key) => key.slice(0, today.length) >= today && !sentNow.includes(key),
    ),
    ...sentNow,
  ];
}
