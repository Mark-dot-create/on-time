import type { BusAnswer, BusQuery, BusTrip } from "../src/busTypes";
import { fromMinutes, toMinutes } from "../src/dates";
import type { LatLng } from "../src/types";
import { gridDistanceMeters, walkingMinutes } from "../src/walking";
import type { BusStop, Timetable } from "./gtfs";

/** Stops farther than this (about a 7-minute walk) are not worth walking to. */
const MAX_WALK_TO_STOP_METERS = 550;

/** Be at the stop this many minutes before the bus is due. */
const MINUTES_EARLY_AT_STOP = 2;

/**
 * Finds the latest direct bus (no transfers) that gets Mark from `from` to `to`
 * by `arriveBy`, counting the walks to and from the stops.
 */
export function planBusTrip(timetable: Timetable, query: BusQuery): BusAnswer {
  const originStops = stopsNear(timetable, query.from);
  const destinationStops = new Map(
    stopsNear(timetable, query.to).map((near) => [near.stop.id, near]),
  );
  if (originStops.length === 0 || destinationStops.size === 0) {
    return { status: "not-covered" };
  }
  if (query.date < timetable.firstDate || query.date > timetable.lastDate) {
    return { status: "no-schedule" };
  }
  const arriveBy = toMinutes(query.arriveBy);

  let best: BusTrip | null = null;
  let bestLeave = -Infinity;
  for (const origin of originStops) {
    for (const call of timetable.callsAtStop.get(origin.stop.id) ?? []) {
      const trip = timetable.trips.get(call.tripId)!;
      if (!timetable.datesByService.get(trip.serviceId)?.has(query.date)) {
        continue;
      }
      const boardTime = trip.departures[call.index];
      const leave = boardTime - origin.walkMinutes - MINUTES_EARLY_AT_STOP;
      for (let i = call.index + 1; i < trip.stopIds.length; i++) {
        const destination = destinationStops.get(trip.stopIds[i]);
        if (!destination) {
          continue;
        }
        const atDoor = trip.arrivals[i] + destination.walkMinutes;
        const doorToDoor = atDoor - leave;
        const better =
          leave > bestLeave ||
          (leave === bestLeave && best && doorToDoor < best.doorToDoorMinutes);
        if (atDoor <= arriveBy && better) {
          bestLeave = leave;
          best = {
            route: trip.route,
            routeColor: trip.routeColor,
            boardStop: origin.stop.name,
            boardTime: fromMinutes(boardTime),
            alightStop: destination.stop.name,
            alightTime: fromMinutes(trip.arrivals[i]),
            walkToStopMinutes: origin.walkMinutes,
            walkFromStopMinutes: destination.walkMinutes,
            leaveBy: fromMinutes(leave),
            doorToDoorMinutes: doorToDoor,
            boardStopId: origin.stop.id,
            routeId: trip.routeId,
          };
        }
      }
    }
  }
  return best ? { status: "found", trip: best } : { status: "none" };
}

interface NearbyStop {
  stop: BusStop;
  walkMinutes: number;
}

function stopsNear(timetable: Timetable, place: LatLng): NearbyStop[] {
  const near: NearbyStop[] = [];
  for (const stop of timetable.stops.values()) {
    if (
      timetable.callsAtStop.has(stop.id) &&
      gridDistanceMeters(place, stop.location) <= MAX_WALK_TO_STOP_METERS
    ) {
      near.push({ stop, walkMinutes: walkingMinutes(place, stop.location) });
    }
  }
  return near;
}
