import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchBusTrip } from "./bus";
import type { BusQuery } from "./busTypes";

const query: BusQuery = {
  from: { latitude: 40.1105641, longitude: -88.2314575 },
  to: { latitude: 40.1035732, longitude: -88.2297397 },
  date: "2026-10-22",
  arriveBy: "10:55",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchBusTrip", () => {
  it("asks the bus server once and reuses the answer", async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: "none" }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchBusTrip(query)).toEqual({ status: "none" });
    expect(await fetchBusTrip(query)).toEqual({ status: "none" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0])).toContain("arriveBy=10%3A55");
  });

  it("fails when the server does, and asks again next time", async () => {
    const otherDay = { ...query, date: "2026-10-23" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 500 })),
    );
    await expect(fetchBusTrip(otherDay)).rejects.toThrow("500");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ status: "no-schedule" })),
    );
    expect(await fetchBusTrip(otherDay)).toEqual({ status: "no-schedule" });
  });
});
