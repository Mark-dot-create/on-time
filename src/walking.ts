import { fromMinutes, toMinutes } from "./dates";
import type { ClockTime, LatLng } from "./types";
import type { WalkWeather } from "./weather";

/** A normal walking pace, about 4.8 km/h (3 mph). */
const WALKING_METERS_PER_MINUTE = 80;

/** "Leave by" aims to arrive this many minutes before the start. */
export const ARRIVE_EARLY_MINUTES = 5;

const METERS_PER_DEGREE_LATITUDE = 111_320;

/**
 * Walking distance along the street grid. Champaign-Urbana's streets run
 * north-south and east-west, so a walk covers the two sides of a rectangle
 * rather than the straight diagonal between the points.
 */
export function gridDistanceMeters(from: LatLng, to: LatLng): number {
  const meanLatitude = ((from.latitude + to.latitude) / 2) * (Math.PI / 180);
  const northSouth =
    Math.abs(to.latitude - from.latitude) * METERS_PER_DEGREE_LATITUDE;
  const eastWest =
    Math.abs(to.longitude - from.longitude) *
    METERS_PER_DEGREE_LATITUDE *
    Math.cos(meanLatitude);
  return northSouth + eastWest;
}

/** Estimated walking time, rounded up to whole minutes, never less than 1. */
export function walkingMinutes(from: LatLng, to: LatLng): number {
  return Math.max(
    1,
    Math.ceil(gridDistanceMeters(from, to) / WALKING_METERS_PER_MINUTE),
  );
}

/**
 * How much longer a walk takes, in percent, when snow or rain is likely on the
 * way (Mark's choice): people walk slower on snow and slush, and a little
 * slower in the rain.
 */
const WEATHER_SLOWDOWN_PERCENT = { snow: 25, rain: 10 } as const;

/** Minutes to add to a walk for likely snow or rain, rounded up; 0 when it's dry. */
export function weatherExtraMinutes(
  walkMinutes: number,
  weather: WalkWeather | null,
): number {
  // Whole percents keep the sum exact: 30 × 10 / 100 is 3, not 3.0000000000000004.
  return weather?.wet
    ? Math.ceil((walkMinutes * WEATHER_SLOWDOWN_PERCENT[weather.kind]) / 100)
    : 0;
}

/** When to be at the door: a few minutes before the start. */
export function arriveByTime(startTime: ClockTime): ClockTime {
  return leaveByTime(startTime, 0);
}

/** When to leave to walk there and still arrive a few minutes early. */
export function leaveByTime(
  startTime: ClockTime,
  walkMinutes: number,
): ClockTime {
  return fromMinutes(
    Math.max(0, toMinutes(startTime) - walkMinutes - ARRIVE_EARLY_MINUTES),
  );
}
