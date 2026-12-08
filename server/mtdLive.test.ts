import { describe, expect, it, vi } from "vitest";
import type { BusTrip } from "../src/busTypes";
import {
  addLiveTime,
  champaignNow,
  minutesLate,
  withLiveTime,
  type MtdDeparture,
} from "./mtdLive";

/** The 13 Silver from Illini Union at 10:48, planned from the timetable. */
const trip: BusTrip = {
  route: "13 Silver",
  routeColor: "cccccc",
  boardStop: "Illini Union (Island Shelter)",
  boardTime: "10:48",
  alightStop: "Wright & Daniel (NE Corner)",
  alightTime: "10:53",
  walkToStopMinutes: 4,
  walkFromStopMinutes: 2,
  leaveBy: "10:42",
  doorToDoorMinutes: 13,
  boardStopId: "IU:9",
  routeId: "SILVER",
};

function departure(
  routeId: string,
  scheduled: string,
  estimated: string,
  isRealTime = true,
): MtdDeparture {
  return {
    scheduledDeparture: `2026-12-03T${scheduled}-06:00`,
    estimatedDeparture: `2026-12-03T${estimated}-06:00`,
    isRealTime,
    route: { gtfsRouteId: routeId },
  };
}

/** 10:30 on Thursday Dec 3 in Champaign (16:30 UTC). */
const now = new Date("2026-12-03T16:30:00Z");

describe("minutesLate", () => {
  const departures = [
    departure("GREEN", "10:48:00", "10:55:00"),
    departure("SILVER", "10:38:00", "10:39:00"),
    departure("SILVER", "10:48:00", "10:52:24"),
  ];

  it("finds the planned bus by route and scheduled time", () => {
    expect(minutesLate(departures, "SILVER", "10:48")).toBe(4);
  });

  it("says on time, early, or not tracked", () => {
    expect(
      minutesLate(
        [departure("SILVER", "10:48:00", "10:48:20")],
        "SILVER",
        "10:48",
      ),
    ).toBe(0);
    expect(
      minutesLate(
        [departure("SILVER", "10:48:00", "10:47:00")],
        "SILVER",
        "10:48",
      ),
    ).toBe(-1);
    expect(
      minutesLate(
        [departure("SILVER", "10:48:00", "10:52:00", false)],
        "SILVER",
        "10:48",
      ),
    ).toBeNull();
    expect(minutesLate(departures, "SILVER", "11:08")).toBeNull();
  });
});

describe("withLiveTime", () => {
  it("moves boarding, getting off, and leave-by with the delay (Mark's choice)", () => {
    expect(withLiveTime(trip, 4)).toMatchObject({
      boardTime: "10:52",
      alightTime: "10:57",
      leaveBy: "10:46",
      live: { minutesLate: 4, scheduledBoardTime: "10:48" },
    });
  });
});

describe("champaignNow", () => {
  it("reads the day and minute in Champaign", () => {
    expect(champaignNow(now)).toEqual({ date: "2026-12-03", minutes: 630 });
  });
});

describe("addLiveTime", () => {
  const answering = (departures: MtdDeparture[]) =>
    vi.fn(async () => Response.json({ result: departures, error: null }));

  it("asks MTD about the bus's stop, with the key in a header", async () => {
    const fetchFn = answering([departure("SILVER", "10:48:00", "10:52:00")]);
    const live = await addLiveTime(trip, "2026-12-03", now, "key", fetchFn);
    expect(live.live).toEqual({ minutesLate: 4, scheduledBoardTime: "10:48" });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.mtd.dev/stops/IU%3A9/departures");
    expect(init.headers).toEqual({ "X-ApiKey": "key" });
  });

  it("doesn't ask when the bus is more than half an hour away, on another day, or without a key", async () => {
    const fetchFn = answering([]);
    const later = { ...trip, boardTime: "11:05" };
    expect(await addLiveTime(later, "2026-12-03", now, "key", fetchFn)).toBe(
      later,
    );
    expect(await addLiveTime(trip, "2026-12-04", now, "key", fetchFn)).toBe(
      trip,
    );
    expect(await addLiveTime(trip, "2026-12-03", now, "", fetchFn)).toBe(trip);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("keeps the timetable's time when MTD can't be reached or doesn't track the bus", async () => {
    const failing = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(await addLiveTime(trip, "2026-12-03", now, "key", failing)).toBe(
      trip,
    );
    const untracked = answering([departure("GREEN", "10:48:00", "10:50:00")]);
    expect(await addLiveTime(trip, "2026-12-03", now, "key", untracked)).toBe(
      trip,
    );
  });

  it("leaves Google's buses alone", async () => {
    const fetchFn = answering([]);
    const google: BusTrip = { ...trip, source: "google" };
    expect(await addLiveTime(google, "2026-12-03", now, "key", fetchFn)).toBe(
      google,
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
