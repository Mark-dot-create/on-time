import { isTimeZone, isValidClockTime, isValidDateKey } from "./dates";
import {
  CATEGORY_LABELS,
  type FoundPlace,
  type Home,
  type LatLng,
  type PlaceBook,
  type ScheduleEvent,
} from "./types";

/**
 * Checks on saved data, used by the browser's storage and by the server when it
 * reads a calendar from the database.
 */
export function isLatLng(value: unknown): value is LatLng {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { latitude, longitude } = value as Partial<LatLng>;
  return (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}

/** A saved apartment, leaving out a map point or time zone that isn't real. */
export function sanitizeHome(
  address: unknown,
  location: unknown,
  timeZone: unknown,
): Home {
  return {
    address: typeof address === "string" ? address : "",
    ...(isLatLng(location) ? { location } : {}),
    ...(isTimeZone(timeZone) ? { timeZone } : {}),
  };
}

/**
 * The longest reminder: one day before. The reminder server looks at today and
 * tomorrow only, so anything earlier would never be sent.
 */
export const MAX_REMINDER_MINUTES = 24 * 60;

/** A saved reminder if it's a whole number of minutes up to a day before; otherwise none. */
export function reminderMinutesOf(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_REMINDER_MINUTES
    ? value
    : null;
}

/** Keeps only well-formed events, so one damaged entry can't break the app. */
export function sanitizeEvents(value: unknown): ScheduleEvent[] {
  return Array.isArray(value) ? value.filter(isScheduleEvent) : [];
}

/** Skips anything damaged instead of letting one bad entry break the whole app. */
function isScheduleEvent(value: unknown): value is ScheduleEvent {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const event = value as Partial<ScheduleEvent>;
  return (
    typeof event.id === "string" &&
    typeof event.title === "string" &&
    (event.source === "import" ||
      event.source === "manual" ||
      event.source === "canvas") &&
    typeof event.category === "string" &&
    event.category in CATEGORY_LABELS &&
    typeof event.date === "string" &&
    isValidDateKey(event.date) &&
    typeof event.startTime === "string" &&
    isValidClockTime(event.startTime) &&
    typeof event.endTime === "string" &&
    isValidClockTime(event.endTime) &&
    (event.repeat === undefined || Array.isArray(event.repeat.weekdays))
  );
}

/** Keeps only well-formed looked-up places; anything damaged is looked up again. */
export function sanitizePlaceBook(value: unknown): PlaceBook {
  const book = (typeof value === "object" && value !== null ? value : {}) as {
    near?: unknown;
    found?: unknown;
  };
  const found: Record<string, FoundPlace | null> = {};
  if (typeof book.found === "object" && book.found !== null) {
    for (const [key, place] of Object.entries(book.found)) {
      if (place === null) {
        found[key] = null;
      } else if (
        typeof place === "object" &&
        isLatLng((place as FoundPlace).location) &&
        typeof (place as FoundPlace).address === "string"
      ) {
        const { location, address } = place as FoundPlace;
        found[key] = { location, address };
      }
    }
  }
  return { near: typeof book.near === "string" ? book.near : "", found };
}
