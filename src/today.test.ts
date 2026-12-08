import { describe, expect, it, vi } from "vitest";
import type { BusAnswer, BusQuery, BusTrip } from "./busTypes";
import { toMinutes } from "./dates";
import { placeOf, tripStart, walkPlan } from "./directions";
import { taskFromInput } from "./homework";
import {
  manualEventFromInput,
  occurrencesOn,
  skipDay,
  type Occurrence,
} from "./schedule";
import {
  createBusCache,
  leaveAdvice,
  nextLabel,
  noWalkNote,
  planToday,
  type BusState,
} from "./today";
import type { Category, Home, ScheduleEvent } from "./types";
import type { Forecast } from "./weather";

const THURSDAY = "2026-11-19";
const FRIDAY = "2026-11-20";
const MONDAY = "2026-11-23";

function event(
  title: string,
  date: string,
  startTime: string,
  endTime: string,
  location: string,
  category: Category = "class",
): ScheduleEvent {
  return manualEventFromInput({
    title,
    category,
    date,
    startTime,
    endTime,
    location,
    repeatsWeekly: false,
  });
}

/** Mark's Thursday: ECON 202, then REL 110 and MATH 225 with 10 minutes between them. */
const econ = event("ECON 202", THURSDAY, "11:00", "12:20", "Wohlers Hall 141");
const religion = event(
  "REL 110",
  THURSDAY,
  "14:00",
  "14:50",
  "Davenport Hall 109",
);
const math = event("MATH 225", THURSDAY, "15:00", "15:50", "CIF 4029");
const thursday = [econ, religion, math];

/** A made-up apartment on Green Street, a 12 minute walk from Wohlers Hall. */
const home: Home = {
  address: "512 E Green St, Champaign",
  location: { latitude: 40.1105641, longitude: -88.2314575 },
};

const names = (occurrences: Occurrence[]) =>
  occurrences.map((occurrence) => occurrence.name);

const planAt = (time: string, events = thursday, today = THURSDAY) =>
  planToday(events, today, toMinutes(time));

describe("what the Today screen shows", () => {
  it("puts the first class next in the morning, with the rest of the day after it", () => {
    const plan = planAt("10:20");
    expect(plan.now).toBeNull();
    expect(plan.next?.name).toBe("ECON 202");
    expect(names(plan.later)).toEqual(["REL 110", "MATH 225"]);
  });

  it("during a class, shows it as now and the class after it as next", () => {
    const plan = planAt("14:20");
    expect(plan.now?.name).toBe("REL 110");
    expect(plan.next?.name).toBe("MATH 225");
    expect(plan.later).toEqual([]);
  });

  it("counts a class as now from the minute it starts", () => {
    const plan = planAt("11:00");
    expect(plan.now?.name).toBe("ECON 202");
    expect(plan.next?.name).toBe("REL 110");
  });

  it("after the last class, shows tomorrow's first event (Mark's choice)", () => {
    const shift = event(
      "Retail shift",
      FRIDAY,
      "09:00",
      "13:00",
      "Illini Union",
      "work",
    );
    const plan = planAt("16:00", [...thursday, shift]);
    expect(plan.next?.name).toBe("Retail shift");
    expect(plan.next?.date).toBe(FRIDAY);
    expect(plan.later).toEqual([]);
  });

  it("on a Friday night, looks past the weekend to Monday", () => {
    const monday = event("REL 110", MONDAY, "10:00", "10:50", "Gregory Hall");
    expect(planAt("21:00", [monday], FRIDAY).next?.date).toBe(MONDAY);
  });

  it("has nothing next when the next two weeks are empty", () => {
    const finals = event(
      "Final",
      "2026-12-14",
      "08:00",
      "11:00",
      "Foellinger Auditorium",
      "exam",
    );
    expect(planAt("16:00", [...thursday, finals]).next).toBeNull();
  });

  it("leaves out homework, canceled days, and kinds of events switched off", () => {
    const task = taskFromInput({
      title: "Problem set",
      date: THURSDAY,
      dueTime: "10:30",
    });
    expect(planAt("10:00", [task, econ]).next?.name).toBe("ECON 202");
    expect(
      planAt("10:20", [skipDay(econ, THURSDAY), religion]).next?.name,
    ).toBe("REL 110");
    const hidden = new Set<Category>(["class"]);
    expect(
      planToday(thursday, THURSDAY, toMinutes("10:20"), hidden).next,
    ).toBeNull();
  });
});

describe("the label above the big card", () => {
  it("says Next today, Tomorrow for tomorrow, and the day after that", () => {
    expect(nextLabel(THURSDAY, THURSDAY)).toBe("Next");
    expect(nextLabel(FRIDAY, THURSDAY)).toBe("Tomorrow");
    expect(nextLabel(MONDAY, THURSDAY)).toBe("Monday, Nov 23");
  });
});

/** Rain chances for the hour ending at 11:00, when Mark walks to ECON 202. */
function forecastWith(chance: number): Forecast {
  return {
    hours: new Map([[`${THURSDAY}T11:00`, { chance, snow: false }]]),
    days: new Map(),
  };
}

/** A made-up 13 Silver that gets Mark to Wohlers Hall in time. */
const silver: BusTrip = {
  route: "13 Silver",
  routeColor: "9e9e9e",
  boardStop: "Illini Union",
  boardTime: "10:48",
  alightStop: "Wohlers Hall",
  alightTime: "10:53",
  walkToStopMinutes: 4,
  walkFromStopMinutes: 1,
  leaveBy: "10:41",
  doorToDoorMinutes: 13,
};
const busFound: BusAnswer = { status: "found", trip: silver };

function adviceAt(
  target: ScheduleEvent,
  time: string,
  forecast: Forecast | null = null,
  bus: BusState | null = null,
  events = thursday,
) {
  const occurrence = occurrencesOn(events, target.date).find(
    (candidate) => candidate.event.id === target.id,
  )!;
  const start = tripStart(events, occurrence, home);
  const walk = walkPlan(occurrence, placeOf(occurrence)!, start, forecast)!;
  return leaveAdvice(occurrence, start, walk, bus, THURSDAY, toMinutes(time));
}

describe("when and how to leave", () => {
  it("says when to leave home, how long the walk is, and the weather", () => {
    expect(adviceAt(econ, "10:20", forecastWith(10))).toEqual({
      headline: "Leave by 10:43",
      how: "12 min walk",
      from: null,
      urgent: false,
      bus: null,
      weather: "Rain unlikely (10%), so walk.",
      wet: false,
    });
  });

  it("says to leave now once leave-by has passed", () => {
    const advice = adviceAt(econ, "10:45");
    expect(advice.headline).toBe("Leave now");
    expect(advice.urgent).toBe(true);
  });

  it("between classes with no time to spare, says to leave right after the earlier one", () => {
    const during = adviceAt(math, "14:20");
    expect(during.headline).toBe("Leave right after REL 110");
    expect(during.from).toBe("Davenport Hall 109");
    expect(during.how).toMatch(/^\d+ min walk$/);
    expect(adviceAt(math, "14:50").headline).toBe("Leave now");
  });

  it("on a wet day, takes the bus when one fits", () => {
    expect(adviceAt(econ, "10:20", forecastWith(80), busFound)).toEqual({
      headline: "Leave by 10:41",
      how: "13 Silver at 10:48",
      from: "Illini Union",
      urgent: false,
      bus: silver,
      weather: "Rain likely (80%), so take the bus and stay dry.",
      wet: true,
    });
  });

  it("keeps the walk while buses are being checked, and says so", () => {
    const advice = adviceAt(econ, "10:20", forecastWith(80), "checking");
    // The 12 minute walk takes 2 more in the rain.
    expect(advice.headline).toBe("Leave by 10:41");
    expect(advice.how).toBe("14 min walk (+2 for rain)");
    expect(advice.weather).toBe("Rain likely (80%). Checking buses…");
  });

  it("walks when the bus has already left, no bus fits, or buses can't be loaded", () => {
    // The bus and the walk in the rain both leave at 10:41.
    const left = adviceAt(econ, "10:41", forecastWith(80), busFound);
    expect(left.headline).toBe("Leave now");
    expect(left.how).toBe("14 min walk (+2 for rain)");
    expect(left.bus).toBeNull();
    expect(left.weather).toBe("Rain likely (80%), but no bus fits, so walk.");
    expect(
      adviceAt(econ, "10:20", forecastWith(80), { status: "none" }).weather,
    ).toBe("Rain likely (80%), but no bus fits, so walk.");
    expect(adviceAt(econ, "10:20", forecastWith(80), "failed").weather).toBe(
      "Rain likely (80%).",
    );
  });

  it("doesn't hurry an event on another day", () => {
    const friday = event("ECON 202", FRIDAY, "11:00", "12:20", "Wohlers Hall");
    const advice = adviceAt(friday, "23:00", null, null, [friday]);
    expect(advice.headline).toBe("Leave by 10:43");
    expect(advice.urgent).toBe(false);
  });
});

describe("when there's no walking time", () => {
  const place = { label: "Lincoln Hall", query: "Lincoln Hall" };

  it("says why, the way Getting there does", () => {
    expect(noWalkNote({ kind: "current-location" }, place)).toBe(
      "Set your apartment to see when to leave.",
    );
    expect(noWalkNote({ kind: "home", address: home.address }, place)).toBe(
      "Your apartment isn't on the map yet, so there's no walking time.",
    );
    expect(
      noWalkNote(
        { kind: "home", address: home.address, location: home.location },
        place,
      ),
    ).toBe("No walking time for this place yet.");
  });

  it("needs no walk in the same building, and says nothing for an event with no place", () => {
    const [earlier] = occurrencesOn(thursday, THURSDAY);
    expect(noWalkNote({ kind: "same-building", from: earlier }, place)).toBe(
      "Same building as ECON 202, so no walk.",
    );
    expect(noWalkNote({ kind: "current-location" }, null)).toBeNull();
  });
});

describe("asking about buses for the Today screen", () => {
  const query: BusQuery = {
    from: home.location!,
    to: { latitude: 40.1037, longitude: -88.2291 },
    date: THURSDAY,
    arriveBy: "10:55",
  };

  it("asks once and shows the answer when it comes", async () => {
    const fetchTrip = vi.fn(async () => busFound);
    const onAnswer = vi.fn();
    const busFor = createBusCache(fetchTrip, onAnswer, () => 0);
    expect(busFor(query)).toBe("checking");
    expect(busFor(query)).toBe("checking");
    await vi.waitFor(() => expect(onAnswer).toHaveBeenCalledOnce());
    expect(busFor(query)).toEqual(busFound);
    expect(fetchTrip).toHaveBeenCalledOnce();
  });

  it("asks at most every 15 minutes, however often the screen redraws", () => {
    let clock = 0;
    const fetchTrip = vi.fn(async () => busFound);
    const busFor = createBusCache(
      fetchTrip,
      () => {},
      () => clock,
    );
    for (let minute = 0; minute < 60; minute++) {
      clock = minute * 60_000;
      busFor(query);
    }
    // At 0, 15, 30, and 45 minutes: 4 times an hour instead of 60.
    expect(fetchTrip).toHaveBeenCalledTimes(4);
  });

  it("says when buses couldn't be loaded", async () => {
    const onAnswer = vi.fn();
    const busFor = createBusCache(
      async () => {
        throw new Error("offline");
      },
      onAnswer,
      () => 0,
    );
    busFor(query);
    await vi.waitFor(() => expect(onAnswer).toHaveBeenCalledOnce());
    expect(busFor(query)).toBe("failed");
  });
});

describe("Today on a trip", () => {
  // ECON 202 on Wednesday at 14:00 Champaign time is 4:00 Thursday in China.
  const econ: ScheduleEvent = {
    id: "econ",
    source: "import",
    category: "class",
    title: "Microeconomic Principles",
    courseCode: "ECON 202",
    date: "2026-12-02",
    startTime: "14:00",
    endTime: "15:20",
    timeZone: "America/Chicago",
  };
  const inChina = {
    here: "Asia/Shanghai",
    home: { address: "512 E Green St", timeZone: "America/Chicago" },
  };

  it("counts down on the phone's clock: at 3:50 in China, it's next, at 4:00", () => {
    const plan = planToday(
      [econ],
      "2026-12-03",
      toMinutes("03:50"),
      new Set(),
      new Set(),
      inChina,
    );
    expect(plan.next).toMatchObject({ name: "ECON 202", startTime: "04:00" });
  });
});
