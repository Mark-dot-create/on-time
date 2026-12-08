import type { IncomingMessage, ServerResponse } from "node:http";
import { normalizeCanvasFeedUrl } from "../src/canvas";
import { readBody, sendJson } from "./http";

const TIMEOUT_MS = 10_000;
const MAX_FEED_BYTES = 5_000_000;
const MAX_REQUEST_BYTES = 2_000;

/** What went wrong, in words the app can show. */
export type CanvasFeedResult =
  { ok: true; ics: string } | { ok: false; status: number; error: string };

/**
 * Fetches a Canvas calendar feed. Only Canvas feed links are fetched, so this
 * can't be used to load other websites. The link is never logged: anyone who
 * has it can read Mark's Canvas calendar.
 */
export async function fetchCanvasFeed(
  link: string,
  fetchFn: typeof fetch = fetch,
): Promise<CanvasFeedResult> {
  const url = normalizeCanvasFeedUrl(link);
  if (!url) {
    return { ok: false, status: 400, error: "not-a-canvas-feed" };
  }
  let response: Response;
  try {
    response = await fetchFn(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: "text/calendar" },
    });
  } catch {
    return { ok: false, status: 504, error: "canvas-unreachable" };
  }
  if (!response.ok) {
    // Canvas answers 404 for a link that was reset or mistyped.
    return { ok: false, status: 502, error: `canvas-${response.status}` };
  }
  const ics = await response.text();
  if (ics.length > MAX_FEED_BYTES || !ics.includes("BEGIN:VCALENDAR")) {
    return { ok: false, status: 502, error: "not-a-calendar" };
  }
  return { ok: true, ics };
}

/** Handles POST /api/canvas-feed with a JSON body {"url": "…"}. */
export async function handleCanvasFeedRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (request.method !== "POST") {
    sendJson(response, 405, { error: "use-post" });
    return;
  }
  let link = "";
  try {
    const body: unknown = JSON.parse(
      await readBody(request, MAX_REQUEST_BYTES),
    );
    link = String((body as { url?: unknown }).url ?? "");
  } catch {
    sendJson(response, 400, { error: "bad-request" });
    return;
  }
  const result = await fetchCanvasFeed(link);
  if (result.ok) {
    response.setHeader("Content-Type", "text/calendar; charset=utf-8");
    response.end(result.ics);
  } else {
    sendJson(response, result.status, { error: result.error });
  }
}
