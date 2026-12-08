import { shortBuildingName } from "./buildings";
import { dateTimeIn, isTimeZone, pad2, toDateKey, weekdayOf } from "./dates";
import { createEventId } from "./schedule";
import type { ClockTime, DateKey, ScheduleEvent, WeeklyRepeat } from "./types";

export interface IcsProperty {
  name: string;
  params: Record<string, string>;
  value: string;
}

const WEEKDAY_CODES: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

/** "Economic Statistics I ECON 202 LE1" → title, course code, section. */
const UIUC_SUMMARY_PATTERN = /^(.*?)\s+([A-Z]{2,5} \d{3}[A-Z]?)\s+(\S+)$/;

/**
 * Another school's "CS 18000 - Problem Solving (Lecture)" or "COMPSCI 101":
 * a course code somewhere in the summary, read when UIUC's pattern doesn't fit.
 */
const OTHER_COURSE_CODE_PATTERN = /\b([A-Z]{2,8}) ?(\d{3,5}[A-Z]?)\b/;

/** What's left around a course code once it's taken out: " - ", ":", "|". */
const LEFTOVER_SEPARATORS = /^[\s\-–—:|·]+|[\s\-–—:|·]+$/g;

/** "Campus: Urbana-Champaign Building: Wohlers Hall Room: 141" → building, room. */
const UIUC_LOCATION_PATTERN = /Building:\s*(.+?)\s+Room:\s*(.+?)\s*$/;

/** "CRN: 37845\nCredit Hours: 3.0 …" → "37845". */
const UIUC_CRN_PATTERN = /CRN:\s*(\d+)/;

/**
 * Reads a UIUC course schedule export and returns one event per class meeting
 * pattern (for example "ECON 202 lecture, Tuesdays and Thursdays").
 */
export function parseClassSchedule(icsText: string): ScheduleEvent[] {
  return readEvents(icsText)
    .map(eventFromProperties)
    .filter((event) => event !== null);
}

/** Every VEVENT in an .ics file, as its list of properties. */
export function readEvents(icsText: string): IcsProperty[][] {
  const events: IcsProperty[][] = [];
  let current: IcsProperty[] | null = null;
  for (const line of unfoldLines(icsText)) {
    if (line === "BEGIN:VEVENT") {
      current = [];
    } else if (line === "END:VEVENT") {
      if (current) {
        events.push(current);
      }
      current = null;
    } else if (current) {
      const property = parseProperty(line);
      if (property) {
        current.push(property);
      }
    }
  }
  return events;
}

/** The value of the first property with this name, if there is one. */
export function propertyValue(
  properties: IcsProperty[],
  name: string,
): string | undefined {
  return properties.find((property) => property.name === name)?.value;
}

/** Long .ics lines are split, with each continuation starting with a space or tab. */
export function unfoldLines(icsText: string): string[] {
  const lines: string[] = [];
  for (const line of icsText.split(/\r?\n/)) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
  }
  return lines;
}

function parseProperty(line: string): IcsProperty | null {
  const colon = line.indexOf(":");
  if (colon <= 0) {
    return null;
  }
  const [name, ...paramParts] = line.slice(0, colon).split(";");
  const params: Record<string, string> = {};
  for (const part of paramParts) {
    const equals = part.indexOf("=");
    if (equals > 0) {
      params[part.slice(0, equals).toUpperCase()] = part.slice(equals + 1);
    }
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

function eventFromProperties(properties: IcsProperty[]): ScheduleEvent | null {
  const valueOf = (name: string) => propertyValue(properties, name);

  const start = parseDateTime(valueOf("DTSTART") ?? "");
  const end = parseDateTime(valueOf("DTEND") ?? "");
  const summary = unescapeText(valueOf("SUMMARY") ?? "").trim();
  // All-day entries (no clock time) are not class meetings, so they are skipped.
  if (!start?.time || !end?.time || !summary) {
    return null;
  }

  // UIUC writes DTSTART;TZID=America/Chicago, so classes stay on campus time.
  const timeZone = properties.find((property) => property.name === "DTSTART")
    ?.params.TZID;
  const event: ScheduleEvent = {
    id: createEventId(),
    source: "import",
    category: "class",
    title: summary,
    date: start.date,
    startTime: start.time,
    endTime: end.time,
    ...(isTimeZone(timeZone) ? { timeZone } : {}),
  };

  const summaryParts = UIUC_SUMMARY_PATTERN.exec(summary);
  const otherCode = OTHER_COURSE_CODE_PATTERN.exec(summary);
  if (summaryParts) {
    event.title = summaryParts[1];
    event.courseCode = summaryParts[2];
    event.section = summaryParts[3];
  } else if (otherCode) {
    // Another school's file: the code names the course, the rest is the title.
    event.courseCode = `${otherCode[1]} ${otherCode[2]}`;
    event.title =
      summary.replace(otherCode[0], "").replace(LEFTOVER_SEPARATORS, "") ||
      summary;
  }

  const location = unescapeText(valueOf("LOCATION") ?? "").trim();
  const locationParts = UIUC_LOCATION_PATTERN.exec(location);
  if (locationParts) {
    const [, building, room] = locationParts;
    event.building = building;
    event.location = `${shortBuildingName(building)} ${room}`;
  } else if (location) {
    event.location = location;
  }

  const description = unescapeText(valueOf("DESCRIPTION") ?? "");
  const crn = UIUC_CRN_PATTERN.exec(description)?.[1];
  if (crn) {
    event.crn = crn;
  }

  const rule = valueOf("RRULE");
  const repeat = rule ? parseWeeklyRule(rule, start.date) : null;
  if (repeat) {
    event.repeat = repeat;
  }
  return event;
}

/**
 * "20260826T130000" → 2026-08-26 at 13:00. Times tagged with a time zone
 * (UIUC uses America/Chicago) are kept as written, since Mark's devices are on
 * campus time. Times ending in "Z" are UTC and get converted to local time, or
 * to `timeZone` when given (the server's own clock isn't on campus time).
 */
export function parseDateTime(
  value: string,
  timeZone?: string,
): { date: DateKey; time?: ClockTime } | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}(Z)?)?$/.exec(
    value.trim(),
  );
  if (!match) {
    return null;
  }
  const [, year, month, day, hours, minutes, utc] = match;
  if (hours === undefined) {
    return { date: `${year}-${month}-${day}` };
  }
  if (utc) {
    const local = new Date(Date.UTC(+year, +month - 1, +day, +hours, +minutes));
    if (timeZone) {
      return dateTimeIn(local, timeZone);
    }
    return {
      date: toDateKey(local),
      time: `${pad2(local.getHours())}:${pad2(local.getMinutes())}`,
    };
  }
  return { date: `${year}-${month}-${day}`, time: `${hours}:${minutes}` };
}

/** Only weekly rules are supported; anything else is treated as a single meeting. */
function parseWeeklyRule(
  rule: string,
  firstDate: DateKey,
): WeeklyRepeat | null {
  const parts = new Map(
    rule.split(";").map((part) => {
      const [key, value = ""] = part.split("=");
      return [key.toUpperCase(), value] as const;
    }),
  );
  if (parts.get("FREQ") !== "WEEKLY") {
    return null;
  }

  const byDay = parts.get("BYDAY");
  const weekdays = byDay
    ? byDay
        .split(",")
        .map((code) => WEEKDAY_CODES[code.slice(-2).toUpperCase()])
        .filter((weekday) => weekday !== undefined)
    : [weekdayOf(firstDate)];

  const until = parts.get("UNTIL");
  const untilDate = until ? parseDateTime(until)?.date : undefined;
  return untilDate ? { weekdays, untilDate } : { weekdays };
}

export function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, character: string) =>
    character.toLowerCase() === "n" ? "\n" : character,
  );
}
