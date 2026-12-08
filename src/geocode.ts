import { isLatLng } from "./validation";
import type { FoundPlace, LatLng } from "./types";

/** OpenStreetMap's free address search. It asks for at most one request a second. */
const NOMINATIM_SEARCH = "https://nominatim.openstreetmap.org/search";

/** Champaign-Urbana, so a street name finds the one near campus first. */
const CHAMPAIGN_URBANA_VIEWBOX = "-88.33,40.16,-88.16,40.06";

/** "Apt 304", "Unit 4", "Suite B", "#12", with the comma before it if there is one. */
const APARTMENT_NUMBER =
  /,?\s*(?:\b(?:apt|apartment|unit|suite|ste|rm|room)\b\.?|#)\s*[\w-]+/gi;

/**
 * Removes the apartment or unit number. OpenStreetMap's search finds nothing
 * for "512 E Green St Apt 304", and the building is all walking time needs.
 */
export function withoutApartmentNumber(address: string): string {
  return address
    .replace(APARTMENT_NUMBER, "")
    .replace(/^\s*,\s*/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Finds an address on the map. Returns null when OpenStreetMap does not know
 * the building, and throws when the search itself fails (for example, offline).
 */
export async function findOnMap(
  address: string,
  fetchFn: typeof fetch = fetch,
): Promise<LatLng | null> {
  const params = new URLSearchParams({
    q: withoutApartmentNumber(address),
    format: "jsonv2",
    limit: "1",
    countrycodes: "us",
    viewbox: CHAMPAIGN_URBANA_VIEWBOX,
  });
  const response = await fetchFn(`${NOMINATIM_SEARCH}?${params}`, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Map search failed with status ${response.status}`);
  }
  const results: unknown = await response.json();
  if (!Array.isArray(results) || results.length === 0) {
    return null;
  }
  const { lat, lon, category } = results[0] as {
    lat?: unknown;
    lon?: unknown;
    category?: unknown;
  };
  // For a house number it does not know, OpenStreetMap answers with the whole
  // street, which can be a mile off. No walking time beats a wrong one.
  if (category === "highway") {
    return null;
  }
  const location = { latitude: Number(lat), longitude: Number(lon) };
  // A missing or garbled point becomes NaN, which isLatLng rejects.
  return isLatLng(location) ? location : null;
}

/** How far around the apartment a class building is searched for: about 10 km. */
const NEARBY_DEGREES = { latitude: 0.1, longitude: 0.13 };

/** OpenStreetMap asks for at most one search a second. */
const SEARCH_GAP_MS = 1100;

/**
 * First words too common to search on their own: "Engineering" could find
 * the wrong building, and no walking time beats a wrong one.
 */
const GENERIC_FIRST_WORDS = new Set([
  "art",
  "arts",
  "biology",
  "building",
  "business",
  "center",
  "chemistry",
  "computer",
  "east",
  "education",
  "engineering",
  "hall",
  "health",
  "library",
  "life",
  "main",
  "medical",
  "memorial",
  "music",
  "natural",
  "new",
  "north",
  "old",
  "physics",
  "science",
  "sciences",
  "south",
  "student",
  "university",
  "west",
]);

interface MapResult {
  lat?: unknown;
  lon?: unknown;
  name?: unknown;
  category?: unknown;
  address?: Record<string, unknown>;
  display_name?: unknown;
}

/**
 * Finds a class building by name near the apartment, with a short street
 * address for directions. Schedules and the map often name a building
 * differently (Purdue's "Lawson Computer Science Building" is "Lawson Hall
 * (LWSN)" on the map), so when the whole name finds nothing it tries the first
 * word, taking only a building whose name starts with it. Returns null when
 * the map doesn't know it there, and throws when the search itself fails (for
 * example, offline).
 */
export async function findBuildingOnMap(
  name: string,
  near: LatLng,
  fetchFn: typeof fetch = fetch,
  pause: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<FoundPlace | null> {
  const whole = await searchNear(name, near, fetchFn);
  // A street is no building: no walking time beats a wrong one.
  const exact = whole.find((result) => result.category !== "highway");
  if (exact) {
    return foundPlace(exact, name);
  }
  const firstWord = name.trim().split(/\s+/)[0] ?? "";
  if (
    firstWord === name.trim() ||
    firstWord.length < 4 ||
    GENERIC_FIRST_WORDS.has(firstWord.toLowerCase())
  ) {
    return null;
  }
  await pause(SEARCH_GAP_MS);
  const loose = await searchNear(firstWord, near, fetchFn);
  const building = loose.find(
    (result) =>
      result.category === "building" &&
      typeof result.name === "string" &&
      result.name.toLowerCase().startsWith(firstWord.toLowerCase()),
  );
  return building ? foundPlace(building, name) : null;
}

/** Up to five places matching `text` inside the box around the apartment. */
async function searchNear(
  text: string,
  near: LatLng,
  fetchFn: typeof fetch,
): Promise<MapResult[]> {
  const params = new URLSearchParams({
    q: text,
    format: "jsonv2",
    addressdetails: "1",
    limit: "5",
    viewbox: [
      near.longitude - NEARBY_DEGREES.longitude,
      near.latitude + NEARBY_DEGREES.latitude,
      near.longitude + NEARBY_DEGREES.longitude,
      near.latitude - NEARBY_DEGREES.latitude,
    ]
      .map((degrees) => degrees.toFixed(4))
      .join(","),
    // Only inside that box: "Engineering Hall" is on many campuses.
    bounded: "1",
  });
  const response = await fetchFn(`${NOMINATIM_SEARCH}?${params}`, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Map search failed with status ${response.status}`);
  }
  const results: unknown = await response.json();
  return Array.isArray(results) ? (results as MapResult[]) : [];
}

function foundPlace(result: MapResult, name: string): FoundPlace | null {
  const location = {
    latitude: Number(result.lat),
    longitude: Number(result.lon),
  };
  if (!isLatLng(location)) {
    return null;
  }
  return {
    location,
    address:
      shortAddress(result.address ?? {}) ||
      (typeof result.display_name === "string" ? result.display_name : name),
  };
}

/** "305 North University Street, West Lafayette, Indiana" from OpenStreetMap's address parts. */
function shortAddress(parts: Record<string, unknown>): string {
  const text = (key: string) =>
    typeof parts[key] === "string" ? (parts[key] as string) : "";
  const street = [text("house_number"), text("road")].filter(Boolean).join(" ");
  const town =
    text("city") || text("town") || text("village") || text("hamlet");
  return [street, town, text("state")].filter(Boolean).join(", ");
}
