import { describe, expect, it } from "vitest";
import {
  normalizeCanvasFeedUrl,
  parseCanvasHomework,
  replaceCanvasHomework,
} from "./canvas";
import { manualEventFromInput } from "./schedule";
import sampleCanvas from "./test-fixtures/sample-canvas.ics?raw";

describe("parseCanvasHomework", () => {
  const homework = parseCanvasHomework(sampleCanvas);

  it("reads assignments and leaves out course calendar events", () => {
    expect(homework.map((item) => item.title)).toEqual([
      "Problem Set 6",
      "Reading Response: Hinduism, Part 2",
      "Quiz 4",
    ]);
    expect(homework.every((item) => item.category === "homework")).toBe(true);
  });

  it("treats all-day assignments as due at 23:59, as a block ending then", () => {
    expect(homework[0]).toMatchObject({
      date: "2026-10-23",
      startTime: "23:09",
      endTime: "23:59",
      courseCode: "ECON 202",
      uid: "event-assignment-5551001",
      url: "https://canvas.illinois.edu/calendar?include_contexts=course_70001&month=10&year=2026#assignment_5551001",
    });
  });

  it("turns Canvas's UTC times into Champaign time", () => {
    // 04:00 UTC on Oct 24 is 23:00 on Oct 23 in Champaign (CDT).
    expect(homework[1]).toMatchObject({
      date: "2026-10-23",
      endTime: "23:00",
      courseCode: "REL 110",
    });
  });

  it("remembers which clock its due time is on", () => {
    expect(homework[1].timeZone).toBe("America/Chicago");
    // The same deadline read on a phone in China: noon there.
    expect(parseCanvasHomework(sampleCanvas, "Asia/Shanghai")[1]).toMatchObject(
      {
        date: "2026-10-24",
        endTime: "12:00",
        timeZone: "Asia/Shanghai",
      },
    );
  });

  it("keeps Canvas's course name, even when it has no code like ECON 202", () => {
    expect(homework[0].courseName).toBe("ECON 202 LEC FA26");
    const [seminar] = parseCanvasHomework(
      [
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "DTSTART;VALUE=DATE:20261030",
        "SUMMARY:Reflection 3 [Fall 2026 Honors Seminar]",
        "UID:event-assignment-5551009",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n"),
    );
    expect(seminar.courseCode).toBeUndefined();
    expect(seminar.courseName).toBe("Fall 2026 Honors Seminar");
  });

  it("shows midnight deadlines as 23:59 the night before", () => {
    // 05:00 UTC on Oct 28 is midnight starting Oct 28 in Champaign.
    expect(homework[2]).toMatchObject({
      date: "2026-10-27",
      endTime: "23:59",
      courseCode: "MATH 225",
    });
  });
});

describe("replaceCanvasHomework", () => {
  it("keeps checked-off homework checked off and leaves other events alone", () => {
    const shift = manualEventFromInput({
      title: "Retail work",
      category: "work",
      date: "2026-10-24",
      startTime: "18:00",
      endTime: "20:30",
      location: "",
      repeatsWeekly: true,
    });
    const [problemSet, ...rest] = parseCanvasHomework(sampleCanvas);
    const before = [shift, { ...problemSet, done: true }, ...rest];

    const after = replaceCanvasHomework(
      before,
      parseCanvasHomework(sampleCanvas),
    );

    expect(after).toHaveLength(4);
    expect(after).toContainEqual(shift);
    expect(after.find((item) => item.title === "Problem Set 6")?.done).toBe(
      true,
    );
    expect(after.find((item) => item.title === "Quiz 4")?.done).toBeUndefined();
  });
});

describe("normalizeCanvasFeedUrl", () => {
  it("accepts a Canvas calendar feed link", () => {
    const link =
      "https://canvas.illinois.edu/feeds/calendars/user_abcDEF123456.ics";
    expect(normalizeCanvasFeedUrl(` ${link} `)).toBe(link);
    expect(normalizeCanvasFeedUrl(link.replace("https", "webcal"))).toBe(link);
  });

  it.each([
    [
      "a Canvas page that is not the feed",
      "https://canvas.illinois.edu/calendar",
    ],
    ["another website", "https://example.com/feeds/calendars/user_abc.ics"],
    ["plain http", "http://canvas.illinois.edu/feeds/calendars/user_abc.ics"],
    [
      "a look-alike host",
      "https://canvas.illinois.edu.evil.com/feeds/calendars/user_abc.ics",
    ],
    ["text that is not a link", "my canvas link"],
  ])("rejects %s", (_, text) => {
    expect(normalizeCanvasFeedUrl(text)).toBeNull();
  });
});
