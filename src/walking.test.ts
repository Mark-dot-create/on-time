import { describe, expect, it } from "vitest";
import {
  gridDistanceMeters,
  leaveByTime,
  walkingMinutes,
  weatherExtraMinutes,
} from "./walking";
import type { WalkWeather } from "./weather";

const davenportHall = { latitude: 40.1072225, longitude: -88.2262016 };
const cif = { latitude: 40.1125233, longitude: -88.2282768 };

describe("walking estimates", () => {
  it("measures the distance along the street grid", () => {
    // About 590 m north and 177 m west.
    expect(Math.round(gridDistanceMeters(davenportHall, cif))).toBe(767);
  });

  it("rounds the walk up to whole minutes", () => {
    expect(walkingMinutes(davenportHall, cif)).toBe(10);
  });

  it("never says zero minutes, even next door", () => {
    expect(walkingMinutes(cif, cif)).toBe(1);
  });

  it("leaves enough time to arrive 5 minutes early", () => {
    expect(leaveByTime("11:00", 12)).toBe("10:43");
    expect(leaveByTime("09:05", 10)).toBe("08:50");
  });

  it("does not go back past midnight", () => {
    expect(leaveByTime("00:05", 30)).toBe("00:00");
  });
});

describe("extra walking time in snow and rain", () => {
  const snow: WalkWeather = { wet: true, kind: "snow", chance: 80 };
  const rain: WalkWeather = { wet: true, kind: "rain", chance: 80 };

  it("adds a quarter for snow and a tenth for rain, rounded up", () => {
    expect(weatherExtraMinutes(12, snow)).toBe(3);
    expect(weatherExtraMinutes(13, snow)).toBe(4);
    expect(weatherExtraMinutes(12, rain)).toBe(2);
  });

  it("adds at least a minute, even to the shortest walk", () => {
    expect(weatherExtraMinutes(1, snow)).toBe(1);
    expect(weatherExtraMinutes(1, rain)).toBe(1);
  });

  it("adds exactly a tenth when it comes out even", () => {
    // 30 × 0.1 is 3.0000000000000004 in floating point, which would round up to 4.
    expect(weatherExtraMinutes(30, rain)).toBe(3);
    expect(weatherExtraMinutes(20, snow)).toBe(5);
  });

  it("adds nothing when rain or snow is unlikely or there's no forecast", () => {
    expect(weatherExtraMinutes(12, { ...snow, wet: false })).toBe(0);
    expect(weatherExtraMinutes(12, null)).toBe(0);
  });
});
