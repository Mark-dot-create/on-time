import type { DateKey } from "./types";

/** A stretch of days when UIUC holds no classes, first and last day included. */
interface NoClassDays {
  name: string;
  firstDate: DateKey;
  lastDate: DateKey;
}

/**
 * UIUC's .ics repeats every class weekly through the last day of instruction
 * without marking breaks. Fall 2026 was checked against the registrar's
 * academic calendar on 2026-11-03 and Spring 2027 on 2026-11-15, when the
 * registrar still called the spring dates tentative. Spring classes start
 * January 19, the day after Martin Luther King Jr. Day, so it isn't listed.
 */
const NO_CLASS_DAYS: readonly NoClassDays[] = [
  { name: "Labor Day", firstDate: "2026-09-07", lastDate: "2026-09-07" },
  { name: "Fall Break", firstDate: "2026-11-21", lastDate: "2026-11-29" },
  { name: "Spring Break", firstDate: "2027-03-13", lastDate: "2027-03-21" },
];

export function isNoClassDay(date: DateKey): boolean {
  // "YYYY-MM-DD" strings sort the same way the dates do.
  return NO_CLASS_DAYS.some(
    (days) => date >= days.firstDate && date <= days.lastDate,
  );
}
