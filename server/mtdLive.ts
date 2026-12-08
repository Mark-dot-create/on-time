import type { BusTrip } from "../src/busTypes";
import { fromMinutes, toMinutes } from "../src/dates";
import type { ClockTime, DateKey } from "../src/types";

/**
 * Live bus times from CU-MTD (Mark's choice, 2026-12-02): within half an hour
 * of the planned bus, Getting there shows how it's running, and leave-by
 * moves with it. MTD's departures only reach about that far ahead.
 */
export const LIVE_WINDOW_MINUTES = 30;

/** MTD's API; the key goes in a header and must never reach the browser. */
const MTD_API = "https://api.mtd.dev";

/** The parts of one of MTD's departures that the app reads. */
export interface MtdDeparture {
  /** "2026-12-02T18:28:00-06:00", in Champaign's own time. */
  scheduledDeparture: string;
  estimatedDeparture: string;
  isRealTime: boolean;
  route: { gtfsRouteId: string };
}

/** "2026-12-02T18:28:00-06:00" → "18:28". MTD writes Champaign's local time. */
function clockOf(timestamp: string): ClockTime {
  return timestamp.slice(11, 16);
}

/**
 * How many minutes late the planned bus is, from MTD's departures at its stop:
 * the one on the same route at the same scheduled time, with a live estimate.
 * Null when MTD isn't tracking it.
 */
export function minutesLate(
  departures: MtdDeparture[],
  routeId: string,
  boardTime: ClockTime,
): number | null {
  const departure = departures.find(
    (candidate) =>
      candidate.isRealTime &&
      candidate.route?.gtfsRouteId === routeId &&
      clockOf(candidate.scheduledDeparture) === boardTime,
  );
  if (!departure) {
    return null;
  }
  const late =
    Date.parse(departure.estimatedDeparture) -
    Date.parse(departure.scheduledDeparture);
  return Number.isFinite(late) ? Math.round(late / 60_000) : null;
}

/**
 * The trip moved to the live time: boarding, getting off, and leave-by (so a
 * late bus means leaving later, Mark's choice) all shift by the delay.
 */
export function withLiveTime(trip: BusTrip, late: number): BusTrip {
  const shift = (time: ClockTime) => fromMinutes(toMinutes(time) + late);
  return {
    ...trip,
    boardTime: shift(trip.boardTime),
    alightTime: shift(trip.alightTime),
    leaveBy: shift(trip.leaveBy),
    live: { minutesLate: late, scheduledBoardTime: trip.boardTime },
  };
}

/** The day and minute in Champaign, where MTD's buses run. */
export function champaignNow(now: Date): { date: DateKey; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Chicago",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/**
 * Adds MTD's live time to a trip whose bus leaves within the next half hour
 * (or left a few minutes ago, in case it's late). Anything else, or any
 * trouble reaching MTD, leaves the timetable's trip as it was.
 */
export async function addLiveTime(
  trip: BusTrip,
  date: DateKey,
  now: Date,
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<BusTrip> {
  if (!apiKey || !trip.boardStopId || !trip.routeId || trip.source) {
    return trip;
  }
  const champaign = champaignNow(now);
  const minutesAway = toMinutes(trip.boardTime) - champaign.minutes;
  if (
    date !== champaign.date ||
    minutesAway > LIVE_WINDOW_MINUTES ||
    minutesAway < -10
  ) {
    return trip;
  }
  try {
    const response = await fetchFn(
      `${MTD_API}/stops/${encodeURIComponent(trip.boardStopId)}/departures`,
      {
        headers: { "X-ApiKey": apiKey },
        signal: AbortSignal.timeout(4_000),
      },
    );
    if (!response.ok) {
      return trip;
    }
    const body = (await response.json()) as { result?: MtdDeparture[] };
    const late = minutesLate(
      Array.isArray(body.result) ? body.result : [],
      trip.routeId,
      trip.boardTime,
    );
    return late === null ? trip : withLiveTime(trip, late);
  } catch {
    // The timetable's time still holds; Getting there just isn't live.
    return trip;
  }
}
