import { describe, expect, it } from "vitest";
import { daysOfWeek } from "./dates";
import { parseClassSchedule } from "./ics";
import {
  courseOf,
  deleteDay,
  deletedDays,
  eventTimeZone,
  landingOnOwnClock,
  manualEventFromInput,
  nowProgress,
  nowSlot,
  occurrencesOn,
  ownOccurrence,
  ownTimeText,
  replaceImportedClasses,
  restoreDay,
  seriesFields,
  skipDay,
  updateDay,
  updateSeries,
  validateManualEvent,
  visibleOccurrencesOn,
  withTimeZones,
  type ManualEventInput,
} from "./schedule";
import type { Category, ScheduleEvent } from "./types";
import sampleSchedule from "./test-fixtures/sample-schedule.ics?raw";

const retailShift: ManualEventInput = {
  title: "Retail work",
  category: "work",
  date: "2026-10-17",
  startTime: "18:00",
  endTime: "20:30",
  location: "",
  repeatsWeekly: true,
};

function titlesOn(events: ScheduleEvent[], date: string): string[] {
  return occurrencesOn(events, date).map((occurrence) => occurrence.title);
}

/** How the one event in `events` looks on a given day. */
function dayOf(event: ScheduleEvent, date: string) {
  const [occurrence] = occurrencesOn([event], date);
  return occurrence;
}

describe("which events happen on a day", () => {
  const classes = parseClassSchedule(sampleSchedule);

  it("shows classes on their weekdays, earliest first", () => {
    // Wednesday, Oct 21: Astronomy at 9:00, then Swimming at 15:00.
    expect(titlesOn(classes, "2026-10-21")).toEqual([
      "Intro to Astronomy",
      "Swimming",
    ]);
    // Tuesday, Oct 20: only Calculus.
    expect(titlesOn(classes, "2026-10-20")).toEqual(["Calculus I"]);
  });

  it("does not show a mid-semester class before its first day", () => {
    expect(titlesOn(classes, "2026-10-14")).toEqual(["Intro to Astronomy"]);
  });

  it("stops showing classes after the semester ends", () => {
    expect(titlesOn(classes, "2026-12-14")).toEqual([]);
  });

  it("repeats a weekly shift every week from its first day on", () => {
    const shift = manualEventFromInput(retailShift);
    expect(titlesOn([shift], "2026-10-10")).toEqual([]);
    for (const saturday of ["2026-10-17", "2026-10-24", "2027-01-30"]) {
      expect(titlesOn([shift], saturday)).toEqual(["Retail work"]);
    }
    expect(
      daysOfWeek("2026-10-19").filter((day) => titlesOn([shift], day).length),
    ).toEqual(["2026-10-24"]);
  });

  it("shows a one-time event only on its own day", () => {
    const exam = manualEventFromInput({
      ...retailShift,
      title: "ECON exam",
      category: "exam",
      repeatsWeekly: false,
    });
    expect(titlesOn([exam], "2026-10-17")).toEqual(["ECON exam"]);
    expect(titlesOn([exam], "2026-10-24")).toEqual([]);
  });
});

describe("canceled and deleted days", () => {
  const thursdayClass: ScheduleEvent = {
    id: "math",
    source: "import",
    category: "class",
    title: "Linear Algebra",
    courseCode: "MATH 225",
    date: "2026-08-27",
    startTime: "15:00",
    endTime: "15:50",
    repeat: { weekdays: [4], untilDate: "2026-12-09" },
  };
  const THURSDAY = "2026-11-19";
  const NEXT_THURSDAY = "2026-12-03";

  it("keeps a canceled day on the calendar, crossed out", () => {
    const skipped = skipDay(thursdayClass, THURSDAY);
    expect(dayOf(skipped, THURSDAY).skipped).toBe(true);
    expect(dayOf(skipped, NEXT_THURSDAY).skipped).toBe(false);
  });

  it("takes a deleted day off the calendar and leaves the other weeks", () => {
    const deleted = deleteDay(thursdayClass, THURSDAY);
    expect(titlesOn([deleted], THURSDAY)).toEqual([]);
    expect(titlesOn([deleted], NEXT_THURSDAY)).toEqual(["Linear Algebra"]);
  });

  it("lists the deleted days, earliest first, and not the canceled ones", () => {
    const changed = skipDay(
      deleteDay(deleteDay(thursdayClass, NEXT_THURSDAY), THURSDAY),
      "2026-11-12",
    );
    expect(deletedDays(changed)).toEqual([THURSDAY, NEXT_THURSDAY]);
  });

  it("brings a deleted day back as it was", () => {
    const back = restoreDay(deleteDay(thursdayClass, THURSDAY), THURSDAY);
    expect(dayOf(back, THURSDAY).skipped).toBe(false);
    expect(deletedDays(back)).toEqual([]);
  });

  it("turns a canceled day into a deleted one", () => {
    const deleted = deleteDay(skipDay(thursdayClass, THURSDAY), THURSDAY);
    expect(titlesOn([deleted], THURSDAY)).toEqual([]);
  });
});

describe("UIUC days without classes", () => {
  const classes = parseClassSchedule(sampleSchedule);

  it("shows no classes during Fall Break, Saturday Nov 21 to Sunday Nov 29", () => {
    for (const day of daysOfWeek("2026-11-23")) {
      expect(titlesOn(classes, day)).toEqual([]);
    }
  });

  it("shows classes again the day before and the Monday after", () => {
    expect(titlesOn(classes, "2026-11-20")).toEqual(["Intro to Astronomy"]);
    expect(titlesOn(classes, "2026-11-30")).toEqual([
      "Intro to Astronomy",
      "Swimming",
    ]);
  });

  it("shows no classes on Labor Day", () => {
    expect(titlesOn(classes, "2026-09-07")).toEqual([]);
  });

  it("shows no Spring 2027 classes during Spring Break, Mar 13 to Mar 21, and shows them again after", () => {
    const springClass: ScheduleEvent = {
      id: "spring-class",
      source: "import",
      category: "class",
      title: "Spring Seminar",
      date: "2027-01-19",
      startTime: "10:00",
      endTime: "10:50",
      repeat: { weekdays: [1, 2, 3, 4, 5], untilDate: "2027-05-05" },
    };
    expect(titlesOn([springClass], "2027-03-12")).toEqual(["Spring Seminar"]);
    for (const day of daysOfWeek("2027-03-15")) {
      expect(titlesOn([springClass], day)).toEqual([]);
    }
    expect(titlesOn([springClass], "2027-03-22")).toEqual(["Spring Seminar"]);
  });

  it("keeps Mark's own events and homework during break", () => {
    const shift = manualEventFromInput(retailShift);
    const homework: ScheduleEvent = {
      ...manualEventFromInput({
        ...retailShift,
        title: "Problem Set 9",
        category: "homework",
        date: "2026-11-24",
        repeatsWeekly: false,
      }),
      source: "canvas",
    };
    expect(titlesOn([...classes, shift], "2026-11-21")).toEqual([
      "Retail work",
    ]);
    expect(titlesOn([...classes, homework], "2026-11-24")).toEqual([
      "Problem Set 9",
    ]);
  });
});

describe("re-importing the class schedule", () => {
  it("replaces the classes without duplicating them and keeps hand-added events", () => {
    const shift = manualEventFromInput(retailShift);
    const firstImport = replaceImportedClasses(
      [shift],
      parseClassSchedule(sampleSchedule),
    );
    const secondImport = replaceImportedClasses(
      firstImport,
      parseClassSchedule(sampleSchedule),
    );

    expect(secondImport).toHaveLength(4);
    expect(
      secondImport.filter((event) => event.source === "import"),
    ).toHaveLength(3);
    expect(secondImport).toContainEqual(shift);
  });
});

describe("validateManualEvent", () => {
  it("accepts a complete event", () => {
    expect(validateManualEvent(retailShift)).toBeNull();
  });

  it("rejects a missing name", () => {
    expect(validateManualEvent({ ...retailShift, title: "   " })).toBe(
      "Give the event a name.",
    );
  });

  it("rejects an end time that is not after the start time", () => {
    expect(validateManualEvent({ ...retailShift, endTime: "18:00" })).toBe(
      "The end time needs to be after the start time.",
    );
  });

  it("rejects a missing date", () => {
    expect(validateManualEvent({ ...retailShift, date: "" })).toBe(
      "Pick a date.",
    );
  });
});

describe("hiding kinds of events under Show", () => {
  const classes = parseClassSchedule(sampleSchedule);
  const shift = manualEventFromInput(retailShift);
  const visibleTitles = (date: string, hidden: Category[]) =>
    visibleOccurrencesOn([...classes, shift], date, new Set(hidden)).map(
      (occurrence) => occurrence.title,
    );

  it("hides work shifts and leaves classes alone", () => {
    // Saturday, Oct 24: the weekly shift.
    expect(visibleTitles("2026-10-24", [])).toEqual(["Retail work"]);
    expect(visibleTitles("2026-10-24", ["work"])).toEqual([]);
    expect(visibleTitles("2026-10-21", ["work"])).toEqual([
      "Intro to Astronomy",
      "Swimming",
    ]);
  });

  it("keeps a class meeting marked as an exam when classes are hidden", () => {
    // Calculus meets Thursdays; Oct 22 is its exam.
    const calculus = classes[1];
    const examDay = updateDay(calculus, "2026-10-22", {
      ...seriesFields(calculus),
      category: "exam",
    });
    const hideClasses = new Set<Category>(["class"]);
    expect(
      visibleOccurrencesOn([examDay], "2026-10-22", hideClasses),
    ).toMatchObject([{ title: "Calculus I", category: "exam" }]);
    expect(visibleOccurrencesOn([examDay], "2026-10-29", hideClasses)).toEqual(
      [],
    );
  });
});

describe("the Courses filter", () => {
  const classes = parseClassSchedule(sampleSchedule);
  const shift = manualEventFromInput({ ...retailShift, date: "2026-10-21" });
  const astronomyHomework: ScheduleEvent = {
    id: "hw",
    source: "canvas",
    category: "homework",
    title: "Star chart",
    courseCode: "ASTR 100",
    date: "2026-10-21",
    startTime: "23:09",
    endTime: "23:59",
  };
  const visibleTitles = (hiddenCourses: string[]) =>
    visibleOccurrencesOn(
      [...classes, shift, astronomyHomework],
      "2026-10-21",
      new Set(),
      new Set(hiddenCourses),
    ).map((occurrence) => occurrence.title);

  it("knows each class by its course code, and Mark's own events by none", () => {
    expect(classes.map(courseOf)).toEqual(["ASTR 100", "MATH 221", "KIN 104"]);
    expect(courseOf(shift)).toBeNull();
    expect(courseOf(astronomyHomework)).toBeNull();
  });

  it("shows every course until one is switched off", () => {
    // Wednesday, Oct 21: Astronomy, Swimming, the shift, and Astronomy homework.
    expect(visibleTitles([])).toEqual([
      "Intro to Astronomy",
      "Swimming",
      "Retail work",
      "Star chart",
    ]);
  });

  it("hides only that course's classes, keeping its homework and Mark's own events", () => {
    expect(visibleTitles(["ASTR 100"])).toEqual([
      "Swimming",
      "Retail work",
      "Star chart",
    ]);
  });

  it("keeps a course's classes when only another course is off", () => {
    expect(visibleTitles(["MATH 221"])).toContain("Intro to Astronomy");
  });
});

describe("editing a repeating event", () => {
  // Calculus meets Tuesdays and Thursdays; Oct 22 and Oct 29 are Thursdays.
  const calculus = parseClassSchedule(sampleSchedule)[1];

  it("can turn just one class meeting into an exam", () => {
    const edited = updateDay(calculus, "2026-10-22", {
      ...seriesFields(calculus),
      category: "exam",
    });
    expect(dayOf(edited, "2026-10-22").category).toBe("exam");
    expect(dayOf(edited, "2026-10-29").category).toBe("class");
    expect(edited.dayChanges).toEqual({ "2026-10-22": { category: "exam" } });
  });

  it("can turn a class into a meeting every week, shown and hidden as a meeting", () => {
    const edited = updateSeries(calculus, {
      ...seriesFields(calculus),
      category: "meeting",
    });
    expect(dayOf(edited, "2026-10-22").category).toBe("meeting");
    expect(dayOf(edited, "2026-12-08").category).toBe("meeting");
    expect(edited.category).toBe("class");
    expect(
      visibleOccurrencesOn(
        [edited],
        "2026-10-22",
        new Set<Category>(["class"]),
      ),
    ).toHaveLength(1);
    expect(
      visibleOccurrencesOn(
        [edited],
        "2026-10-22",
        new Set<Category>(["meeting"]),
      ),
    ).toEqual([]);
  });

  it("can change every week while keeping UIUC's data untouched", () => {
    const edited = updateSeries(calculus, {
      ...seriesFields(calculus),
      location: "Lincoln Hall 1000",
    });
    expect(dayOf(edited, "2026-10-22").location).toBe("Lincoln Hall 1000");
    expect(dayOf(edited, "2026-12-08").location).toBe("Lincoln Hall 1000");
    expect(edited.location).toBe("Altgeld Hall 245");
    expect(edited.edits).toEqual({ location: "Lincoln Hall 1000" });
  });

  it("keeps a one-day change when every week changes later", () => {
    const examDay = updateDay(calculus, "2026-10-22", {
      ...seriesFields(calculus),
      category: "exam",
    });
    const moved = updateSeries(examDay, {
      ...seriesFields(examDay),
      startTime: "13:30",
      endTime: "14:45",
    });
    expect(dayOf(moved, "2026-10-22")).toMatchObject({
      category: "exam",
      startTime: "13:30",
    });
  });

  it("uses Mark's name for a renamed class instead of the course code", () => {
    const renamed = updateSeries(calculus, {
      ...seriesFields(calculus),
      title: "Calc",
    });
    expect(dayOf(renamed, "2026-10-22").name).toBe("Calc");
    expect(dayOf(calculus, "2026-10-22").name).toBe("MATH 221");
  });

  it("skips one day and can bring it back", () => {
    const skipped = skipDay(calculus, "2026-10-22");
    expect(dayOf(skipped, "2026-10-22").skipped).toBe(true);
    expect(dayOf(skipped, "2026-10-29").skipped).toBe(false);
    expect(restoreDay(skipped, "2026-10-22")).toEqual(calculus);
  });

  it("changes a weekly shift for every week by rewriting it", () => {
    const shift = manualEventFromInput(retailShift);
    const longer = updateSeries(shift, {
      ...seriesFields(shift),
      endTime: "21:00",
      location: "Target",
    });
    expect(longer).toMatchObject({ endTime: "21:00", location: "Target" });
    expect(longer.edits).toBeUndefined();
  });
});

describe("re-importing after editing classes", () => {
  it("brings Mark's edits over to the freshly imported classes", () => {
    const [astronomy, calculus, swimming] = parseClassSchedule(sampleSchedule);
    const examDay = updateDay(calculus, "2026-10-22", {
      ...seriesFields(calculus),
      category: "exam",
    });
    const renamed = updateSeries(astronomy, {
      ...seriesFields(astronomy),
      title: "Astro",
    });

    const reimported = replaceImportedClasses(
      [renamed, examDay, swimming],
      parseClassSchedule(sampleSchedule),
    );

    expect(reimported).toHaveLength(3);
    const calculusAfter = reimported.find((e) => e.courseCode === "MATH 221")!;
    const astronomyAfter = reimported.find((e) => e.courseCode === "ASTR 100")!;
    expect(dayOf(calculusAfter, "2026-10-22").category).toBe("exam");
    expect(dayOf(astronomyAfter, "2026-10-21").name).toBe("Astro");
  });
});

describe("the event happening now", () => {
  const shift = manualEventFromInput(retailShift);
  const saturday = "2026-10-24";
  const shiftOn = (date: string) => dayOf(shift, date);

  it("is the shift Mark is in, with the time left and how far in", () => {
    // 19:00 is an hour into the 18:00–20:30 shift.
    expect(nowProgress(shiftOn(saturday), saturday, 19 * 60)).toEqual({
      minutesLeft: 90,
      elapsed: 0.4,
    });
  });

  it("starts at the start time and stops at the end time", () => {
    expect(nowProgress(shiftOn(saturday), saturday, 18 * 60)).not.toBeNull();
    expect(nowProgress(shiftOn(saturday), saturday, 18 * 60 - 1)).toBeNull();
    expect(nowProgress(shiftOn(saturday), saturday, 20 * 60 + 30)).toBeNull();
  });

  it("is only today's meeting of a weekly event", () => {
    expect(nowProgress(shiftOn("2026-10-31"), saturday, 19 * 60)).toBeNull();
  });

  it("is never a canceled day", () => {
    const canceled = dayOf(skipDay(shift, saturday), saturday);
    expect(nowProgress(canceled, saturday, 19 * 60)).toBeNull();
  });

  it("is never homework, whose block only marks a due time", () => {
    const homework = dayOf(
      { ...shift, source: "canvas", category: "homework" },
      saturday,
    );
    expect(nowProgress(homework, saturday, 19 * 60)).toBeNull();
  });
});

describe("marking now in today's list", () => {
  // Tuesday, Oct 20: MATH 221 13:00–14:20 and a made-up 16:00 meeting.
  const tuesday = "2026-10-20";
  const meeting = manualEventFromInput({
    ...retailShift,
    title: "Team meeting",
    category: "meeting",
    date: tuesday,
    startTime: "16:00",
    endTime: "17:00",
    repeatsWeekly: false,
  });
  const classes = parseClassSchedule(sampleSchedule);
  const day = (events: ScheduleEvent[]) => occurrencesOn(events, tuesday);
  const slotAt = (events: ScheduleEvent[], hour: number) =>
    nowSlot(day(events), tuesday, hour * 60);

  it("goes between the class that ended and the next event", () => {
    const slot = slotAt([...classes, meeting], 15);
    expect(slot?.index).toBe(1);
    expect(slot?.next?.title).toBe("Team meeting");
  });

  it("goes first before the day starts, and last after it ends", () => {
    expect(slotAt([...classes, meeting], 8)?.index).toBe(0);
    expect(slotAt([...classes, meeting], 18)).toEqual({ index: 2 });
  });

  it("isn't shown while an event is happening; that event is marked instead", () => {
    expect(slotAt([...classes, meeting], 13.5)).toBeNull();
  });

  it("skips a canceled event when saying what's next", () => {
    const canceled = skipDay(meeting, tuesday);
    expect(slotAt([...classes, canceled], 15)?.next).toBeUndefined();
  });
});

describe("which time zone an event is on", () => {
  const shift = manualEventFromInput(retailShift, "shift");
  const champaign = { address: "512 E Green St", timeZone: "America/Chicago" };

  it("is its own, when it has one", () => {
    const inChina = { ...shift, timeZone: "Asia/Shanghai" };
    expect(eventTimeZone(inChina, champaign, "Europe/London")).toBe(
      "Asia/Shanghai",
    );
  });

  it("is the apartment's for one saved before events kept their own", () => {
    expect(eventTimeZone(shift, champaign, "Asia/Shanghai")).toBe(
      "America/Chicago",
    );
  });

  it("is the fallback with no apartment time zone, or a made-up one", () => {
    expect(eventTimeZone(shift, { address: "" }, "Asia/Shanghai")).toBe(
      "Asia/Shanghai",
    );
    expect(
      eventTimeZone(
        { ...shift, timeZone: "Champaign/Campus" },
        champaign,
        "UTC",
      ),
    ).toBe("America/Chicago");
  });
});

describe("giving events their time zones", () => {
  const shift = {
    ...manualEventFromInput(retailShift, "shift"),
    timeZone: "America/Chicago",
  };

  it("puts something just added in China on China time", () => {
    const dinner = manualEventFromInput(
      { ...retailShift, title: "Dinner" },
      "dinner",
    );
    const [, added] = withTimeZones([shift], [shift, dinner], "Asia/Shanghai");
    expect(added.timeZone).toBe("Asia/Shanghai");
  });

  it("keeps a Champaign event on Champaign time when it's edited in China", () => {
    // Editing rebuilds the event from the form, without its time zone.
    const edited = manualEventFromInput(
      { ...retailShift, title: "Retail (close)" },
      "shift",
    );
    const [kept] = withTimeZones([shift], [edited], "Asia/Shanghai");
    expect(kept).toMatchObject({
      title: "Retail (close)",
      timeZone: "America/Chicago",
    });
  });

  it("changes nothing when every event already has one", () => {
    const events = [shift];
    expect(withTimeZones(events, events, "Asia/Shanghai")).toBe(events);
  });
});

describe("showing events on the phone's clock", () => {
  const champaign = { address: "512 E Green St", timeZone: "America/Chicago" };
  const inChina = { here: "Asia/Shanghai", home: champaign };
  // ECON 202, Mon and Wed 14:00-15:20 Champaign time, through Dec 9.
  const econ: ScheduleEvent = {
    id: "econ",
    source: "import",
    category: "class",
    title: "Microeconomic Principles",
    courseCode: "ECON 202",
    date: "2026-08-24",
    startTime: "14:00",
    endTime: "15:20",
    timeZone: "America/Chicago",
    repeat: { weekdays: [1, 3], untilDate: "2026-12-09" },
  };
  const dinner = {
    ...manualEventFromInput(
      {
        ...retailShift,
        title: "Dinner",
        date: "2026-12-03",
        startTime: "19:00",
        endTime: "21:00",
        repeatsWeekly: false,
      },
      "dinner",
    ),
    timeZone: "Asia/Shanghai",
  };
  const shown = (date: string) =>
    occurrencesOn([econ, dinner], date, inChina).map(
      (occurrence) =>
        `${occurrence.name} ${occurrence.startTime}-${occurrence.endTime}`,
    );

  it("moves a Wednesday 14:00 Champaign class to 4:00 Thursday in China", () => {
    expect(shown("2026-12-02")).toEqual([]);
    expect(shown("2026-12-03")).toEqual([
      "ECON 202 04:00-05:20",
      "Dinner 19:00-21:00",
    ]);
  });

  it("follows Champaign's daylight saving time: 3:00 in China before Nov 1", () => {
    // Wednesday Oct 28 at 14:00 CDT is 3:00 Thursday Oct 29 in China.
    expect(shown("2026-10-29")).toEqual(["ECON 202 03:00-04:20"]);
  });

  it("keeps the class's own day and time, and names its clock", () => {
    const [class_] = occurrencesOn([econ], "2026-12-03", inChina);
    expect(class_.own).toEqual({
      date: "2026-12-02",
      startTime: "14:00",
      endTime: "15:20",
      timeZone: "America/Chicago",
    });
    expect(ownTimeText(class_)).toBe("Wed 14:00 Central Time");
    // Changes go to Wednesday on Champaign's clock.
    expect(ownOccurrence(class_)).toMatchObject({
      date: "2026-12-02",
      startTime: "14:00",
    });
  });

  it("leaves everything where it was at home", () => {
    const atHome = { here: "America/Chicago", home: champaign };
    const [class_] = occurrencesOn([econ], "2026-12-02", atHome);
    expect(class_).toMatchObject({ date: "2026-12-02", startTime: "14:00" });
    expect(class_.own).toBeUndefined();
    expect(ownTimeText(class_)).toBeNull();
  });

  it("shows nothing on a day the class was deleted on its own clock", () => {
    const withDeleted = {
      ...econ,
      dayChanges: { "2026-12-02": { deleted: true } },
    };
    expect(occurrencesOn([withDeleted], "2026-12-03", inChina)).toEqual([]);
  });

  it("turns a drag in China back into Champaign time", () => {
    const [class_] = occurrencesOn([econ], "2026-12-03", inChina);
    // Dragged to 6:00-7:20 Thursday in China: 16:00-17:20 Wednesday in Champaign.
    expect(
      landingOnOwnClock(
        class_,
        { date: "2026-12-03", startTime: "06:00", endTime: "07:20" },
        "Asia/Shanghai",
      ),
    ).toEqual({ date: "2026-12-02", startTime: "16:00", endTime: "17:20" });
    // 13:30-14:30 in China crosses midnight in Champaign, so it can't land.
    expect(
      landingOnOwnClock(
        class_,
        { date: "2026-12-03", startTime: "13:30", endTime: "14:30" },
        "Asia/Shanghai",
      ),
    ).toBeNull();
  });
});
