import { describe, expect, it, vi } from "vitest";
import type { BusQuery } from "../src/busTypes";
import {
  busAnswerFromGoogle,
  cleanStopName,
  needsGoogle,
  planGoogleBus,
} from "./googleTransit";

/** A made-up trip near Purdue, to be at class by 9:25 on a Tuesday. */
const query: BusQuery = {
  from: { latitude: 40.4239, longitude: -86.9083 },
  to: { latitude: 40.4277, longitude: -86.9168 },
  date: "2026-11-17",
  arriveBy: "09:25",
  timeZone: "America/Indiana/Indianapolis",
};

/** Walk 3 min, ride bus 4 from 9:10 to 9:16 (14:10–14:16 UTC), walk 2 min. */
const oneBus = {
  routes: [
    {
      legs: [
        {
          steps: [
            { staticDuration: "120s" },
            { staticDuration: "41s" },
            {
              staticDuration: "360s",
              transitDetails: {
                stopDetails: {
                  departureStop: { name: "Grant & State" },
                  arrivalStop: { name: "Lawson Hall" },
                  departureTime: "2026-11-17T14:10:00Z",
                  arrivalTime: "2026-11-17T14:16:30Z",
                },
                transitLine: {
                  name: "Gold Loop",
                  nameShort: "4",
                  color: "#C28E0E",
                },
              },
            },
            { staticDuration: "95s" },
          ],
        },
      ],
    },
  ],
};

describe("asking Google for a bus", () => {
  it("sends the two map points and the arrive-by time, with the key in a header", async () => {
    const fake = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify(oneBus)),
    );
    await planGoogleBus(query, "secret-key", fake);
    const [url, init] = fake.mock.calls[0];
    expect(String(url)).toBe(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
    );
    expect(String(url)).not.toContain("secret-key");
    const headers = new Headers(init?.headers);
    expect(headers.get("x-goog-api-key")).toBe("secret-key");
    expect(headers.get("x-goog-fieldmask")).toBe(
      "routes.legs.steps.staticDuration,routes.legs.steps.transitDetails",
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      origin: { location: { latLng: query.from } },
      destination: { location: { latLng: query.to } },
      travelMode: "TRANSIT",
      // 9:25 in Indiana in November is 14:25 UTC.
      arrivalTime: "2026-11-17T14:25:00.000Z",
      transitPreferences: { allowedTravelModes: ["BUS"] },
    });
  });

  it("throws when Google refuses, so the app says it couldn't load bus times", async () => {
    const refusing = vi.fn<typeof fetch>(
      async () => new Response("{}", { status: 403 }),
    );
    await expect(planGoogleBus(query, "key", refusing)).rejects.toThrow();
  });
});

describe("reading Google's answer", () => {
  const zone = "America/Indiana/Indianapolis";

  it("turns a bus ride into the same bus line MTD's planner gives, in local time", () => {
    expect(busAnswerFromGoogle(oneBus, zone)).toEqual({
      status: "found",
      trip: {
        route: "4",
        routeColor: "C28E0E",
        boardStop: "Grant & State",
        boardTime: "09:10",
        alightStop: "Lawson Hall",
        alightTime: "09:16",
        walkToStopMinutes: 3,
        walkFromStopMinutes: 2,
        // Board 9:10, minus the 3-minute walk and 2 minutes early.
        leaveBy: "09:05",
        doorToDoorMinutes: 13,
        source: "google",
      },
    });
  });

  it("names both buses when there's a transfer, boarding the first and leaving the last", () => {
    const [walk, ride] = oneBus.routes[0].legs[0].steps.slice(0, 3).slice(1);
    const second = {
      staticDuration: "300s",
      transitDetails: {
        stopDetails: {
          departureStop: { name: "Lawson Hall" },
          arrivalStop: { name: "Armory" },
          departureTime: "2026-11-17T14:18:00Z",
          arrivalTime: "2026-11-17T14:21:00Z",
        },
        transitLine: { name: "Silver Loop" },
      },
    };
    const answer = busAnswerFromGoogle(
      { routes: [{ legs: [{ steps: [walk, ride, second] }] }] },
      zone,
    );
    expect(answer).toMatchObject({
      status: "found",
      trip: {
        route: "4 → Silver Loop",
        boardStop: "Grant & State",
        alightStop: "Armory",
        alightTime: "09:21",
      },
    });
  });

  it("counts no route, or a route with no bus in it, as no bus", () => {
    expect(busAnswerFromGoogle({}, zone)).toEqual({ status: "none" });
    expect(busAnswerFromGoogle({ routes: [] }, zone)).toEqual({
      status: "none",
    });
    expect(
      busAnswerFromGoogle(
        { routes: [{ legs: [{ steps: [{ staticDuration: "600s" }] }] }] },
        zone,
      ),
    ).toEqual({ status: "none" });
  });
});

describe("stop names from Google", () => {
  it("drop the language tag and the bus agency's stop code", () => {
    expect(cleanStopName("[en] Russell St & 4th St (SE Corner); BUS810")).toBe(
      "Russell St & 4th St (SE Corner)",
    );
    expect(
      cleanStopName("Purdue Memorial Union (PMU) on MD Blvd: BUS271"),
    ).toBe("Purdue Memorial Union (PMU) on MD Blvd");
  });

  it("leave a plain name, and a name that's a street number, alone", () => {
    expect(cleanStopName("Grant & State")).toBe("Grant & State");
    expect(cleanStopName("Stop 42")).toBe("Stop 42");
  });
});

describe("when Google is asked", () => {
  it("only when MTD's timetable can't say, for that place or that day", () => {
    expect(needsGoogle({ status: "not-covered" })).toBe(true);
    expect(needsGoogle({ status: "no-schedule" })).toBe(true);
    expect(needsGoogle({ status: "none" })).toBe(false);
  });
});
