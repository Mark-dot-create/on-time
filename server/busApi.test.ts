import { describe, expect, it } from "vitest";
import { parseBusQuery } from "./busApi";

const trip = (extra = "") =>
  new URLSearchParams(
    `fromLat=40.4239&fromLng=-86.9083&toLat=40.4277&toLng=-86.9168&date=2026-11-17&arriveBy=09:25${extra}`,
  );

describe("parseBusQuery", () => {
  it("accepts a trip at another school, with the device's time zone", () => {
    expect(
      parseBusQuery(trip("&timeZone=America/Indiana/Indianapolis")),
    ).toEqual({
      from: { latitude: 40.4239, longitude: -86.9083 },
      to: { latitude: 40.4277, longitude: -86.9168 },
      date: "2026-11-17",
      arriveBy: "09:25",
      timeZone: "America/Indiana/Indianapolis",
    });
  });

  it("leaves out a time zone that doesn't exist", () => {
    expect(
      parseBusQuery(trip("&timeZone=Mars/Olympus"))?.timeZone,
    ).toBeUndefined();
  });

  it("turns down points far outside the US, and a bad date", () => {
    expect(
      parseBusQuery(
        new URLSearchParams(
          "fromLat=0&fromLng=0&toLat=0&toLng=0&date=2026-11-17&arriveBy=09:25",
        ),
      ),
    ).toBeNull();
    expect(
      parseBusQuery(
        new URLSearchParams(trip().toString().replace("2026-11-17", "nope")),
      ),
    ).toBeNull();
  });
});
