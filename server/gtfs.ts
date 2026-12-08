import { addDays, weekdayOf } from "../src/dates";
import type { DateKey, LatLng } from "../src/types";

/**
 * The parts of MTD's GTFS timetable the bus planner needs. GTFS is the standard
 * format transit agencies publish schedules in: a zip of CSV files.
 */
export interface Timetable {
  /** First and last day the timetable covers, "YYYY-MM-DD". */
  firstDate: DateKey;
  lastDate: DateKey;
  stops: Map<string, BusStop>;
  trips: Map<string, Trip>;
  /** For each stop, every trip that calls there and at which position. */
  callsAtStop: Map<string, { tripId: string; index: number }[]>;
  /** For each service day pattern, the dates it runs on. */
  datesByService: Map<string, Set<DateKey>>;
}

export interface BusStop {
  id: string;
  /** "Green & Sixth (SW Corner)" */
  name: string;
  location: LatLng;
}

export interface Trip {
  id: string;
  serviceId: string;
  /** "5 Green" */
  route: string;
  /** MTD's id for the route, e.g. "GREEN"; live departures name routes by it. */
  routeId: string;
  routeColor: string;
  stopIds: string[];
  /** Minutes after midnight; can pass 1440 for buses after midnight. */
  arrivals: number[];
  departures: number[];
}

/** Reads a CSV file into one object per row, keyed by the header names. */
export function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
  const [header, ...rows] = lines.map(splitCsvLine);
  return rows.map((cells) =>
    Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ""])),
  );
}

/** Splits one CSV line, keeping commas inside "quoted, fields" together. */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }
  cells.push(cell);
  return cells;
}

/** "07:05:30" → 425 (minutes after midnight, seconds dropped); "24:10:00" → 1450. */
export function gtfsTimeToMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** "20261022" → "2026-10-22" */
function gtfsDateToKey(date: string): DateKey {
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
}

const WEEKDAY_COLUMNS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

/** Builds the timetable from the text of the GTFS files, keyed by file name. */
export function buildTimetable(files: Record<string, string>): Timetable {
  const read = (name: string) => parseCsv(files[name] ?? "");

  const stops = new Map<string, BusStop>();
  for (const row of read("stops.txt")) {
    const latitude = Number(row.stop_lat);
    const longitude = Number(row.stop_lon);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      stops.set(row.stop_id, {
        id: row.stop_id,
        name: row.stop_name,
        location: { latitude, longitude },
      });
    }
  }

  const routes = new Map(
    read("routes.txt").map((row) => [
      row.route_id,
      {
        name: `${row.route_short_name} ${row.route_long_name}`.trim(),
        color: row.route_color || "1f2a3d",
      },
    ]),
  );

  const trips = new Map<string, Trip>();
  for (const row of read("trips.txt")) {
    const route = routes.get(row.route_id);
    trips.set(row.trip_id, {
      id: row.trip_id,
      serviceId: row.service_id,
      route: route?.name ?? row.route_id,
      routeId: row.route_id,
      routeColor: route?.color ?? "1f2a3d",
      stopIds: [],
      arrivals: [],
      departures: [],
    });
  }

  const stopTimes = read("stop_times.txt").sort(
    (a, b) =>
      a.trip_id.localeCompare(b.trip_id) ||
      Number(a.stop_sequence) - Number(b.stop_sequence),
  );
  for (const row of stopTimes) {
    const trip = trips.get(row.trip_id);
    if (trip) {
      trip.stopIds.push(row.stop_id);
      trip.arrivals.push(gtfsTimeToMinutes(row.arrival_time));
      trip.departures.push(gtfsTimeToMinutes(row.departure_time));
    }
  }

  const callsAtStop = new Map<string, { tripId: string; index: number }[]>();
  for (const trip of trips.values()) {
    trip.stopIds.forEach((stopId, index) => {
      const calls = callsAtStop.get(stopId) ?? [];
      calls.push({ tripId: trip.id, index });
      callsAtStop.set(stopId, calls);
    });
  }

  const { datesByService, firstDate, lastDate } = readServiceDates(
    read("calendar.txt"),
    read("calendar_dates.txt"),
  );
  return { firstDate, lastDate, stops, trips, callsAtStop, datesByService };
}

/**
 * Works out which dates each service runs on: the weekly pattern in
 * calendar.txt, plus the added (1) and removed (2) days in calendar_dates.txt.
 */
function readServiceDates(
  calendar: Record<string, string>[],
  exceptions: Record<string, string>[],
) {
  const datesByService = new Map<string, Set<DateKey>>();
  const datesFor = (serviceId: string) => {
    const dates = datesByService.get(serviceId) ?? new Set<DateKey>();
    datesByService.set(serviceId, dates);
    return dates;
  };
  let firstDate = "9999-12-31";
  let lastDate = "0000-01-01";

  for (const row of calendar) {
    const start = gtfsDateToKey(row.start_date);
    const end = gtfsDateToKey(row.end_date);
    firstDate = start < firstDate ? start : firstDate;
    lastDate = end > lastDate ? end : lastDate;
    for (let day = start; day <= end; day = addDays(day, 1)) {
      if (row[WEEKDAY_COLUMNS[weekdayOf(day)]] === "1") {
        datesFor(row.service_id).add(day);
      }
    }
  }
  for (const row of exceptions) {
    const date = gtfsDateToKey(row.date);
    firstDate = date < firstDate ? date : firstDate;
    lastDate = date > lastDate ? date : lastDate;
    if (row.exception_type === "1") {
      datesFor(row.service_id).add(date);
    } else if (row.exception_type === "2") {
      datesFor(row.service_id).delete(date);
    }
  }
  return { datesByService, firstDate, lastDate };
}
