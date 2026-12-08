/** Longest name accepted, so "Name's Calendar" fits the header on a phone. */
export const MAX_NAME_LENGTH = 30;

/** Trims a typed name and squeezes runs of spaces: "  Mark   W " → "Mark W". */
export function cleanName(text: string): string {
  return text.trim().replace(/\s+/g, " ").slice(0, MAX_NAME_LENGTH).trim();
}

/** What the header calls the calendar: "Mark" → "Mark's Calendar"; no name → "Calendar". */
export function calendarTitle(name: string): string {
  const cleaned = cleanName(name);
  return cleaned ? `${cleaned}'s Calendar` : "Calendar";
}
