import { addDays, deviceTimeZone } from "./dates";
import { homeworkStartTime } from "./homework";
import {
  parseDateTime,
  propertyValue,
  readEvents,
  unescapeText,
  type IcsProperty,
} from "./ics";
import { createEventId } from "./schedule";
import type { ScheduleEvent } from "./types";

/** Canvas ids for assignments (and per-student due date overrides). */
const ASSIGNMENT_UID = /^event-assignment-/;

/** "MP3: Checkpoint 1 [CS 124 AL1 FA26]" → title, course part. */
const CANVAS_SUMMARY = /^(.*?)\s*\[([^\]]+)\]\s*$/;

/** "CS 124 AL1 FA26" → "CS 124"; "ECON202" → "ECON 202". */
const COURSE_CODE = /\b([A-Z]{2,5}) ?(\d{3})\b/;

/**
 * Reads the assignments out of a Canvas calendar feed. Course calendar events
 * (review sessions, office hours) are left out. Due times come out in this
 * device's time, or in `timeZone` when the server is the one reading the feed.
 */
export function parseCanvasHomework(
  icsText: string,
  timeZone?: string,
): ScheduleEvent[] {
  return readEvents(icsText)
    .map((properties) => homeworkFromProperties(properties, timeZone))
    .filter((event) => event !== null);
}

function homeworkFromProperties(
  properties: IcsProperty[],
  timeZone?: string,
): ScheduleEvent | null {
  const uid = propertyValue(properties, "UID") ?? "";
  const due = parseDateTime(
    propertyValue(properties, "DTSTART") ?? "",
    timeZone,
  );
  const summary = unescapeText(
    propertyValue(properties, "SUMMARY") ?? "",
  ).trim();
  if (!ASSIGNMENT_UID.test(uid) || !due || !summary) {
    return null;
  }

  // Canvas lists work due at 11:59 pm as all-day. Work due at midnight shows
  // as 23:59 the night before, so a deadline never looks later than it is.
  let date = due.date;
  let dueTime = due.time ?? "23:59";
  if (dueTime === "00:00") {
    date = addDays(date, -1);
    dueTime = "23:59";
  }

  const [, title = summary, course = ""] = CANVAS_SUMMARY.exec(summary) ?? [];
  const event: ScheduleEvent = {
    id: createEventId(),
    source: "canvas",
    category: "homework",
    title,
    uid,
    date,
    startTime: homeworkStartTime(dueTime),
    endTime: dueTime,
    timeZone: timeZone ?? deviceTimeZone(),
  };
  if (course) {
    event.courseName = course;
  }
  const code = COURSE_CODE.exec(course);
  if (code) {
    event.courseCode = `${code[1]} ${code[2]}`;
  }
  const url = propertyValue(properties, "URL");
  if (url?.startsWith("https://")) {
    event.url = url;
  }
  return event;
}

/**
 * Swaps in freshly fetched homework. Old Canvas items are dropped, anything
 * Mark checked off stays checked off, and everything else is kept.
 */
export function replaceCanvasHomework(
  events: ScheduleEvent[],
  homework: ScheduleEvent[],
): ScheduleEvent[] {
  const doneUids = new Set(
    events
      .filter((event) => event.source === "canvas" && event.done)
      .map((event) => event.uid),
  );
  return [
    ...events.filter((event) => event.source !== "canvas"),
    ...homework.map((item) =>
      doneUids.has(item.uid) ? { ...item, done: true } : item,
    ),
  ];
}

/**
 * Checks that a pasted link is a Canvas calendar feed and returns it as https,
 * or null. Only these links are fetched, so the server can't be used to load
 * other websites.
 */
export function normalizeCanvasFeedUrl(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim().replace(/^webcal:\/\//i, "https://"));
  } catch {
    return null;
  }
  const isCanvasHost =
    url.hostname === "canvas.illinois.edu" ||
    url.hostname.endsWith(".instructure.com");
  const isFeedPath = /^\/feeds\/calendars\/[\w.-]+\.ics$/.test(url.pathname);
  const isPlain = !url.username && !url.password && !url.port;
  return url.protocol === "https:" && isCanvasHost && isFeedPath && isPlain
    ? url.href
    : null;
}
