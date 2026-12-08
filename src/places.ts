import { findBuilding } from "./buildings";
import { seriesFields } from "./schedule";
import type { Category, PlaceBook, ScheduleEvent } from "./types";

/** Nothing looked up yet. */
export const NO_PLACES: PlaceBook = { near: "", found: {} };

/** Only these are looked up: a shift at "Target" could match the wrong store. */
const LOOKED_UP: readonly Category[] = ["class", "exam"];

/** "Lawson Computer Science Building B151" → "Lawson Computer Science Building". */
export function buildingNameOf(label: string): string {
  return label.trim().replace(/\s+\S*\d\S*$/, "") || label.trim();
}

/** How a building is filed in a PlaceBook. */
export function placeKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * The buildings of classes and exams that still need looking up: not one of
 * the UIUC buildings the app knows, and not tried yet in this area. Each name
 * once.
 */
export function buildingsToLookUp(
  events: ScheduleEvent[],
  places: PlaceBook,
): string[] {
  const names = new Map<string, string>();
  for (const event of events) {
    const fields = seriesFields(event);
    const days = Object.values(event.dayChanges ?? {});
    const labels = [
      ...(LOOKED_UP.includes(fields.category) ? [fields.location] : []),
      ...days
        .filter((day) => LOOKED_UP.includes(day.category ?? fields.category))
        .map((day) => day.location ?? fields.location),
    ];
    for (const label of labels) {
      if (!label.trim() || findBuilding(label)?.address) {
        continue;
      }
      const name = buildingNameOf(label);
      const key = placeKey(name);
      if (!(key in places.found) && !names.has(key)) {
        names.set(key, name);
      }
    }
  }
  return [...names.values()];
}
