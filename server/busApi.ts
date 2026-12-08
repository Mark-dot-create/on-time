import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { strFromU8, unzipSync } from "fflate";
import type { BusAnswer, BusQuery } from "../src/busTypes";
import { isTimeZone, isValidClockTime, isValidDateKey } from "../src/dates";
import type { LatLng } from "../src/types";
import { planBusTrip } from "./busPlanner";
import { needsGoogle, planGoogleBus } from "./googleTransit";
import { buildTimetable, type Timetable } from "./gtfs";
import { addLiveTime } from "./mtdLive";

/** MTD's public timetable (https://mtd.dev/gtfs.zip). `npm run update-bus-data` refreshes it. */
const GTFS_ZIP = new URL("./data/mtd-gtfs.zip", import.meta.url);

const GTFS_FILES = [
  "stops.txt",
  "routes.txt",
  "trips.txt",
  "stop_times.txt",
  "calendar.txt",
  "calendar_dates.txt",
];

/** The continental US and nearby; anything outside is a bad request. */
const AREA = { south: 18, north: 72, west: -170, east: -60 };

let timetable: Timetable | undefined;

/** Reads the timetable once (about a second) and keeps it in memory. */
export function loadTimetable(): Timetable {
  if (!timetable) {
    const files = unzipSync(readFileSync(GTFS_ZIP), {
      filter: (file) => GTFS_FILES.includes(file.name),
    });
    timetable = buildTimetable(
      Object.fromEntries(
        Object.entries(files).map(([name, data]) => [name, strFromU8(data)]),
      ),
    );
  }
  return timetable;
}

/**
 * Turns `?fromLat=…&fromLng=…&toLat=…&toLng=…&date=…&arriveBy=…&timeZone=…`
 * into a query, or null if anything is off. A time zone that doesn't exist is
 * left out.
 */
export function parseBusQuery(params: URLSearchParams): BusQuery | null {
  const from = readPoint(params, "from");
  const to = readPoint(params, "to");
  const date = params.get("date") ?? "";
  const arriveBy = params.get("arriveBy") ?? "";
  if (!from || !to || !isValidDateKey(date) || !isValidClockTime(arriveBy)) {
    return null;
  }
  const timeZone = params.get("timeZone") ?? "";
  return isTimeZone(timeZone)
    ? { from, to, date, arriveBy, timeZone }
    : { from, to, date, arriveBy };
}

/**
 * The bus for a trip: MTD's timetable in Champaign-Urbana, and Google where
 * MTD can't say (another town, or a day MTD hasn't published), when the
 * server has a Google key. With `live`, an MTD bus leaving within half an
 * hour gets MTD's live time (Getting there asks for it; Today doesn't).
 */
export async function planBus(
  query: BusQuery,
  live = false,
): Promise<BusAnswer> {
  const fromMtd = planBusTrip(loadTimetable(), query);
  const googleKey = process.env.GOOGLE_ROUTES_API_KEY ?? "";
  if (needsGoogle(fromMtd) && googleKey) {
    return planGoogleBus(query, googleKey);
  }
  if (live && fromMtd.status === "found") {
    const trip = await addLiveTime(
      fromMtd.trip,
      query.date,
      new Date(),
      process.env.MTD_API_KEY ?? "",
    );
    return { status: "found", trip };
  }
  return fromMtd;
}

function readPoint(params: URLSearchParams, prefix: string): LatLng | null {
  const latitude = Number(params.get(`${prefix}Lat`));
  const longitude = Number(params.get(`${prefix}Lng`));
  const inArea =
    latitude >= AREA.south &&
    latitude <= AREA.north &&
    longitude >= AREA.west &&
    longitude <= AREA.east;
  return inArea ? { latitude, longitude } : null;
}

/** Handles GET /api/bus-trip. */
export async function handleBusTripRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const params = new URL(request.url ?? "", "http://localhost").searchParams;
  const query = parseBusQuery(params);
  response.setHeader("Content-Type", "application/json");
  if (!query) {
    response.statusCode = 400;
    response.end(JSON.stringify({ error: "Bad bus trip request" }));
    return;
  }
  try {
    response.end(
      JSON.stringify(await planBus(query, params.get("live") === "1")),
    );
  } catch {
    // Not logged in detail: the trip's two ends are near someone's home.
    console.error("Bus trip planning failed");
    response.statusCode = 502;
    response.end(JSON.stringify({ error: "Bus trip planning failed" }));
  }
}
