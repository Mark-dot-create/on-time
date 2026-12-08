import { describe, expect, it } from "vitest";
import { findBuilding } from "./buildings";
import type { BusAnswer } from "./busTypes";
import {
  busQueryFor,
  chooseTravel,
  directionsUrl,
  placeOf,
  tripStart,
  walkPlan,
  weatherMinutesText,
} from "./directions";
import { taskFromInput } from "./homework";
import {
  manualEventFromInput,
  occurrencesOn,
  deleteDay,
  skipDay,
  type ManualEventInput,
} from "./schedule";
import type { Home, ScheduleEvent } from "./types";
import type { Forecast } from "./weather";

const TUESDAY = "2026-10-20";

function event(
  title: string,
  startTime: string,
  endTime: string,
  location: string,
): ScheduleEvent {
  const input: ManualEventInput = {
    title,
    category: "personal",
    date: TUESDAY,
    startTime,
    endTime,
    location,
    repeatsWeekly: false,
  };
  return manualEventFromInput(input);
}

/** Mark's Tuesday: ECON 202, then CS 124 and MATH 225 back to back in CIF. */
const econ = event("ECON 202", "11:00", "12:20", "Wohlers Hall 141");
const cs124 = event("CS 124", "14:00", "14:50", "CIF 4029");
const math225 = event("MATH 225", "15:00", "15:50", "CIF 2035");
const retail = event("Retail work", "18:00", "20:30", "Target");
const tuesday = [econ, cs124, math225, retail];

/** A made-up apartment on Green Street, with its OpenStreetMap point. */
const home: Home = {
  address: "512 E Green St, Champaign",
  location: { latitude: 40.1105641, longitude: -88.2314575 },
};

function on(target: ScheduleEvent, events = tuesday) {
  return occurrencesOn(events, TUESDAY).find(
    (occurrence) => occurrence.event.id === target.id,
  )!;
}

describe("findBuilding", () => {
  it("finds buildings by full or short name, with a room number after", () => {
    expect(findBuilding("CIF 4029")?.name).toBe(
      "Campus Instructional Facility",
    );
    expect(findBuilding("wohlers hall 141")?.name).toBe("Wohlers Hall");
  });

  it("does not confuse buildings whose names share a word", () => {
    expect(findBuilding("Gregory Hall 112")?.name).toBe("Gregory Hall");
    expect(findBuilding("David Kinley Hall 113")?.name).toBe(
      "David Kinley Hall",
    );
  });

  it("returns nothing for places it does not know", () => {
    expect(findBuilding("Target")).toBeUndefined();
  });
});

describe("placeOf", () => {
  it("gives the street address of a known building", () => {
    expect(placeOf(on(econ))).toEqual({
      label: "Wohlers Hall 141",
      address: "1206 S Sixth St, Champaign, IL 61820",
      location: { latitude: 40.1035732, longitude: -88.2297397 },
      query: "Wohlers Hall, 1206 S Sixth St, Champaign, IL 61820",
    });
  });

  it("searches an unknown place by its name, without the room number, near the trip's start", () => {
    const lincoln = event(
      "Office hours",
      "16:00",
      "17:00",
      "Lincoln Hall 1000",
    );
    expect(placeOf(on(lincoln, [lincoln]))).toEqual({
      label: "Lincoln Hall 1000",
      query: "Lincoln Hall",
    });
  });

  it("uses a building looked up on the map, at any school", () => {
    const lawson = event(
      "CS 18000",
      "09:30",
      "10:20",
      "Lawson Computer Science Building B151",
    );
    const places = {
      near: "40.4,-86.9",
      found: {
        "lawson computer science building": {
          location: { latitude: 40.4277, longitude: -86.9168 },
          address: "305 North University Street, West Lafayette, Indiana",
        },
      },
    };
    expect(placeOf(on(lawson, [lawson]), places)).toEqual({
      label: "Lawson Computer Science Building B151",
      address: "305 North University Street, West Lafayette, Indiana",
      location: { latitude: 40.4277, longitude: -86.9168 },
      query:
        "Lawson Computer Science Building, 305 North University Street, West Lafayette, Indiana",
    });
  });

  it("has no place when the event has no location", () => {
    const study = event("Study", "21:00", "22:00", "");
    expect(placeOf(on(study, [study]))).toBeNull();
  });
});

describe("tripStart", () => {
  it("starts from home when nothing ended within the hour", () => {
    expect(tripStart(tuesday, on(econ), home)).toEqual({
      kind: "home",
      ...home,
    });
  });

  it("uses the current location when no home address is set", () => {
    expect(tripStart(tuesday, on(econ), { address: "  " })).toEqual({
      kind: "current-location",
    });
  });

  it("starts from the previous class when it just ended", () => {
    const start = tripStart(tuesday, on(cs124), home);
    // ECON 202 ends 12:20, more than an hour before CS 124 at 14:00.
    expect(start.kind).toBe("home");

    const lunch = event("Lunch", "13:15", "13:50", "Illini Union");
    const withLunch = [...tuesday, lunch];
    expect(
      tripStart(withLunch, on(cs124, withLunch), { address: "" }),
    ).toMatchObject({
      kind: "previous",
      from: { title: "Lunch" },
    });
  });

  it("notices back-to-back classes in the same building", () => {
    expect(tripStart(tuesday, on(math225), home)).toMatchObject({
      kind: "same-building",
      from: { title: "CS 124" },
    });
  });

  it("ignores a previous event that was canceled that day", () => {
    const skipped = [econ, skipDay(cs124, TUESDAY), math225];
    expect(tripStart(skipped, on(math225, skipped), home).kind).toBe("home");
  });

  it("ignores a previous event that was deleted from that day", () => {
    const deleted = [econ, deleteDay(cs124, TUESDAY), math225];
    expect(tripStart(deleted, on(math225, deleted), home).kind).toBe("home");
  });

  it("counts a gap of exactly an hour as back to back, and longer as home", () => {
    const hourBefore = event("Lunch", "12:30", "13:00", "Illini Union");
    const withHour = [...tuesday, hourBefore];
    expect(tripStart(withHour, on(cs124, withHour), home).kind).toBe(
      "previous",
    );

    const longerBefore = event("Lunch", "12:29", "12:59", "Illini Union");
    const withLonger = [...tuesday, longerBefore];
    expect(tripStart(withLonger, on(cs124, withLonger), home).kind).toBe(
      "home",
    );
  });

  it("starts from home when the event just before has no location", () => {
    const meeting = event("Club meeting", "13:15", "13:50", "");
    const withMeeting = [...tuesday, meeting];
    expect(tripStart(withMeeting, on(cs124, withMeeting), home)).toEqual({
      kind: "home",
      ...home,
    });
  });

  it("does not mistake homework due between classes for where Mark is", () => {
    const lunch = event("Lunch", "13:15", "13:50", "Illini Union");
    const dueBeforeClass = taskFromInput({
      title: "Problem Set 6",
      date: TUESDAY,
      dueTime: "13:55",
    });
    const withHomework = [...tuesday, lunch, dueBeforeClass];
    expect(
      tripStart(withHomework, on(cs124, withHomework), home),
    ).toMatchObject({ kind: "previous", from: { title: "Lunch" } });
  });
});

describe("directionsUrl", () => {
  it("builds a Google Maps link from home to the class", () => {
    const url = new URL(
      directionsUrl(
        placeOf(on(econ))!,
        { kind: "home", address: "500 E Green St" },
        "transit",
      ),
    );
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/dir/");
    expect(url.searchParams.get("origin")).toBe("500 E Green St");
    expect(url.searchParams.get("destination")).toBe(
      "Wohlers Hall, 1206 S Sixth St, Champaign, IL 61820",
    );
    expect(url.searchParams.get("travelmode")).toBe("transit");
  });

  it("leaves out the origin so Google uses the current location", () => {
    const url = new URL(
      directionsUrl(
        placeOf(on(econ))!,
        { kind: "current-location" },
        "walking",
      ),
    );
    expect(url.searchParams.has("origin")).toBe(false);
  });
});

describe("walkPlan", () => {
  it("estimates the walk from home and when to leave", () => {
    // Google Maps says 12 min (0.5 mi) for this walk.
    const occurrence = on(econ);
    expect(
      walkPlan(
        occurrence,
        placeOf(occurrence)!,
        tripStart(tuesday, occurrence, home),
      ),
    ).toEqual({
      kind: "from-home",
      minutes: 12,
      leaveBy: "10:43",
      weather: null,
      weatherMinutes: 0,
    });
  });

  it("between classes, aims to arrive 5 minutes early, like from home", () => {
    const lunch = event("Lunch", "13:15", "13:30", "Illini Union");
    const withLunch = [...tuesday, lunch];
    const occurrence = on(cs124, withLunch);
    expect(
      walkPlan(
        occurrence,
        placeOf(occurrence)!,
        tripStart(withLunch, occurrence, home),
      ),
      // Illini Union to CIF is about 438 m along the grid: 5.5 minutes, rounded up.
      // Leave by is the 14:00 start minus the 6-minute walk and 5 minutes early.
    ).toEqual({
      kind: "between-classes",
      minutes: 6,
      gapMinutes: 30,
      leaveBy: "13:49",
      weather: null,
      weatherMinutes: 0,
    });
  });

  it("between classes, never says to leave before the earlier class ends", () => {
    const lunch = event("Lunch", "13:15", "13:50", "Illini Union");
    const withLunch = [...tuesday, lunch];
    const occurrence = on(cs124, withLunch);
    // 6 minutes of walking and 5 early would mean 13:49, but lunch ends 13:50.
    expect(
      walkPlan(
        occurrence,
        placeOf(occurrence)!,
        tripStart(withLunch, occurrence, home),
      ),
    ).toMatchObject({ gapMinutes: 10, leaveBy: "13:50" });
  });

  it("has no estimate until the apartment is on the map", () => {
    const occurrence = on(econ);
    const start = tripStart(tuesday, occurrence, { address: home.address });
    expect(walkPlan(occurrence, placeOf(occurrence)!, start)).toBeNull();
  });

  it("has no estimate for a place the app cannot put on the map", () => {
    const occurrence = on(retail);
    const start = tripStart(tuesday, occurrence, home);
    expect(walkPlan(occurrence, placeOf(occurrence)!, start)).toBeNull();
  });
});

describe("walkPlan in snow and rain", () => {
  /** One hour of forecast; "11:00" covers the walk to ECON 202 (10:43 to 11:00). */
  const forecastAt = (
    chance: number,
    snow: boolean,
    hour = "11:00",
  ): Forecast => ({
    hours: new Map([[`${TUESDAY}T${hour}`, { chance, snow }]]),
    days: new Map(),
  });

  function walkToEcon(forecast: Forecast | null) {
    const occurrence = on(econ);
    const start = tripStart(tuesday, occurrence, home);
    return walkPlan(occurrence, placeOf(occurrence)!, start, forecast)!;
  }

  it("takes a quarter longer when snow is likely, so leave-by is earlier", () => {
    const walk = walkToEcon(forecastAt(70, true));
    expect(walk).toEqual({
      kind: "from-home",
      minutes: 15,
      leaveBy: "10:40",
      weather: { wet: true, kind: "snow", chance: 70 },
      weatherMinutes: 3,
    });
    expect(weatherMinutesText(walk)).toBe(" (+3 for snow)");
  });

  it("takes a tenth longer when rain is likely, rounded up", () => {
    // 12 minutes × 10% is 1.2, so 2 more.
    const walk = walkToEcon(forecastAt(80, false));
    expect(walk).toMatchObject({
      minutes: 14,
      leaveBy: "10:41",
      weatherMinutes: 2,
    });
    expect(weatherMinutesText(walk)).toBe(" (+2 for rain)");
  });

  it("takes the usual time when rain or snow is unlikely, or there's no forecast", () => {
    const unlikely = walkToEcon(forecastAt(49, true));
    expect(unlikely).toMatchObject({
      minutes: 12,
      leaveBy: "10:43",
      weather: { wet: false, chance: 49 },
      weatherMinutes: 0,
    });
    expect(weatherMinutesText(unlikely)).toBe("");
    expect(walkToEcon(null)).toMatchObject({
      minutes: 12,
      weather: null,
      weatherMinutes: 0,
    });
  });

  it("between classes, still never says to leave before the earlier class ends", () => {
    const lunch = event("Lunch", "13:15", "13:50", "Illini Union");
    const withLunch = [...tuesday, lunch];
    const occurrence = on(cs124, withLunch);
    // 6 minutes, and 2 more in the snow (1.5, rounded up); lunch still ends 13:50.
    expect(
      walkPlan(
        occurrence,
        placeOf(occurrence)!,
        tripStart(withLunch, occurrence, home),
        forecastAt(90, true, "14:00"),
      ),
    ).toMatchObject({
      kind: "between-classes",
      minutes: 8,
      gapMinutes: 10,
      leaveBy: "13:50",
      weatherMinutes: 2,
    });
  });
});

describe("busQueryFor", () => {
  it("asks to arrive 5 minutes early when coming from home", () => {
    const occurrence = on(econ);
    const start = tripStart(tuesday, occurrence, home);
    expect(busQueryFor(occurrence, placeOf(occurrence)!, start)).toEqual({
      from: home.location,
      to: { latitude: 40.1035732, longitude: -88.2297397 },
      date: TUESDAY,
      arriveBy: "10:55",
    });
  });

  it("asks to arrive by the start when coming from another class", () => {
    const lunch = event("Lunch", "13:15", "13:50", "Illini Union");
    const withLunch = [...tuesday, lunch];
    const occurrence = on(cs124, withLunch);
    const start = tripStart(withLunch, occurrence, home);
    expect(busQueryFor(occurrence, placeOf(occurrence)!, start)).toMatchObject({
      from: { latitude: 40.1093924, longitude: -88.2272207 },
      arriveBy: "14:00",
    });
  });

  it("does not ask when the apartment is not on the map", () => {
    const occurrence = on(econ);
    const start = tripStart(tuesday, occurrence, { address: home.address });
    expect(busQueryFor(occurrence, placeOf(occurrence)!, start)).toBeNull();
  });
});

describe("chooseTravel", () => {
  const bus: BusAnswer = {
    status: "found",
    trip: {
      route: "22 Illini",
      routeColor: "5A1D5A",
      boardStop: "Green & Wright",
      boardTime: "13:52",
      alightStop: "Fourth & Peabody",
      alightTime: "13:55",
      walkToStopMinutes: 2,
      walkFromStopMinutes: 2,
      leaveBy: "13:48",
      doorToDoorMinutes: 9,
    },
  };
  const rain = { wet: true, kind: "rain", chance: 80 } as const;
  const dry = { wet: false, kind: "rain", chance: 10 } as const;
  const fromHome = tripStart(tuesday, on(cs124), home);

  it("walks when rain is unlikely or unknown, even with a bus", () => {
    expect(chooseTravel(dry, bus, fromHome)).toEqual({
      mode: "walk",
      weather: dry,
    });
    expect(chooseTravel(null, bus, fromHome).mode).toBe("walk");
  });

  it("takes the bus when rain is likely and one fits", () => {
    expect(chooseTravel(rain, bus, fromHome)).toEqual({
      mode: "bus",
      weather: rain,
      trip: bus.status === "found" && bus.trip,
    });
  });

  it("walks in the rain when there's no bus", () => {
    expect(chooseTravel(rain, { status: "none" }, fromHome).mode).toBe("walk");
    expect(chooseTravel(rain, null, fromHome).mode).toBe("walk");
  });

  it("between classes, takes the bus only if it leaves after the earlier class ends", () => {
    // The bus leaves Wohlers at 13:48 for CS 124 at 14:00.
    const startAfter = (labEnds: string) => {
      const lab = event("Lab", "13:00", labEnds, "Wohlers Hall 141");
      return tripStart([lab, cs124], on(cs124, [lab, cs124]), home);
    };
    expect(startAfter("13:40").kind).toBe("previous");
    expect(chooseTravel(rain, bus, startAfter("13:40")).mode).toBe("bus");
    expect(chooseTravel(rain, bus, startAfter("13:50")).mode).toBe("walk");
  });
});
