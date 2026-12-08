/** A calendar day written as "YYYY-MM-DD", always in the device's local time. */
export type DateKey = string;

/** A clock time written as "HH:MM" on a 24-hour clock, e.g. "14:00". */
export type ClockTime = string;

/** A point on the map. */
export interface LatLng {
  latitude: number;
  longitude: number;
}

/** Mark's apartment, where trips start when they are not coming from a class. */
export interface Home {
  /** Empty when not set. */
  address: string;
  /** Where the address is on the map; missing until it has been looked up. */
  location?: LatLng;
  /**
   * The apartment's time zone, e.g. "America/Chicago". Events saved before
   * each kept its own time zone were made at home, so they're on this one.
   * Missing for an apartment saved before it was kept.
   */
  timeZone?: string;
}

/** A class building found on the map by its name, near the apartment. */
export interface FoundPlace {
  location: LatLng;
  /** A short street address, e.g. "305 North University Street, West Lafayette, Indiana". */
  address: string;
}

/**
 * Class buildings the app doesn't know, looked up on the map so walking times
 * work at any school (Mark's choice). Keyed by the building's name in lower
 * case; null means the map didn't find it. They belong to the apartment's area
 * in `near` ("40.4,-86.9"), and a move to another area starts over.
 */
export interface PlaceBook {
  near: string;
  found: Record<string, FoundPlace | null>;
}

/** Mark's Canvas calendar link and when homework was last fetched from it. */
export interface CanvasSettings {
  /** Empty when Canvas isn't connected. Works like a password. */
  feedUrl: string;
  /** When homework was last fetched, as an ISO timestamp. */
  lastSynced?: string;
}

export type Category =
  "class" | "homework" | "work" | "exam" | "meeting" | "personal";

/**
 * Categories Mark can pick when adding or editing an event, imported classes
 * included. Homework only comes from Canvas.
 */
export const MANUAL_CATEGORIES: readonly Category[] = [
  "class",
  "work",
  "exam",
  "meeting",
  "personal",
];

export const CATEGORY_LABELS: Record<Category, string> = {
  class: "Class",
  homework: "Homework",
  work: "Work",
  exam: "Exam",
  meeting: "Meeting",
  personal: "Personal",
};

export interface WeeklyRepeat {
  /** Days of the week it happens on, 0 = Sunday … 6 = Saturday (same as Date.getDay()). */
  weekdays: number[];
  /** Last day it can happen on. Missing means it repeats with no end. */
  untilDate?: DateKey;
}

/** The parts of an event Mark can change from the edit form. */
export interface EditableFields {
  title: string;
  category: Category;
  startTime: ClockTime;
  endTime: ClockTime;
  /** Empty means no location. */
  location: string;
  /**
   * How many minutes before the start a notification comes, or null for none.
   * Null is kept in a day's changes, so one day can drop the weekly reminder.
   */
  reminderMinutes: number | null;
}

/** Changes to one day of a repeating event. Only the fields that differ are set. */
export interface DayChanges extends Partial<EditableFields> {
  /**
   * Canceled that day: it still shows, crossed out. Saved as "skipped", the
   * name it had first.
   */
  skipped?: boolean;
  /** Deleted from that one day, so it doesn't show that day. */
  deleted?: boolean;
}

export interface ScheduleEvent {
  id: string;
  /**
   * "import" events came from the UIUC .ics and "canvas" ones from Mark's
   * Canvas calendar; both are replaced whenever they are fetched again.
   */
  source: "import" | "manual" | "canvas";
  category: Category;
  title: string;
  /** For classes, e.g. "ECON 202". */
  courseCode?: string;
  /** For Canvas homework, the course as Canvas names it, e.g. "ECON 202 LEC FA26". */
  courseName?: string;
  /** For classes, e.g. "LE1". */
  section?: string;
  /** For classes, UIUC's section number. It is the same in every export. */
  crn?: string;
  /** For Canvas homework, Canvas's id for the assignment ("event-assignment-123"). */
  uid?: string;
  /** For Canvas homework, a link to it in Canvas. */
  url?: string;
  /** For homework, whether Mark checked it off. */
  done?: boolean;
  /** What to show for where it is, e.g. "Wohlers Hall 141". */
  location?: string;
  /** For classes, the building name alone; walking time will use it. */
  building?: string;
  /** For Mark's own events, minutes before the start to remind; missing means none. */
  reminderMinutes?: number;
  /** The first (or only) day it happens. */
  date: DateKey;
  startTime: ClockTime;
  endTime: ClockTime;
  /**
   * The time zone its date and times are in, e.g. "America/Chicago" for a
   * class or "Asia/Shanghai" for a dinner added in China, so it happens at the
   * same moment wherever the phone is. Missing only on events saved before
   * time zones were kept, which are on the apartment's time (see eventTimeZone).
   */
  timeZone?: string;
  repeat?: WeeklyRepeat;
  /**
   * Every-week changes Mark made to an imported class. They are kept apart
   * from UIUC's data so a re-import can bring them along.
   */
  edits?: Partial<EditableFields>;
  /** Changes to single days, keyed by the day. */
  dayChanges?: Record<DateKey, DayChanges>;
}
