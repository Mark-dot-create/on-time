import { findBuilding } from "./buildings";
import { buildingNameOf, NO_PLACES, placeKey } from "./places";
import { fromMinutes, toMinutes } from "./dates";
import type { BusAnswer, BusQuery, BusTrip } from "./busTypes";
import { occurrencesOn, type Occurrence } from "./schedule";
import type {
  ClockTime,
  Home,
  LatLng,
  PlaceBook,
  ScheduleEvent,
} from "./types";
import {
  arriveByTime,
  leaveByTime,
  walkingMinutes,
  weatherExtraMinutes,
} from "./walking";
import { walkWeather, type Forecast, type WalkWeather } from "./weather";

/** A previous event counts as "just before" if it ended at most this long before. */
const BACK_TO_BACK_MINUTES = 60;

export type TravelMode = "walking" | "transit";

export interface Place {
  /** What the event says, e.g. "Wohlers Hall 141". */
  label: string;
  /** The street address, when the building is one the app knows. */
  address?: string;
  /** The building's map point, when the app knows it. */
  location?: LatLng;
  /** What to search for in Google Maps. */
  query: string;
}

/** Where a trip starts. */
export type TripStart =
  | { kind: "previous"; from: Occurrence; place: Place }
  | { kind: "same-building"; from: Occurrence }
  | { kind: "home"; address: string; location?: LatLng }
  | { kind: "current-location" };

/**
 * Where an event happens, or null when it has no location: a UIUC building
 * the app knows, one looked up on the map near the apartment, or else just
 * its name, which Google Maps searches for near where the trip starts.
 */
export function placeOf(
  occurrence: Occurrence,
  places: PlaceBook = NO_PLACES,
): Place | null {
  const label = occurrence.location.trim();
  if (!label) {
    return null;
  }
  const building = findBuilding(label);
  if (building?.address) {
    return {
      label,
      address: building.address,
      location: building.location,
      query: `${building.name}, ${building.address}`,
    };
  }
  const name = building?.name ?? buildingNameOf(label);
  const found = places.found[placeKey(name)];
  if (found) {
    return {
      label,
      address: found.address,
      location: found.location,
      query: `${name}, ${found.address}`,
    };
  }
  return { label, query: name };
}

/**
 * Where the trip to this event starts: the previous event's building if it
 * ended within the hour, otherwise home, otherwise wherever Mark is right now.
 * Homework blocks only mark a due time, not somewhere Mark is, so they never
 * count as the previous event.
 */
export function tripStart(
  events: ScheduleEvent[],
  occurrence: Occurrence,
  home: Home,
  places: PlaceBook = NO_PLACES,
): TripStart {
  const start = toMinutes(occurrence.startTime);
  const previous = occurrencesOn(events, occurrence.date)
    .filter(
      (other) =>
        !other.skipped &&
        other.category !== "homework" &&
        other.event.id !== occurrence.event.id &&
        toMinutes(other.endTime) <= start &&
        start - toMinutes(other.endTime) <= BACK_TO_BACK_MINUTES,
    )
    .sort((a, b) => toMinutes(a.endTime) - toMinutes(b.endTime))
    .at(-1);
  const previousPlace = previous && placeOf(previous, places);
  if (previous && previousPlace) {
    return previousPlace.query === placeOf(occurrence, places)?.query
      ? { kind: "same-building", from: previous }
      : { kind: "previous", from: previous, place: previousPlace };
  }
  const address = home.address.trim();
  if (!address) {
    return { kind: "current-location" };
  }
  return home.location
    ? { kind: "home", address, location: home.location }
    : { kind: "home", address };
}

/** What every walking estimate has, from home or between classes. */
interface WalkEstimate {
  /** How long the walk takes, extra time for the weather included. */
  minutes: number;
  leaveBy: ClockTime;
  /** The forecast for the walk, or null without one. */
  weather: WalkWeather | null;
  /** Minutes added because snow or rain is likely on the way; 0 when it's dry. */
  weatherMinutes: number;
}

/**
 * The walking estimate shown in Getting there and on Today, and used by leave
 * reminders. "Leave by" aims to arrive a few minutes early, from home and
 * between classes alike; between classes it's never before the earlier class
 * ends.
 */
export type WalkPlan =
  | (WalkEstimate & { kind: "from-home" })
  | (WalkEstimate & { kind: "between-classes"; gapMinutes: number });

/**
 * How long the walk takes, or null when a map point is missing on either end.
 * With a forecast, snow or rain likely on the way adds time and moves leave-by
 * earlier. The weather is the forecast for the walk at its usual pace, so the
 * extra minutes don't change which hours count.
 */
export function walkPlan(
  occurrence: Occurrence,
  destination: Place,
  start: TripStart,
  forecast: Forecast | null = null,
): WalkPlan | null {
  const from =
    start.kind === "home"
      ? start.location
      : start.kind === "previous"
        ? start.place.location
        : undefined;
  if (!from || !destination.location) {
    return null;
  }
  // Between classes, never leave before the earlier one ends.
  const earliest =
    start.kind === "previous" ? toMinutes(start.from.endTime) : 0;
  const leaveByFor = (minutes: number) =>
    fromMinutes(
      Math.max(earliest, toMinutes(leaveByTime(occurrence.startTime, minutes))),
    );
  const usualMinutes = walkingMinutes(from, destination.location);
  const weather =
    forecast &&
    walkWeather(
      forecast,
      occurrence.date,
      leaveByFor(usualMinutes),
      occurrence.startTime,
    );
  const weatherMinutes = weatherExtraMinutes(usualMinutes, weather);
  const minutes = usualMinutes + weatherMinutes;
  const estimate = {
    minutes,
    leaveBy: leaveByFor(minutes),
    weather,
    weatherMinutes,
  };
  return start.kind === "previous"
    ? {
        kind: "between-classes",
        ...estimate,
        gapMinutes: toMinutes(occurrence.startTime) - earliest,
      }
    : { kind: "from-home", ...estimate };
}

/** " (+3 for snow)" after the walking time when the weather adds some; "" when it's dry. */
export function weatherMinutesText(walk: WalkPlan): string {
  return walk.weatherMinutes > 0 && walk.weather
    ? ` (+${walk.weatherMinutes} for ${walk.weather.kind})`
    : "";
}

/** A Google Maps link to the place itself. */
export function placeUrl(place: Place): string {
  const params = new URLSearchParams({ api: "1", query: place.query });
  return `https://www.google.com/maps/search/?${params}`;
}

/**
 * A Google Maps directions link. Without an origin, Google starts from the
 * phone's current location.
 */
export function directionsUrl(
  destination: Place,
  start: TripStart,
  mode: TravelMode,
): string {
  const params = new URLSearchParams({
    api: "1",
    destination: destination.query,
    travelmode: mode,
  });
  const origin =
    start.kind === "home"
      ? start.address
      : start.kind === "previous"
        ? start.place.query
        : null;
  if (origin) {
    params.set("origin", origin);
  }
  return `https://www.google.com/maps/dir/?${params}`;
}

/**
 * What to ask the bus planner, or null when a map point is missing. From home,
 * arrive a few minutes early; between classes, arriving by the start will do.
 */
export function busQueryFor(
  occurrence: Occurrence,
  destination: Place,
  start: TripStart,
): BusQuery | null {
  if (!destination.location) {
    return null;
  }
  const trip = { to: destination.location, date: occurrence.date };
  if (start.kind === "home" && start.location) {
    return {
      ...trip,
      from: start.location,
      arriveBy: arriveByTime(occurrence.startTime),
    };
  }
  if (start.kind === "previous" && start.place.location) {
    return {
      ...trip,
      from: start.place.location,
      arriveBy: occurrence.startTime,
    };
  }
  return null;
}

/** Whether a bus works: between classes it can't leave before the earlier one ends. */
export function busFits(trip: BusTrip, start: TripStart): boolean {
  // "HH:MM" strings compare the same way the times do.
  return start.kind !== "previous" || trip.leaveBy >= start.from.endTime;
}

/** Walk, or take the bus, and the weather that decided it. */
export type TravelChoice =
  | { mode: "walk"; weather: WalkWeather | null }
  | { mode: "bus"; weather: WalkWeather; trip: BusTrip };

/**
 * Mark takes the bus in bad weather: the bus wins only when rain or snow is
 * likely and a direct bus fits. The Getting there box and the leave reminder
 * both go by this.
 */
export function chooseTravel(
  weather: WalkWeather | null,
  bus: BusAnswer | null,
  start: TripStart,
): TravelChoice {
  if (weather?.wet && bus?.status === "found" && busFits(bus.trip, start)) {
    return { mode: "bus", weather, trip: bus.trip };
  }
  return { mode: "walk", weather };
}
