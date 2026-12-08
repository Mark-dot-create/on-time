import { describe, expect, it } from "vitest";
import { toMinutes } from "./dates";
import { eventRemindersDue, reminderLabel } from "./eventReminder";
import { parseClassSchedule } from "./ics";
import {
  manualEventFromInput,
  occurrencesOn,
  replaceImportedClasses,
  seriesFields,
  skipDay,
  updateDay,
  updateSeries,
} from "./schedule";
import type { ScheduleEvent } from "./types";
import sampleSchedule from "./test-fixtures/sample-schedule.ics?raw";

const THURSDAY = "2026-11-19";
const FRIDAY = "2026-11-20";

const midterm = manualEventFromInput({
  title: "ECON 202 Midterm",
  category: "exam",
  date: THURSDAY,
  startTime: "19:00",
  endTime: "21:00",
  location: "Lincoln Hall 1092",
  repeatsWeekly: false,
  reminderMinutes: 15,
});

const at = (time: string) => toMinutes(time);

describe("event reminders", () => {
  it("come at the chosen time before the start, not earlier", () => {
    expect(eventRemindersDue([midterm], THURSDAY, at("18:44"))).toEqual([]);
    expect(eventRemindersDue([midterm], THURSDAY, at("18:45"))).toEqual([
      {
        key: `${THURSDAY} 19:00 ${midterm.id} remind 15`,
        title: "ECON 202 Midterm starts in 15 min",
        body: "Exam · 19:00–21:00 · Lincoln Hall 1092",
        url: `/?open=event&id=${midterm.id}&date=${THURSDAY}`,
      },
    ]);
  });

  it("still go out once if the server was late, saying how long is left", () => {
    const [late] = eventRemindersDue([midterm], THURSDAY, at("18:52"));
    expect(late.title).toBe("ECON 202 Midterm starts in 8 min");
    expect(
      eventRemindersDue([midterm], THURSDAY, at("18:53"), new Set([late.key])),
    ).toEqual([]);
  });

  it("stop once the event has started", () => {
    expect(eventRemindersDue([midterm], THURSDAY, at("19:01"))).toEqual([]);
  });

  it("can be at the start time itself", () => {
    const atStart = { ...midterm, reminderMinutes: 0 };
    expect(eventRemindersDue([atStart], THURSDAY, at("18:59"))).toEqual([]);
    expect(eventRemindersDue([atStart], THURSDAY, at("19:00"))[0].title).toBe(
      "ECON 202 Midterm starts now",
    );
  });

  it("can come the day before", () => {
    const dayBefore = { ...midterm, date: FRIDAY, reminderMinutes: 24 * 60 };
    expect(eventRemindersDue([dayBefore], THURSDAY, at("18:59"))).toEqual([]);
    const [reminder] = eventRemindersDue([dayBefore], THURSDAY, at("19:00"));
    expect(reminder.title).toBe("ECON 202 Midterm starts tomorrow at 19:00");
    // Filed under the event's own day, so it's remembered until then.
    expect(reminder.key.startsWith(`${FRIDAY} `)).toBe(true);
  });

  it("cross midnight when it's close", () => {
    const early = { ...midterm, date: FRIDAY, startTime: "00:30" };
    expect(
      eventRemindersDue(
        [{ ...early, reminderMinutes: 60 }],
        THURSDAY,
        at("23:40"),
      )[0].title,
    ).toBe("ECON 202 Midterm starts in 50 min");
  });

  it("aren't sent for events without one, or for a canceled day", () => {
    const { reminderMinutes: _none, ...plain } = midterm;
    expect(eventRemindersDue([plain], THURSDAY, at("18:50"))).toEqual([]);
    const weekly: ScheduleEvent = {
      ...midterm,
      repeat: { weekdays: [4] },
    };
    expect(
      eventRemindersDue([skipDay(weekly, THURSDAY)], THURSDAY, at("18:50")),
    ).toEqual([]);
  });

  it("ignore a damaged saved value", () => {
    const damaged = { ...midterm, reminderMinutes: -5 };
    expect(eventRemindersDue([damaged], THURSDAY, at("18:59"))).toEqual([]);
  });
});

describe("a reminder on a weekly class", () => {
  // MATH 221 meets Tuesdays and Thursdays, 13:00–14:15.
  const [calculus] = parseClassSchedule(sampleSchedule).filter(
    (event) => event.courseCode === "MATH 221",
  );
  const everyWeek = updateSeries(calculus, {
    ...seriesFields(calculus),
    reminderMinutes: 30,
  });

  it("can be set for every week", () => {
    const [reminder] = eventRemindersDue([everyWeek], THURSDAY, at("12:30"));
    expect(reminder.title).toBe("MATH 221 starts in 30 min");
  });

  it("can be turned off for one day, and other weeks keep it", () => {
    const [thursday] = occurrencesOn([everyWeek], THURSDAY);
    const offThatDay = updateDay(everyWeek, THURSDAY, {
      ...thursday,
      reminderMinutes: null,
    });
    expect(eventRemindersDue([offThatDay], THURSDAY, at("12:30"))).toEqual([]);
    expect(
      eventRemindersDue([offThatDay], "2026-12-03", at("12:30")),
    ).toHaveLength(1);
  });

  it("survives importing the schedule again", () => {
    const [reimported] = replaceImportedClasses(
      [everyWeek],
      parseClassSchedule(sampleSchedule),
    ).filter((event) => event.courseCode === "MATH 221");
    expect(seriesFields(reimported).reminderMinutes).toBe(30);
  });
});

describe("reminder labels", () => {
  it("read the way the form lists them", () => {
    expect(reminderLabel(null)).toBe("None");
    expect(reminderLabel(0)).toBe("At start");
    expect(reminderLabel(15)).toBe("15 min before");
    expect(reminderLabel(120)).toBe("2 h before");
    expect(reminderLabel(24 * 60)).toBe("1 day before");
  });
});
