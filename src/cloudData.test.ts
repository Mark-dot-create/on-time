import { describe, expect, it } from "vitest";
import {
  chooseStartingData,
  isEmpty,
  parseCloudData,
  type AppData,
} from "./cloudData";
import { manualEventFromInput } from "./schedule";

const shift = manualEventFromInput({
  title: "Retail work",
  category: "work",
  date: "2026-10-24",
  startTime: "18:00",
  endTime: "20:30",
  location: "",
  repeatsWeekly: true,
});

const macData: AppData = {
  events: [shift],
  home: {
    address: "512 E Green St, Champaign",
    location: { latitude: 40.1105641, longitude: -88.2314575 },
    timeZone: "America/Chicago",
  },
  canvas: { feedUrl: "", lastSynced: "2026-10-22T18:00:00.000Z" },
  places: {
    near: "40.1,-88.2",
    found: {
      "siebel center": {
        location: { latitude: 40.1138, longitude: -88.2249 },
        address: "201 North Goodwin Avenue, Urbana, Illinois",
      },
      "ghost hall": null,
    },
  },
};

describe("parseCloudData", () => {
  it("reads back what was saved", () => {
    expect(parseCloudData(JSON.parse(JSON.stringify(macData)))).toEqual(
      macData,
    );
  });

  it("turns a missing or damaged document into empty data", () => {
    expect(parseCloudData(undefined)).toEqual({
      events: [],
      home: { address: "" },
      canvas: { feedUrl: "" },
      places: { near: "", found: {} },
    });
    expect(
      parseCloudData({ events: [{ title: "broken" }], home: "nope" }).events,
    ).toEqual([]);
  });
});

describe("the apartment's time zone in the account", () => {
  it("drops one that doesn't exist but keeps the address", () => {
    expect(
      parseCloudData({ home: { address: "512 E Green St", timeZone: "Nope" } })
        .home,
    ).toEqual({ address: "512 E Green St" });
  });
});

describe("looked-up places in the account", () => {
  it("keeps good ones and drops damaged ones, so those are looked up again", () => {
    const places = parseCloudData({
      places: {
        near: "40.4,-86.9",
        found: {
          lawson: {
            location: { latitude: 40.4277, longitude: -86.9168 },
            address: "305 North University Street, West Lafayette, Indiana",
          },
          broken: { location: { latitude: "x" }, address: 3 },
          unknown: null,
        },
      },
    }).places;
    expect(places).toEqual({
      near: "40.4,-86.9",
      found: {
        lawson: {
          location: { latitude: 40.4277, longitude: -86.9168 },
          address: "305 North University Street, West Lafayette, Indiana",
        },
        unknown: null,
      },
    });
  });
});

describe("chooseStartingData", () => {
  const empty = parseCloudData(undefined);

  it("uploads this device's calendar to an account that has none yet", () => {
    expect(chooseStartingData(macData, null)).toEqual({
      data: macData,
      upload: true,
    });
  });

  it("uses the account's calendar on the next device that signs in", () => {
    expect(chooseStartingData(empty, macData)).toEqual({
      data: macData,
      upload: false,
    });
  });

  it("knows when there is nothing to keep", () => {
    expect(isEmpty(empty)).toBe(true);
    expect(isEmpty(macData)).toBe(false);
  });
});
