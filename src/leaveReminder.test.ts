import { describe, expect, it, vi } from "vitest";
import type { BusAnswer, BusTrip } from "./busTypes";
import { toMinutes } from "./dates";
import { taskFromInput } from "./homework";
import { leaveRemindersDue, sentKeysToKeep } from "./leaveReminder";
import { deleteDay, manualEventFromInput, skipDay } from "./schedule";
import type { Home, ScheduleEvent } from "./types";
import type { Forecast } from "./weather";

const TUESDAY = "2026-10-20";

function event(
  title: string,
  startTime: string,
  endTime: string,
  location: string,
): ScheduleEvent {
  return manualEventFromInput({
    title,
    category: "class",
    date: TUESDAY,
    startTime,
    endTime,
    location,
    repeatsWeekly: false,
  });
}

/** A made-up apartment on Green Street, a 12 minute walk from Wohlers Hall. */
const home: Home = {
  address: "512 E Green St, Champaign",
  location: { latitude: 40.1105641, longitude: -88.2314575 },
};

/** Starts 11:00, so leave by 10:43 and hear about it from 10:33. */
const econ = event("ECON 202", "11:00", "12:20", "Wohlers Hall 141");

const dueAt = (time: string, events = [econ], from = home) =>
  leaveRemindersDue(events, from, TUESDAY, toMinutes(time));

describe("leave reminders", () => {
  it("come 10 minutes before leave-by, saying when to go and how far it is", () => {
    expect(dueAt("10:32")).toEqual([]);
    expect(dueAt("10:33")).toEqual([
      {
        key: `${TUESDAY} 11:00 ${econ.id}`,
        title: "Leave by 10:43 for ECON 202",
        body: "12 min walk to Wohlers Hall 141 · starts 11:00",
        url: `/?open=event&id=${econ.id}&date=${TUESDAY}`,
      },
    ]);
  });

  it("say to leave now once leave-by has passed, and stop when the event starts", () => {
    expect(dueAt("10:43")[0].title).toBe("Leave now for ECON 202");
    expect(dueAt("10:59")).toHaveLength(1);
    expect(dueAt("11:00")).toEqual([]);
  });

  it("only look at today", () => {
    expect(
      leaveRemindersDue([econ], home, "2026-10-21", toMinutes("10:40")),
    ).toEqual([]);
  });

  it("skip a canceled day and a deleted one", () => {
    expect(dueAt("10:40", [skipDay(econ, TUESDAY)])).toEqual([]);
    expect(dueAt("10:40", [deleteDay(econ, TUESDAY)])).toEqual([]);
  });

  it("skip homework, which has nowhere to walk to", () => {
    const task = taskFromInput({
      title: "Problem set",
      date: TUESDAY,
      dueTime: "11:00",
    });
    expect(dueAt("10:40", [task])).toEqual([]);
  });

  it("come between classes too, walking from the earlier class and aiming 5 minutes early", () => {
    // ECON 202 ends 12:20; Wohlers to CIF is a 15 minute walk, so leave by 12:40.
    const cs124 = event("CS 124", "13:00", "13:50", "CIF 4029");
    const all = [econ, cs124];
    expect(dueAt("12:29", all)).toEqual([]);
    expect(dueAt("12:30", all)).toEqual([
      {
        key: `${TUESDAY} 13:00 ${cs124.id}`,
        title: "Leave by 12:40 for CS 124",
        body: "15 min walk from Wohlers Hall 141 to CIF 4029 · starts 13:00",
        url: `/?open=event&id=${cs124.id}&date=${TUESDAY}`,
      },
    ]);
  });

  it("say to leave when the earlier class ends if there's no time to spare", () => {
    // 18 minutes between classes is less than the 15 minute walk plus 5 early.
    const cs124 = event("CS 124", "12:38", "13:30", "CIF 4029");
    const all = [econ, cs124];
    expect(dueAt("12:10", all)[0].title).toBe("Leave by 12:20 for CS 124");
    expect(dueAt("12:20", all)[0].title).toBe("Leave now for CS 124");
  });

  it("stay quiet between classes in the same building", () => {
    const office = event("Office hours", "12:30", "13:00", "Wohlers Hall 220");
    expect(dueAt("12:25", [econ, office])).toEqual([]);
  });

  it("treat a class after one with no location as leaving from the apartment", () => {
    const meeting = event("Club meeting", "10:00", "10:50", "");
    expect(dueAt("10:33", [meeting, econ])).toEqual([
      expect.objectContaining({
        title: "Leave by 10:43 for ECON 202",
        body: "12 min walk to Wohlers Hall 141 · starts 11:00",
      }),
    ]);
  });

  it("skip places the app can't find on the map", () => {
    expect(
      dueAt("10:40", [event("Shift", "11:00", "15:00", "Target")]),
    ).toEqual([]);
  });

  it("stay quiet until the apartment is on the map", () => {
    expect(dueAt("10:40", [econ], { address: "" })).toEqual([]);
    expect(dueAt("10:40", [econ], { address: "512 E Green St" })).toEqual([]);
  });
});

describe("leave reminders on rainy and snowy days", () => {
  /** A made-up bus for ECON 202: board 10:40, so leave the apartment by 10:35. */
  const bus22: BusTrip = {
    route: "22 Illini",
    routeColor: "5A1D5A",
    boardStop: "Green & Wright",
    boardTime: "10:40",
    alightStop: "Gregory & Wright",
    alightTime: "10:49",
    walkToStopMinutes: 3,
    walkFromStopMinutes: 2,
    leaveBy: "10:35",
    doorToDoorMinutes: 16,
  };
  const found: BusAnswer = { status: "found", trip: bus22 };

  /** One hour of forecast; "11:00" covers the walk to ECON 202 (10:43 to 11:00). */
  const forecastAt = (
    chance: number,
    snow = false,
    hour = "11:00",
  ): Forecast => ({
    hours: new Map([[`${TUESDAY}T${hour}`, { chance, snow }]]),
    days: new Map(),
  });

  function dueIn(
    weather: Forecast | null,
    time: string,
    bus: BusAnswer | null = found,
    events = [econ],
  ) {
    const planBus = vi.fn(() => bus);
    const reminders = leaveRemindersDue(
      events,
      home,
      TUESDAY,
      toMinutes(time),
      {
        forecast: weather,
        planBus,
      },
    );
    return { reminders, planBus };
  }

  it("are for the bus when rain is likely, 10 minutes before the bus leaves", () => {
    expect(dueIn(forecastAt(80), "10:24").reminders).toEqual([]);
    expect(dueIn(forecastAt(80), "10:25").reminders).toEqual([
      {
        key: `${TUESDAY} 11:00 ${econ.id}`,
        title: "Leave by 10:35 for ECON 202",
        body: "Rain likely (80%) · 22 Illini from Green & Wright at 10:40 · starts 11:00",
        url: `/?open=event&id=${econ.id}&date=${TUESDAY}`,
      },
    ]);
  });

  it("say snow when it's snow", () => {
    expect(dueIn(forecastAt(70, true), "10:25").reminders[0].body).toBe(
      "Snow likely (70%) · 22 Illini from Green & Wright at 10:40 · starts 11:00",
    );
  });

  it("stay walking when rain is unlikely, without looking up buses", () => {
    const { reminders, planBus } = dueIn(forecastAt(30), "10:33");
    expect(reminders[0]).toMatchObject({
      title: "Leave by 10:43 for ECON 202",
      body: "12 min walk to Wohlers Hall 141 · starts 11:00",
    });
    expect(planBus).not.toHaveBeenCalled();
  });

  it("stay walking when the forecast can't be had", () => {
    expect(dueIn(null, "10:33").reminders[0].body).toBe(
      "12 min walk to Wohlers Hall 141 · starts 11:00",
    );
  });

  it("stay walking, saying rain is likely, when no bus fits or none can be planned", () => {
    // The 12 minute walk takes 2 more in the rain, so leave by 10:41, not 10:43.
    for (const bus of [{ status: "none" } as const, null]) {
      expect(dueIn(forecastAt(80), "10:30", bus).reminders).toEqual([]);
      expect(dueIn(forecastAt(80), "10:31", bus).reminders[0]).toMatchObject({
        title: "Leave by 10:41 for ECON 202",
        body: "Rain likely (80%) · 14 min walk (+2 for rain) to Wohlers Hall 141 · starts 11:00",
      });
    }
  });

  it("come earlier for a walk in the snow, which takes a quarter longer", () => {
    // 12 minutes and 3 more for snow: leave by 10:40, so the reminder is at 10:30.
    const noBus = { status: "none" } as const;
    expect(dueIn(forecastAt(70, true), "10:29", noBus).reminders).toEqual([]);
    expect(
      dueIn(forecastAt(70, true), "10:30", noBus).reminders[0],
    ).toMatchObject({
      title: "Leave by 10:40 for ECON 202",
      body: "Snow likely (70%) · 15 min walk (+3 for snow) to Wohlers Hall 141 · starts 11:00",
    });
  });

  it("go back to walking once the bus has left", () => {
    expect(dueIn(forecastAt(80), "10:36").reminders[0]).toMatchObject({
      title: "Leave by 10:41 for ECON 202",
      body: "Rain likely (80%) · 14 min walk (+2 for rain) to Wohlers Hall 141 · starts 11:00",
    });
  });

  it("walk between classes when the only bus leaves before the earlier class ends", () => {
    // ECON 202 ends 12:20; CS 124 at 13:00 is a walk from 12:40 (the 13:00 hour),
    // and 2 minutes longer in the rain.
    const cs124 = event("CS 124", "13:00", "13:50", "CIF 4029");
    const early: BusAnswer = {
      status: "found",
      trip: { ...bus22, leaveBy: "12:15", boardTime: "12:20" },
    };
    const { reminders } = dueIn(
      forecastAt(80, false, "13:00"),
      "12:30",
      early,
      [econ, cs124],
    );
    expect(reminders).toEqual([
      expect.objectContaining({
        title: "Leave by 12:38 for CS 124",
        body: "Rain likely (80%) · 17 min walk (+2 for rain) from Wohlers Hall 141 to CIF 4029 · starts 13:00",
      }),
    ]);
  });
});

describe("leave reminders with Google's bus", () => {
  const rain: Forecast = {
    hours: new Map([[`${TUESDAY}T11:00`, { chance: 80, snow: false }]]),
    days: new Map(),
  };
  /** Leaves at 10:50, later than the 10:41 walk in the rain, so it's only known when the walk is due. */
  const googleBus: BusAnswer = {
    status: "found",
    trip: {
      route: "4",
      routeColor: "C28E0E",
      boardStop: "Grant & State",
      boardTime: "10:53",
      alightStop: "Sixth & Gregory",
      alightTime: "10:56",
      walkToStopMinutes: 1,
      walkFromStopMinutes: 2,
      leaveBy: "10:50",
      doorToDoorMinutes: 8,
      source: "google",
    },
  };
  // Like the server: Google answers only once the walking reminder is due.
  const planBus = vi.fn((_query: unknown, walkDue: boolean) =>
    walkDue ? googleBus : null,
  );
  const dueWithGoogle = (time: string, sent: string[] = []) =>
    leaveRemindersDue([econ], home, TUESDAY, toMinutes(time), {
      forecast: rain,
      planBus,
      sent: new Set(sent),
    });

  it("go out as soon as the walking reminder is due, naming Google's bus with its credit", () => {
    expect(dueWithGoogle("10:30")).toEqual([]);
    expect(dueWithGoogle("10:31")).toEqual([
      expect.objectContaining({
        title: "Leave by 10:50 for ECON 202",
        body: "Rain likely (80%) · 4 from Grant & State at 10:53 (Google Maps) · starts 11:00",
      }),
    ]);
  });

  it("skip a reminder already sent, without asking about its bus", () => {
    planBus.mockClear();
    expect(dueWithGoogle("10:35", [`${TUESDAY} 11:00 ${econ.id}`])).toEqual([]);
    expect(planBus).not.toHaveBeenCalled();
  });
});

describe("leave reminders at another school", () => {
  /** A made-up apartment in West Lafayette, near Purdue. */
  const purdueHome: Home = {
    address: "101 N Grant St, West Lafayette, IN",
    location: { latitude: 40.4239, longitude: -86.9083 },
  };
  const lawson = event(
    "CS 18000",
    "09:30",
    "10:20",
    "Lawson Computer Science Building B151",
  );
  const lookedUp = {
    near: "40.4,-86.9",
    found: {
      "lawson computer science building": {
        location: { latitude: 40.4277, longitude: -86.9168 },
        address: "305 North University Street, West Lafayette, Indiana",
      },
    },
  };

  it("come for a class in a building looked up on the map", () => {
    const due = leaveRemindersDue(
      [lawson],
      purdueHome,
      TUESDAY,
      toMinutes("09:20"),
      undefined,
      lookedUp,
    );
    expect(due).toHaveLength(1);
    expect(due[0].body).toMatch(
      /min walk to Lawson Computer Science Building B151 · starts 9:30$/,
    );
  });

  it("don't come while the building hasn't been found", () => {
    expect(
      leaveRemindersDue([lawson], purdueHome, TUESDAY, toMinutes("09:20")),
    ).toEqual([]);
  });
});

describe("remembering which leave reminders went out", () => {
  it("keeps today's and tomorrow's, adds the new ones, and drops earlier days'", () => {
    expect(
      sentKeysToKeep(
        [
          "2026-10-19 11:00 a",
          `${TUESDAY} 09:00 b`,
          "2026-10-21 09:00 d remind 1440",
        ],
        [`${TUESDAY} 11:00 c`],
        TUESDAY,
      ),
    ).toEqual([
      `${TUESDAY} 09:00 b`,
      "2026-10-21 09:00 d remind 1440",
      `${TUESDAY} 11:00 c`,
    ]);
  });
});
