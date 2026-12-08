import { isValidClockTime } from "./dates";
import { DEFAULT_THEME, isThemeId, type ThemeId } from "./theme";
import {
  CATEGORY_LABELS,
  type CanvasSettings,
  type Category,
  type ClockTime,
  type Home,
  type PlaceBook,
  type ScheduleEvent,
} from "./types";
import { sanitizeEvents, sanitizeHome, sanitizePlaceBook } from "./validation";

const STORAGE_KEY = "on-time:events:v1";
const HOME_ADDRESS_KEY = "on-time:home-address:v1";
const HOME_LOCATION_KEY = "on-time:home-location:v1";
const HOME_TIME_ZONE_KEY = "on-time:home-time-zone:v1";
const CANVAS_FEED_KEY = "on-time:canvas-feed:v1";
const CANVAS_SYNCED_KEY = "on-time:canvas-synced:v1";
const HIDDEN_CATEGORIES_KEY = "on-time:hidden-categories:v1";
const HIDDEN_COURSES_KEY = "on-time:hidden-courses:v1";
const PLACES_KEY = "on-time:places:v1";
const SIDEBAR_COLLAPSED_KEY = "on-time:sidebar-collapsed:v1";
const HOMEWORK_COLLAPSED_KEY = "on-time:homework-collapsed:v1";
const SETUP_DISMISSED_KEY = "on-time:setup-dismissed:v1";
const ACCOUNT_NAME_KEY = "on-time:account-name:v1";
const REMINDER_TIME_KEY = "on-time:reminder-time:v1";
const LEAVE_REMINDERS_KEY = "on-time:leave-reminders:v1";
// index.html reads this key too, to color the page before it draws.
const THEME_KEY = "on-time:theme:v1";

type KeyValueStore = Pick<Storage, "getItem" | "setItem">;

/**
 * Loads the saved schedule. Returns an empty list when nothing is saved yet or
 * the browser blocks storage (some private-browsing modes do).
 */
export function loadEvents(store?: KeyValueStore): ScheduleEvent[] {
  try {
    const raw = (store ?? window.localStorage).getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    return sanitizeEvents(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** Returns false if the browser refused to save. */
export function saveEvents(
  events: ScheduleEvent[],
  store?: KeyValueStore,
): boolean {
  try {
    (store ?? window.localStorage).setItem(STORAGE_KEY, JSON.stringify(events));
    return true;
  } catch {
    return false;
  }
}

/** Mark's apartment. The address is "" if it is not set or storage is blocked. */
export function loadHome(store?: KeyValueStore): Home {
  try {
    const storage = store ?? window.localStorage;
    const location: unknown = JSON.parse(
      storage.getItem(HOME_LOCATION_KEY) ?? "null",
    );
    return sanitizeHome(
      storage.getItem(HOME_ADDRESS_KEY) ?? "",
      location,
      storage.getItem(HOME_TIME_ZONE_KEY),
    );
  } catch {
    return { address: "" };
  }
}

/** Saves the apartment on this device (an empty address removes it). False if the browser refused. */
export function saveHome(home: Home, store?: KeyValueStore): boolean {
  try {
    const storage = store ?? window.localStorage;
    storage.setItem(HOME_ADDRESS_KEY, home.address.trim());
    storage.setItem(HOME_LOCATION_KEY, JSON.stringify(home.location ?? null));
    storage.setItem(HOME_TIME_ZONE_KEY, home.timeZone ?? "");
    return true;
  } catch {
    return false;
  }
}

export function loadCanvasSettings(store?: KeyValueStore): CanvasSettings {
  try {
    const storage = store ?? window.localStorage;
    const feedUrl = storage.getItem(CANVAS_FEED_KEY) ?? "";
    const lastSynced = storage.getItem(CANVAS_SYNCED_KEY) ?? "";
    return lastSynced ? { feedUrl, lastSynced } : { feedUrl };
  } catch {
    return { feedUrl: "" };
  }
}

/** False if the browser refused to save. */
export function saveCanvasSettings(
  settings: CanvasSettings,
  store?: KeyValueStore,
): boolean {
  try {
    const storage = store ?? window.localStorage;
    storage.setItem(CANVAS_FEED_KEY, settings.feedUrl);
    storage.setItem(CANVAS_SYNCED_KEY, settings.lastSynced ?? "");
    return true;
  } catch {
    return false;
  }
}

/**
 * The kinds of events switched off under Show on this device. Empty when
 * everything shows, nothing is saved yet, or storage is blocked.
 */
export function loadHiddenCategories(store?: KeyValueStore): Set<Category> {
  try {
    const saved: unknown = JSON.parse(
      (store ?? window.localStorage).getItem(HIDDEN_CATEGORIES_KEY) ?? "[]",
    );
    return new Set(Array.isArray(saved) ? saved.filter(isCategory) : []);
  } catch {
    return new Set();
  }
}

/** False if the browser refused to save. */
export function saveHiddenCategories(
  hidden: ReadonlySet<Category>,
  store?: KeyValueStore,
): boolean {
  try {
    (store ?? window.localStorage).setItem(
      HIDDEN_CATEGORIES_KEY,
      JSON.stringify([...hidden]),
    );
    return true;
  } catch {
    return false;
  }
}

/** Class buildings looked up on the map. Empty when nothing is saved yet or storage is blocked. */
export function loadPlaces(store?: KeyValueStore): PlaceBook {
  try {
    return sanitizePlaceBook(
      JSON.parse((store ?? window.localStorage).getItem(PLACES_KEY) ?? "{}"),
    );
  } catch {
    return sanitizePlaceBook(null);
  }
}

/** False if the browser refused to save. */
export function savePlaces(places: PlaceBook, store?: KeyValueStore): boolean {
  try {
    (store ?? window.localStorage).setItem(PLACES_KEY, JSON.stringify(places));
    return true;
  } catch {
    return false;
  }
}

/**
 * The courses switched off under Courses on this device, by course code. Empty
 * when every course shows, nothing is saved yet, or storage is blocked.
 */
export function loadHiddenCourses(store?: KeyValueStore): Set<string> {
  try {
    const saved: unknown = JSON.parse(
      (store ?? window.localStorage).getItem(HIDDEN_COURSES_KEY) ?? "[]",
    );
    return new Set(
      Array.isArray(saved)
        ? saved.filter((course) => typeof course === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

/** False if the browser refused to save. */
export function saveHiddenCourses(
  hidden: ReadonlySet<string>,
  store?: KeyValueStore,
): boolean {
  try {
    (store ?? window.localStorage).setItem(
      HIDDEN_COURSES_KEY,
      JSON.stringify([...hidden]),
    );
    return true;
  } catch {
    return false;
  }
}

/** Whether the left sidebar was hidden on this device to give the week more room. */
export function loadSidebarCollapsed(store?: KeyValueStore): boolean {
  return loadFlag(SIDEBAR_COLLAPSED_KEY, store);
}

/** False if the browser refused to save. */
export function saveSidebarCollapsed(
  collapsed: boolean,
  store?: KeyValueStore,
): boolean {
  return saveFlag(SIDEBAR_COLLAPSED_KEY, collapsed, store);
}

/** Whether the right-hand homework column was hidden on this device to give the week more room. */
export function loadHomeworkCollapsed(store?: KeyValueStore): boolean {
  return loadFlag(HOMEWORK_COLLAPSED_KEY, store);
}

/** False if the browser refused to save. */
export function saveHomeworkCollapsed(
  collapsed: boolean,
  store?: KeyValueStore,
): boolean {
  return saveFlag(HOMEWORK_COLLAPSED_KEY, collapsed, store);
}

/** Whether the "Finish setting up" card was closed on this device. */
export function loadSetupDismissed(store?: KeyValueStore): boolean {
  return loadFlag(SETUP_DISMISSED_KEY, store);
}

/** False if the browser refused to save. */
export function saveSetupDismissed(
  dismissed: boolean,
  store?: KeyValueStore,
): boolean {
  return saveFlag(SETUP_DISMISSED_KEY, dismissed, store);
}

function loadFlag(key: string, store?: KeyValueStore): boolean {
  try {
    return (store ?? window.localStorage).getItem(key) === "true";
  } catch {
    return false;
  }
}

function saveFlag(key: string, value: boolean, store?: KeyValueStore): boolean {
  try {
    (store ?? window.localStorage).setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * The signed-in person's name as last shown in the header, so it's there at
 * once on the next visit instead of after the account loads.
 */
export function loadAccountName(store?: KeyValueStore): string {
  try {
    return (store ?? window.localStorage).getItem(ACCOUNT_NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

/** False if the browser refused to save. */
export function saveAccountName(name: string, store?: KeyValueStore): boolean {
  try {
    (store ?? window.localStorage).setItem(ACCOUNT_NAME_KEY, name);
    return true;
  } catch {
    return false;
  }
}

/** The daily reminder's time on this device, or null when it's off here. */
export function loadReminderTime(store?: KeyValueStore): ClockTime | null {
  try {
    const time = (store ?? window.localStorage).getItem(REMINDER_TIME_KEY);
    return time && isValidClockTime(time) ? time : null;
  } catch {
    return null;
  }
}

/** False if the browser refused to save. */
export function saveReminderTime(
  time: ClockTime | null,
  store?: KeyValueStore,
): boolean {
  try {
    (store ?? window.localStorage).setItem(REMINDER_TIME_KEY, time ?? "");
    return true;
  } catch {
    return false;
  }
}

/** Whether leave reminders are on for this device. */
export function loadLeaveReminders(store?: KeyValueStore): boolean {
  try {
    return (store ?? window.localStorage).getItem(LEAVE_REMINDERS_KEY) === "on";
  } catch {
    return false;
  }
}

/** False if the browser refused to save. */
export function saveLeaveReminders(
  on: boolean,
  store?: KeyValueStore,
): boolean {
  try {
    (store ?? window.localStorage).setItem(LEAVE_REMINDERS_KEY, on ? "on" : "");
    return true;
  } catch {
    return false;
  }
}

/** The color theme picked on this device, or Original when none is. */
export function loadTheme(store?: KeyValueStore): ThemeId {
  try {
    const theme = (store ?? window.localStorage).getItem(THEME_KEY);
    return isThemeId(theme) ? theme : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** False if the browser refused to save. */
export function saveTheme(theme: ThemeId, store?: KeyValueStore): boolean {
  try {
    (store ?? window.localStorage).setItem(THEME_KEY, theme);
    return true;
  } catch {
    return false;
  }
}

function isCategory(value: unknown): value is Category {
  return typeof value === "string" && Object.hasOwn(CATEGORY_LABELS, value);
}
