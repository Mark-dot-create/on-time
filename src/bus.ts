import type { BusAnswer, BusQuery } from "./busTypes";

/** Answers already fetched (or on their way), so reopening an event is instant. */
const answers = new Map<string, Promise<BusAnswer>>();

/**
 * Asks the app's bus server for a bus: MTD's in Champaign-Urbana, Google's
 * elsewhere. With `live`, a bus leaving within half an hour comes with MTD's
 * live time, and the answer isn't kept, so reopening asks again. Rejects if
 * the server can't be reached.
 */
export function fetchBusTrip(
  query: BusQuery,
  live = false,
): Promise<BusAnswer> {
  const params = new URLSearchParams({
    fromLat: String(query.from.latitude),
    fromLng: String(query.from.longitude),
    toLat: String(query.to.latitude),
    toLng: String(query.to.longitude),
    date: query.date,
    arriveBy: query.arriveBy,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...(live ? { live: "1" } : {}),
  });
  const key = params.toString();
  let answer = answers.get(key);
  if (!answer) {
    answer = fetch(`/api/bus-trip?${params}`).then(async (response) => {
      if (!response.ok) {
        throw new Error(`Bus server answered ${response.status}`);
      }
      const result = (await response.json()) as BusAnswer;
      // Google's answers aren't kept: its terms allow storing only what they
      // say. Live answers go stale within minutes.
      if (
        live ||
        (result.status === "found" && result.trip.source === "google")
      ) {
        answers.delete(key);
      }
      return result;
    });
    // Forget failures so the next try asks again.
    answer.catch(() => answers.delete(key));
    answers.set(key, answer);
  }
  return answer;
}
