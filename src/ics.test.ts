import { describe, expect, it } from "vitest";
import { parseClassSchedule, unfoldLines } from "./ics";
import sampleSchedule from "./test-fixtures/sample-schedule.ics?raw";

describe("parseClassSchedule", () => {
  const classes = parseClassSchedule(sampleSchedule);

  it("finds every class in a UIUC export", () => {
    expect(classes.map((event) => event.courseCode)).toEqual([
      "ASTR 100",
      "MATH 221",
      "KIN 104",
    ]);
    expect(
      classes.every(
        (event) => event.source === "import" && event.category === "class",
      ),
    ).toBe(true);
  });

  it("splits the UIUC summary into title, course code, and section", () => {
    expect(classes[0]).toMatchObject({
      title: "Intro to Astronomy",
      courseCode: "ASTR 100",
      section: "AL1",
    });
  });

  it("pulls the building and room out of the location", () => {
    expect(classes[1]).toMatchObject({
      building: "Altgeld Hall",
      location: "Altgeld Hall 245",
    });
  });

  it("reads each section's CRN, which stays the same across exports", () => {
    expect(classes.map((event) => event.crn)).toEqual([
      "11111",
      "22222",
      "33333",
    ]);
  });

  it("shows the short name students use for long building names", () => {
    expect(classes[2]).toMatchObject({
      building: "Activities and Recreation Center",
      location: "ARC 1",
    });
  });

  it("reads start and end times and the weekly pattern", () => {
    expect(classes[1]).toMatchObject({
      date: "2026-08-25",
      startTime: "13:00",
      endTime: "14:15",
      repeat: { weekdays: [2, 4], untilDate: "2026-12-09" },
    });
  });

  it("keeps UIUC's time zone, so classes stay on campus time from anywhere", () => {
    expect(classes.every((event) => event.timeZone === "America/Chicago")).toBe(
      true,
    );
  });

  it("keeps a class's real first day when it starts mid-semester", () => {
    expect(classes[2].date).toBe("2026-10-19");
  });

  it("returns nothing for a file with no events", () => {
    expect(parseClassSchedule("BEGIN:VCALENDAR\nEND:VCALENDAR")).toEqual([]);
    expect(parseClassSchedule("this is not a calendar")).toEqual([]);
  });
});

describe("another school's schedule file", () => {
  // A made-up export in the plain .ics shape most schools use.
  const otherSchool = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Another University//Class Schedule//EN",
    "BEGIN:VEVENT",
    "UID:fall-2026-cs18000-lecture",
    "DTSTART;TZID=America/Indiana/Indianapolis:20260824T093000",
    "DTEND;TZID=America/Indiana/Indianapolis:20260824T102000",
    "RRULE:FREQ=WEEKLY;UNTIL=20261211T235900Z;BYDAY=MO,WE,FR",
    "SUMMARY:CS 18000 - Problem Solving and Object-Oriented Programming (Lecture)",
    "LOCATION:Lawson Computer Science Building B151",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:fall-2026-compsci101-lab",
    "DTSTART;TZID=America/Indiana/Indianapolis:20261015T200000",
    "DTEND;TZID=America/Indiana/Indianapolis:20261015T210000",
    "SUMMARY:COMPSCI101 Lab",
    "LOCATION:Elliott Hall of Music",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const [lecture, lab] = parseClassSchedule(otherSchool);

  it("reads its weekly classes with their times, days, and place", () => {
    expect(lecture).toMatchObject({
      source: "import",
      category: "class",
      date: "2026-08-24",
      startTime: "09:30",
      endTime: "10:20",
      location: "Lawson Computer Science Building B151",
      repeat: { weekdays: [1, 3, 5], untilDate: "2026-12-11" },
    });
  });

  it("finds the course code and keeps the rest as the title", () => {
    expect(lecture).toMatchObject({
      courseCode: "CS 18000",
      title: "Problem Solving and Object-Oriented Programming (Lecture)",
    });
    expect(lab).toMatchObject({ courseCode: "COMPSCI 101", title: "Lab" });
  });

  it("reads a meeting that happens once", () => {
    expect(lab).toMatchObject({ date: "2026-10-15", startTime: "20:00" });
    expect(lab.repeat).toBeUndefined();
  });
});

describe("unfoldLines", () => {
  it("joins long lines that the .ics format split in two", () => {
    expect(
      unfoldLines("DESCRIPTION:Urbana-Champa\r\n ign\r\nEND:VEVENT"),
    ).toEqual(["DESCRIPTION:Urbana-Champaign", "END:VEVENT"]);
  });
});
