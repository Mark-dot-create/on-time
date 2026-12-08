import { parseCanvasHomework } from "./canvas";
import type { ScheduleEvent } from "./types";

export type CanvasSyncResult =
  { ok: true; homework: ScheduleEvent[] } | { ok: false; message: string };

/** What each server error means for Mark, and what to do about it. */
const ERROR_MESSAGES: Record<string, string> = {
  "not-a-canvas-feed":
    "That isn't a Canvas calendar link. In Canvas, open Calendar and copy the Calendar Feed link.",
  "canvas-unreachable":
    "Couldn't reach Canvas. Check your connection and try again.",
  "not-a-calendar":
    "Canvas answered, but not with a calendar. Copy the Calendar Feed link again.",
};

/** Fetches Mark's Canvas calendar through the app's server and reads the homework out of it. */
export async function fetchCanvasHomework(
  feedUrl: string,
): Promise<CanvasSyncResult> {
  let response: Response;
  try {
    response = await fetch("/api/canvas-feed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: feedUrl }),
    });
  } catch {
    return {
      ok: false,
      message: "Couldn't reach the app's server. Is `npm run dev` running?",
    };
  }
  if (!response.ok) {
    const { error = "" } = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    const message =
      ERROR_MESSAGES[error] ??
      (error.startsWith("canvas-")
        ? "Canvas didn't accept that link. It may have been reset; copy the Calendar Feed link again."
        : "Something went wrong getting your homework. Try again.");
    return { ok: false, message };
  }
  return { ok: true, homework: parseCanvasHomework(await response.text()) };
}
