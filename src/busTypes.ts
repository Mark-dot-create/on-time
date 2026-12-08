import type { ClockTime, DateKey, LatLng } from "./types";

/** What the app asks the bus server: get from here to there by a given time. */
export interface BusQuery {
  from: LatLng;
  to: LatLng;
  date: DateKey;
  /** When to be at the destination door (already a few minutes before class). */
  arriveBy: ClockTime;
  /** The time zone the date and time are in, e.g. "America/Chicago"; Google needs it. */
  timeZone?: string;
}

/** One direct bus ride, door to door. */
export interface BusTrip {
  /** "5 Green" */
  route: string;
  /** Hex color without "#", e.g. "008063". */
  routeColor: string;
  boardStop: string;
  boardTime: ClockTime;
  alightStop: string;
  alightTime: ClockTime;
  walkToStopMinutes: number;
  walkFromStopMinutes: number;
  /** When to leave the door to catch the bus with a couple of minutes to spare. */
  leaveBy: ClockTime;
  doorToDoorMinutes: number;
  /**
   * "google" for a trip from Google Maps, where MTD's timetable can't say.
   * It's shown with Google's credit and never kept.
   */
  source?: "google";
  /** For MTD trips, the boarding stop and route, so the live time can be found. */
  boardStopId?: string;
  routeId?: string;
  /**
   * MTD's live estimate, once the bus is within half an hour. The trip's
   * times (and leave-by, Mark's choice) are then already moved to match it.
   */
  live?: BusLive;
}

/** How the bus is running, from MTD's live departures. */
export interface BusLive {
  /** Minutes behind the timetable: 0 on time, negative when early. */
  minutesLate: number;
  /** When the timetable has the bus at the stop, e.g. "10:48". */
  scheduledBoardTime: ClockTime;
}

export type BusAnswer =
  | { status: "found"; trip: BusTrip }
  /** No direct bus near both ends gets there in time. */
  | { status: "none" }
  /** The date is outside the timetable MTD has published. */
  | { status: "no-schedule" }
  /** MTD has no stop near one end of the trip: it's outside Champaign-Urbana. */
  | { status: "not-covered" };
