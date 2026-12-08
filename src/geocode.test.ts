import { describe, expect, it } from "vitest";
import {
  findBuildingOnMap,
  findOnMap,
  withoutApartmentNumber,
} from "./geocode";

/** Stands in for the network: answers every request with `body`. */
function fakeFetch(body: unknown, status = 200): typeof fetch {
  return async () => new Response(JSON.stringify(body), { status });
}

describe("withoutApartmentNumber", () => {
  // Each of these made OpenStreetMap's search find nothing (checked 2026-10-21).
  it.each([
    [
      "512 E Green St Apt 304, Champaign, IL 61820",
      "512 E Green St, Champaign, IL 61820",
    ],
    ["512 E Green St Unit 4, Champaign IL", "512 E Green St, Champaign IL"],
    ["Apt 304, 512 E Green St, Champaign", "512 E Green St, Champaign"],
    ["512 E Green St, Apt. 3B", "512 E Green St"],
    ["512 E Green St #304, Champaign", "512 E Green St, Champaign"],
  ])("turns %s into %s", (address, cleaned) => {
    expect(withoutApartmentNumber(address)).toBe(cleaned);
  });

  it("leaves street and building names that only contain those words alone", () => {
    expect(withoutApartmentNumber("1001 W University Ave, Urbana")).toBe(
      "1001 W University Ave, Urbana",
    );
    expect(withoutApartmentNumber("Bankier Apartments, Champaign")).toBe(
      "Bankier Apartments, Champaign",
    );
  });
});

describe("findOnMap", () => {
  it("returns the first match's map point", async () => {
    const found = await findOnMap(
      "512 E Green St, Champaign",
      fakeFetch([{ lat: "40.1105641", lon: "-88.2314575" }]),
    );
    expect(found).toEqual({ latitude: 40.1105641, longitude: -88.2314575 });
  });

  it("searches without the apartment number", async () => {
    let searched = "";
    const recordingFetch: typeof fetch = async (url) => {
      searched = new URL(String(url)).searchParams.get("q") ?? "";
      return new Response("[]");
    };
    await findOnMap("512 E Green St Apt 304, Champaign", recordingFetch);
    expect(searched).toBe("512 E Green St, Champaign");
  });

  it("turns down an answer that is only the street, not the building", async () => {
    const streetOnly = fakeFetch([
      { lat: "40.11", lon: "-88.23", category: "highway" },
    ]);
    expect(
      await findOnMap("9999 E Green St, Champaign", streetOnly),
    ).toBeNull();
  });

  it("returns null when OpenStreetMap does not know the address", async () => {
    expect(await findOnMap("nowhere", fakeFetch([]))).toBeNull();
  });

  it("returns null for an answer without a usable point", async () => {
    expect(
      await findOnMap("garbled", fakeFetch([{ lat: "north" }])),
    ).toBeNull();
  });

  it("throws when the search itself fails", async () => {
    await expect(findOnMap("anything", fakeFetch({}, 503))).rejects.toThrow(
      "503",
    );
  });
});

describe("findBuildingOnMap", () => {
  const nearPurdue = { latitude: 40.4237, longitude: -86.9212 };
  const noPause = async () => {};

  /** Answers each search by what it asked for, and remembers every search. */
  function mapByQuery(answers: Record<string, unknown[]>) {
    const searches: URLSearchParams[] = [];
    const fetchFn: typeof fetch = async (url) => {
      const params = new URL(String(url)).searchParams;
      searches.push(params);
      return new Response(JSON.stringify(answers[params.get("q") ?? ""] ?? []));
    };
    return { fetchFn, searches };
  }

  const lawsonHall = {
    lat: "40.4277",
    lon: "-86.9168",
    name: "Lawson Hall (LWSN)",
    category: "building",
    address: {
      house_number: "305",
      road: "North University Street",
      town: "West Lafayette",
      county: "Tippecanoe County",
      state: "Indiana",
      postcode: "47907",
    },
  };
  const found = {
    location: { latitude: 40.4277, longitude: -86.9168 },
    address: "305 North University Street, West Lafayette, Indiana",
  };

  it("searches only about 10 km around the apartment", async () => {
    const map = mapByQuery({});
    await findBuildingOnMap("Siebel", nearPurdue, map.fetchFn, noPause);
    expect(map.searches[0].get("q")).toBe("Siebel");
    expect(map.searches[0].get("bounded")).toBe("1");
    expect(map.searches[0].get("viewbox")).toBe(
      "-87.0512,40.5237,-86.7912,40.3237",
    );
  });

  it("returns the building's map point and a short street address", async () => {
    const map = mapByQuery({ LWSN: [lawsonHall] });
    expect(
      await findBuildingOnMap("LWSN", nearPurdue, map.fetchFn, noPause),
    ).toEqual(found);
  });

  it("tries the first word when the map names the building differently, taking only a building", async () => {
    const map = mapByQuery({
      Lawson: [
        {
          lat: "40.43",
          lon: "-86.92",
          name: "Lawson Drive",
          category: "highway",
        },
        lawsonHall,
      ],
    });
    expect(
      await findBuildingOnMap(
        "Lawson Computer Science Building",
        nearPurdue,
        map.fetchFn,
        noPause,
      ),
    ).toEqual(found);
    expect(map.searches.map((params) => params.get("q"))).toEqual([
      "Lawson Computer Science Building",
      "Lawson",
    ]);
  });

  it("doesn't try a first word as common as Engineering", async () => {
    const map = mapByQuery({
      Engineering: [{ ...lawsonHall, name: "Engineering Hall" }],
    });
    expect(
      await findBuildingOnMap(
        "Engineering Sciences Building",
        nearPurdue,
        map.fetchFn,
        noPause,
      ),
    ).toBeNull();
    expect(map.searches).toHaveLength(1);
  });

  it("turns down a street, which would give a wrong walking time", async () => {
    const map = mapByQuery({
      "University Street": [
        { lat: "40.42", lon: "-86.91", category: "highway" },
      ],
    });
    expect(
      await findBuildingOnMap(
        "University Street",
        nearPurdue,
        map.fetchFn,
        noPause,
      ),
    ).toBeNull();
  });

  it("throws when the search fails, so it's tried again later", async () => {
    await expect(
      findBuildingOnMap("Lawson", nearPurdue, fakeFetch({}, 503), noPause),
    ).rejects.toThrow();
  });
});
