import type { CanvasSettings, Home, PlaceBook, ScheduleEvent } from "./types";
import { sanitizeEvents, sanitizeHome, sanitizePlaceBook } from "./validation";

/** Everything the app keeps for one person, on the device and in their account. */
export interface AppData {
  events: ScheduleEvent[];
  home: Home;
  canvas: CanvasSettings;
  /** Class buildings looked up on the map, so reminders work on every device. */
  places: PlaceBook;
}

/**
 * Reads a calendar document from the account. Anything missing or damaged is
 * replaced with an empty value rather than breaking the app.
 */
export function parseCloudData(raw: unknown): AppData {
  const data = (typeof raw === "object" && raw !== null ? raw : {}) as Record<
    string,
    unknown
  >;
  const home = (data.home ?? {}) as Partial<Home>;
  const canvas = (data.canvas ?? {}) as Partial<CanvasSettings>;
  const feedUrl = typeof canvas.feedUrl === "string" ? canvas.feedUrl : "";
  return {
    events: sanitizeEvents(data.events),
    home: sanitizeHome(home.address, home.location, home.timeZone),
    canvas:
      typeof canvas.lastSynced === "string"
        ? { feedUrl, lastSynced: canvas.lastSynced }
        : { feedUrl },
    places: sanitizePlaceBook(data.places),
  };
}

export function isEmpty(data: AppData): boolean {
  return data.events.length === 0 && !data.home.address && !data.canvas.feedUrl;
}

/**
 * The first time a device signs in: an account with no calendar yet gets this
 * device's calendar; otherwise the account's calendar wins.
 */
export function chooseStartingData(
  onDevice: AppData,
  inAccount: AppData | null,
): { data: AppData; upload: boolean } {
  return inAccount
    ? { data: inAccount, upload: false }
    : { data: onDevice, upload: true };
}
