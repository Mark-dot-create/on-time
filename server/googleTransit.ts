import type { BusAnswer, BusQuery, BusTrip } from "../src/busTypes";
import { dateTimeIn, fromMinutes, instantIn, toMinutes } from "../src/dates";

/**
 * Google's Routes API, for bus trips MTD's timetable can't answer (Mark's
 * choice, so bus times work at any school). Each answer is used right away
 * and never kept: Google's terms allow storing only what they say. Google
 * bills past 10,000 requests a month, so the key's daily quota is capped in
 * Google Cloud.
 */
const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";

/** Only what the bus line needs. Google requires a list, and bills by what's on it. */
const FIELD_MASK =
  "routes.legs.steps.staticDuration,routes.legs.steps.transitDetails";

/** Be at the stop this many minutes before the bus is due, the same as with MTD. */
const MINUTES_EARLY_AT_STOP = 2;

const TIMEOUT_MS = 10_000;

/** A language tag in front of a stop's name: "[en] Russell St & 4th St". */
const LANGUAGE_TAG = /^\[[a-z]{2,3}\]\s*/i;
/** The agency's stop code after a stop's name: "… on MD Blvd: BUS271", "…; BUS810". */
const STOP_CODE = /\s*[:;]\s*[A-Z]*\d+\s*$/;

/**
 * A stop's name without what Google passes along from the bus agency's own
 * data: "[en] Russell St & 4th St (SE Corner); BUS810" → "Russell St & 4th St
 * (SE Corner)".
 */
export function cleanStopName(name: string): string {
  return name.replace(LANGUAGE_TAG, "").replace(STOP_CODE, "").trim() || name;
}

/** Used when a query doesn't say its time zone. */
const DEFAULT_TIME_ZONE = "America/Chicago";

/** Whether Google should be asked: MTD can't say for that place or that day. */
export function needsGoogle(answer: BusAnswer): boolean {
  return answer.status === "not-covered" || answer.status === "no-schedule";
}

/** Asks Google for a bus that arrives by the query's time. Throws when Google can't be reached or refuses. */
export async function planGoogleBus(
  query: BusQuery,
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<BusAnswer> {
  const timeZone = query.timeZone ?? DEFAULT_TIME_ZONE;
  const response = await fetchFn(ROUTES_URL, {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": FIELD_MASK,
    },
    body: JSON.stringify({
      origin: { location: { latLng: query.from } },
      destination: { location: { latLng: query.to } },
      travelMode: "TRANSIT",
      arrivalTime: instantIn(
        query.date,
        query.arriveBy,
        timeZone,
      ).toISOString(),
      transitPreferences: { allowedTravelModes: ["BUS"] },
    }),
  });
  if (!response.ok) {
    throw new Error(`Google answered ${response.status}`);
  }
  return busAnswerFromGoogle(await response.json(), timeZone);
}

interface GoogleStep {
  staticDuration?: string;
  transitDetails?: {
    stopDetails?: {
      departureStop?: { name?: string };
      arrivalStop?: { name?: string };
      departureTime?: string;
      arrivalTime?: string;
    };
    transitLine?: { name?: string; nameShort?: string; color?: string };
  };
}

/**
 * Turns Google's first route into the same kind of bus line MTD's planner
 * gives: board the first bus, get off the last one, and leave the door in
 * time to walk to the stop with two minutes to spare. A route with no bus in
 * it (walking is best) counts as no bus.
 */
export function busAnswerFromGoogle(
  body: unknown,
  timeZone: string,
): BusAnswer {
  const route = (body as { routes?: { legs?: { steps?: GoogleStep[] }[] }[] })
    ?.routes?.[0];
  const steps = route?.legs?.flatMap((leg) => leg.steps ?? []) ?? [];
  const rides = steps.flatMap((step, index) => {
    const stops = step.transitDetails?.stopDetails;
    return stops?.departureTime && stops.arrivalTime
      ? [{ index, stops, line: step.transitDetails?.transitLine ?? {} }]
      : [];
  });
  if (rides.length === 0) {
    return { status: "none" };
  }
  const first = rides[0];
  const last = rides[rides.length - 1];
  const walkMinutes = (walk: GoogleStep[]) =>
    Math.ceil(
      walk.reduce(
        (seconds, step) =>
          seconds + (parseFloat(step.staticDuration ?? "") || 0),
        0,
      ) / 60,
    );
  const walkToStopMinutes = walkMinutes(steps.slice(0, first.index));
  const walkFromStopMinutes = walkMinutes(steps.slice(last.index + 1));
  const localMinutes = (moment: string) =>
    toMinutes(dateTimeIn(new Date(moment), timeZone).time);
  const board = localMinutes(first.stops.departureTime!);
  const alight = localMinutes(last.stops.arrivalTime!);
  const leave = board - walkToStopMinutes - MINUTES_EARLY_AT_STOP;
  // Leaving before midnight for a class after it isn't a trip worth showing.
  if (leave < 0 || alight < board) {
    return { status: "none" };
  }
  const trip: BusTrip = {
    route: rides
      .map(({ line }) => line.nameShort || line.name || "Bus")
      .join(" → "),
    routeColor: (first.line.color ?? "#6B7280").replace("#", ""),
    boardStop: cleanStopName(first.stops.departureStop?.name ?? "the stop"),
    boardTime: fromMinutes(board),
    alightStop: cleanStopName(last.stops.arrivalStop?.name ?? "the stop"),
    alightTime: fromMinutes(alight),
    walkToStopMinutes,
    walkFromStopMinutes,
    leaveBy: fromMinutes(leave),
    doorToDoorMinutes: alight + walkFromStopMinutes - leave,
    source: "google",
  };
  return { status: "found", trip };
}
