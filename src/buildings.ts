import type { LatLng } from "./types";

/** A campus building the app knows by name. */
export interface Building {
  /** The name UIUC uses in course schedules, e.g. "Campus Instructional Facility". */
  name: string;
  /** What students call it, used on cards when the full name is long. */
  shortName?: string;
  /** Street address, checked against university pages on 2026-10-21. */
  address?: string;
  /** Map point from OpenStreetMap, looked up on 2026-10-21. */
  location?: LatLng;
}

const BUILDINGS: readonly Building[] = [
  {
    name: "Campus Instructional Facility",
    shortName: "CIF",
    address: "1405 W Springfield Ave, Urbana, IL 61801",
    location: { latitude: 40.1125233, longitude: -88.2282768 },
  },
  {
    name: "David Kinley Hall",
    address: "1407 W Gregory Dr, Urbana, IL 61801",
    location: { latitude: 40.1035833, longitude: -88.228405 },
  },
  {
    name: "Davenport Hall",
    address: "607 S Mathews Ave, Urbana, IL 61801",
    location: { latitude: 40.1072225, longitude: -88.2262016 },
  },
  {
    name: "Gregory Hall",
    address: "810 S Wright St, Urbana, IL 61801",
    location: { latitude: 40.105732, longitude: -88.2281018 },
  },
  {
    name: "Illini Union",
    address: "1401 W Green St, Urbana, IL 61801",
    location: { latitude: 40.1093924, longitude: -88.2272207 },
  },
  {
    name: "Wohlers Hall",
    address: "1206 S Sixth St, Champaign, IL 61820",
    location: { latitude: 40.1035732, longitude: -88.2297397 },
  },
  { name: "Activities and Recreation Center", shortName: "ARC" },
  { name: "Digital Computer Laboratory", shortName: "DCL" },
  { name: "Electrical and Computer Engineering Building", shortName: "ECEB" },
];

/**
 * Finds the building a place starts with: "CIF 4029" and "Gregory Hall 112"
 * both work, and "David Kinley Hall" is not mistaken for "Gregory Hall".
 */
export function findBuilding(place: string): Building | undefined {
  const text = place.trim().toLowerCase();
  return BUILDINGS.find((building) =>
    [building.name, building.shortName].some(
      (name) => name && startsWithWord(text, name.toLowerCase()),
    ),
  );
}

/** "Campus Instructional Facility" → "CIF"; names without a short form stay as they are. */
export function shortBuildingName(name: string): string {
  return (
    BUILDINGS.find((building) => building.name === name)?.shortName ?? name
  );
}

function startsWithWord(text: string, prefix: string): boolean {
  return text === prefix || text.startsWith(`${prefix} `);
}
