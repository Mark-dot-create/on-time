import { describe, expect, it, vi } from "vitest";
import { fetchCanvasFeed } from "./canvasApi";

const feedLink =
  "https://canvas.illinois.edu/feeds/calendars/user_abcDEF123456.ics";

describe("fetchCanvasFeed", () => {
  it("returns the calendar text for a Canvas feed link", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response("BEGIN:VCALENDAR\nEND:VCALENDAR"),
    );
    expect(await fetchCanvasFeed(feedLink, fetchMock)).toEqual({
      ok: true,
      ics: "BEGIN:VCALENDAR\nEND:VCALENDAR",
    });
    expect(fetchMock.mock.calls[0][0]).toBe(feedLink);
  });

  it("refuses to fetch anything that is not a Canvas feed link", async () => {
    const fetchMock = vi.fn();
    expect(
      await fetchCanvasFeed("https://example.com/secret", fetchMock),
    ).toEqual({ ok: false, status: 400, error: "not-a-canvas-feed" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains a link Canvas does not know", async () => {
    const notFound = async () => new Response("", { status: 404 });
    expect(await fetchCanvasFeed(feedLink, notFound)).toEqual({
      ok: false,
      status: 502,
      error: "canvas-404",
    });
  });

  it("explains when Canvas can't be reached", async () => {
    const offline = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await fetchCanvasFeed(feedLink, offline)).toMatchObject({
      error: "canvas-unreachable",
    });
  });

  it("rejects an answer that is not a calendar", async () => {
    const loginPage = async () => new Response("<html>Log in</html>");
    expect(await fetchCanvasFeed(feedLink, loginPage)).toMatchObject({
      error: "not-a-calendar",
    });
  });
});
