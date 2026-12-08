import { describe, expect, it } from "vitest";
import type { BusQuery } from "../src/busTypes";
import { planBusTrip } from "./busPlanner";
import { buildTimetable, gtfsTimeToMinutes, parseCsv } from "./gtfs";

/** Home and class sit exactly on a stop, so each walk to or from a stop is 1 minute. */
const home = { latitude: 40.1105, longitude: -88.231 };
const classroom = { latitude: 40.104, longitude: -88.2295 };

/** A tiny made-up timetable: one route, weekday and Saturday service. */
const timetable = buildTimetable({
  "stops.txt": `stop_id,stop_name,stop_lat,stop_lon
HOME:1,Green & Sixth (SW Corner),40.1105,-88.231
CLASS:1,Sixth & Gregory (SE Corner),40.104,-88.2295
FAR:1,"Far Away, Savoy",40.05,-88.25`,
  "routes.txt": `route_id,route_short_name,route_long_name,route_color
GREEN,5,Green,008063`,
  "trips.txt": `route_id,service_id,trip_id
GREEN,WEEKDAY,early
GREEN,WEEKDAY,late
GREEN,WEEKDAY,wrong-way
GREEN,SATURDAY,saturday`,
  "stop_times.txt": `trip_id,arrival_time,departure_time,stop_id,stop_sequence
early,10:30:00,10:30:00,HOME:1,1
early,10:40:00,10:40:00,CLASS:1,2
late,10:45:00,10:45:00,HOME:1,1
late,10:55:00,10:55:00,CLASS:1,2
wrong-way,10:50:00,10:50:00,CLASS:1,1
wrong-way,10:52:00,10:52:00,HOME:1,2
saturday,10:40:00,10:40:00,HOME:1,1
saturday,10:50:00,10:50:00,CLASS:1,2`,
  "calendar.txt": `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date
WEEKDAY,1,1,1,1,1,0,0,20260809,20261219
SATURDAY,0,0,0,0,0,1,0,20260809,20261219`,
  "calendar_dates.txt": `service_id,date,exception_type
WEEKDAY,20261126,2`,
});

function query(date: string, arriveBy: string): BusQuery {
  return { from: home, to: classroom, date, arriveBy };
}

describe("planBusTrip", () => {
  it("picks the latest bus that still gets there in time", () => {
    // The 10:45 bus reaches the door at 10:56, one minute too late.
    expect(planBusTrip(timetable, query("2026-10-22", "10:55"))).toEqual({
      status: "found",
      trip: {
        route: "5 Green",
        routeColor: "008063",
        boardStop: "Green & Sixth (SW Corner)",
        boardTime: "10:30",
        alightStop: "Sixth & Gregory (SE Corner)",
        alightTime: "10:40",
        walkToStopMinutes: 1,
        walkFromStopMinutes: 1,
        leaveBy: "10:27",
        doorToDoorMinutes: 14,
        boardStopId: "HOME:1",
        routeId: "GREEN",
      },
    });
    expect(planBusTrip(timetable, query("2026-10-22", "11:00"))).toMatchObject({
      status: "found",
      trip: { boardTime: "10:45", leaveBy: "10:42" },
    });
  });

  it("ignores buses going the other way", () => {
    // "wrong-way" calls at the class stop before the home stop.
    expect(planBusTrip(timetable, query("2026-10-22", "10:53"))).toMatchObject({
      trip: { boardTime: "10:30" },
    });
  });

  it("only uses buses that run on that day", () => {
    // Saturday Oct 24 has only the Saturday bus.
    expect(planBusTrip(timetable, query("2026-10-24", "11:00"))).toMatchObject({
      trip: { boardTime: "10:40" },
    });
    // Thanksgiving: weekday service is removed.
    expect(planBusTrip(timetable, query("2026-11-26", "11:00"))).toEqual({
      status: "none",
    });
  });

  it("says when no bus gets there in time", () => {
    expect(planBusTrip(timetable, query("2026-10-22", "10:00"))).toEqual({
      status: "none",
    });
  });

  it("says when one end of the trip has no MTD stop nearby, as at another school", () => {
    const purdue = { latitude: 40.4277, longitude: -86.9168 };
    expect(
      planBusTrip(timetable, { ...query("2026-11-17", "11:00"), to: purdue }),
    ).toEqual({ status: "not-covered" });
  });

  it("says when the date is outside MTD's published timetable", () => {
    expect(planBusTrip(timetable, query("2027-01-20", "11:00"))).toEqual({
      status: "no-schedule",
    });
  });
});

describe("reading GTFS files", () => {
  it("keeps commas inside quoted fields", () => {
    expect(parseCsv('id,name\nFAR:1,"Far Away, Savoy"')).toEqual([
      { id: "FAR:1", name: "Far Away, Savoy" },
    ]);
  });

  it("reads times after midnight as more than 24 hours", () => {
    expect(gtfsTimeToMinutes("07:05:30")).toBe(425);
    expect(gtfsTimeToMinutes("24:10:00")).toBe(1450);
  });

  it("works out the dates a service runs from the weekly pattern and exceptions", () => {
    const weekday = timetable.datesByService.get("WEEKDAY")!;
    expect(weekday.has("2026-10-22")).toBe(true); // Thursday
    expect(weekday.has("2026-10-24")).toBe(false); // Saturday
    expect(weekday.has("2026-11-26")).toBe(false); // removed
    expect(timetable.firstDate).toBe("2026-08-09");
    expect(timetable.lastDate).toBe("2026-12-19");
  });
});
