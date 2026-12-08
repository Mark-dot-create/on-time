import { describe, expect, it, vi } from "vitest";
import {
  askAssistant,
  assistantCalendar,
  checkAssistantUsage,
  planAction,
} from "./assistant";
import type { AssistantAction } from "./assistantTypes";
import { deleteDay, occurrencesOn, skipDay } from "./schedule";
import type { ScheduleEvent } from "./types";

// Tuesday, Nov 3, 2026 is "today"; Thursday, Nov 5 is "this Thursday".
const religion: ScheduleEvent = {
  id: "class-rel",
  source: "import",
  category: "class",
  title: "World Religions",
  courseCode: "REL 110",
  location: "Lincoln Hall 1000",
  date: "2026-08-25",
  startTime: "14:00",
  endTime: "15:20",
  repeat: { weekdays: [2, 4], untilDate: "2026-12-09" },
};
const economics: ScheduleEvent = {
  id: "class-econ",
  source: "import",
  category: "class",
  title: "Economic Statistics I",
  courseCode: "ECON 202",
  date: "2026-08-25",
  startTime: "11:00",
  endTime: "12:20",
  repeat: { weekdays: [2, 4], untilDate: "2026-12-09" },
};
const homework: ScheduleEvent = {
  id: "hw-1",
  source: "canvas",
  category: "homework",
  title: "Homework 6",
  date: "2026-11-04",
  startTime: "23:09",
  endTime: "23:59",
};
const shift: ScheduleEvent = {
  id: "shift-1",
  source: "manual",
  category: "work",
  title: "Retail work",
  date: "2026-10-24",
  startTime: "10:00",
  endTime: "16:00",
  repeat: { weekdays: [6] },
};
const events = [religion, economics, homework, shift];
const { idsByRef } = assistantCalendar(events);
const refOf = (id: string) =>
  [...idsByRef].find(([, eventId]) => eventId === id)![0];

function plan(action: AssistantAction) {
  return planAction(action, events, idsByRef);
}

describe("what the AI is shown", () => {
  it("lists classes and Mark's own events, but never homework", () => {
    const calendar = assistantCalendar(events);
    expect(calendar.events.map((event) => event.name)).toEqual([
      "REL 110 · World Religions",
      "ECON 202 · Economic Statistics I",
      "Retail work",
    ]);
    expect(calendar.events[0]).toMatchObject({
      kind: "class",
      weekdays: [2, 4],
    });
    expect([...calendar.idsByRef.values()]).not.toContain("hw-1");
  });
});

describe("“add my ECON 202 midterm Nov 12 7–9pm”", () => {
  const midterm: AssistantAction = {
    type: "add_event",
    title: "ECON 202 Midterm",
    category: "exam",
    date: "2026-11-12",
    startTime: "19:00",
    endTime: "21:00",
  };

  it("shows a card for a red exam on Thursday evening", () => {
    const result = plan(midterm);
    expect(result.ok && result.change.card).toEqual({
      verb: "Add",
      category: "exam",
      title: "ECON 202 Midterm",
      when: "Thu, Nov 12 · 19:00–21:00",
    });
  });

  it("puts the exam on Nov 12 once Do it is tapped, and nothing else changes", () => {
    const result = plan(midterm);
    if (!result.ok) throw new Error(result.problem);
    const after = result.change.apply(events);
    expect(after.slice(0, events.length)).toEqual(events);
    expect(
      occurrencesOn(after, "2026-11-12").map(({ title, category }) => ({
        title,
        category,
      })),
    ).toContainEqual({ title: "ECON 202 Midterm", category: "exam" });
    expect(occurrencesOn(after, "2026-11-19")).not.toContainEqual(
      expect.objectContaining({ title: "ECON 202 Midterm" }),
    );
    expect(result.change.date).toBe("2026-11-12");
  });

  it("can add a class by hand too", () => {
    const result = plan({
      ...midterm,
      title: "CS 124 review",
      category: "class",
    });
    expect(result.ok && result.change.card.category).toBe("class");
  });

  it("refuses an exam that ends before it starts", () => {
    const result = plan({ ...midterm, startTime: "21:00", endTime: "19:00" });
    expect(result.ok).toBe(false);
  });
});

describe("“cancel REL 110 this Thursday”", () => {
  const cancelThursday: AssistantAction = {
    type: "cancel_day",
    eventRef: refOf("class-rel"),
    date: "2026-11-05",
  };

  it("shows a card for that one Thursday", () => {
    const result = plan(cancelThursday);
    expect(result.ok && result.change.card).toEqual({
      verb: "Cancel",
      category: "class",
      title: "REL 110 · World Religions",
      when: "Thu, Nov 5 · 14:00–15:20",
      detail: "Only this day",
    });
  });

  it("keeps Nov 5 on the calendar, crossed out, once Do it is tapped", () => {
    const result = plan(cancelThursday);
    if (!result.ok) throw new Error(result.problem);
    const after = result.change.apply(events);
    expect(religionOn(after, "2026-11-05")?.skipped).toBe(true);
    expect(religionOn(after, "2026-11-03")?.skipped).toBe(false);
    expect(religionOn(after, "2026-11-12")?.skipped).toBe(false);
  });

  it("says so when it's already canceled", () => {
    const canceled = [skipDay(religion, "2026-11-05"), economics];
    expect(planAction(cancelThursday, canceled, idsByRef)).toEqual({
      ok: false,
      problem: "REL 110 is already canceled on Thursday, Nov 5.",
    });
  });

  it("says so when the class doesn't meet that day", () => {
    const result = plan({ ...cancelThursday, date: "2026-11-04" });
    expect(result).toEqual({
      ok: false,
      problem: "REL 110 isn't on Wednesday, Nov 4.",
    });
  });
});

/** REL 110 on that day, or undefined when it isn't on the calendar that day. */
function religionOn(after: ScheduleEvent[], date: string) {
  return occurrencesOn(after, date).find(
    (occurrence) => occurrence.event.id === "class-rel",
  );
}

describe("“delete REL 110 this Thursday”", () => {
  const deleteThursday: AssistantAction = {
    type: "delete_day",
    eventRef: refOf("class-rel"),
    date: "2026-11-05",
  };

  it("shows a Delete card for only that day", () => {
    const result = plan(deleteThursday);
    expect(result.ok && result.change.card).toMatchObject({
      verb: "Delete",
      detail: "Only this day",
    });
  });

  it("takes only Nov 5 off the calendar", () => {
    const result = plan(deleteThursday);
    if (!result.ok) throw new Error(result.problem);
    const after = result.change.apply(events);
    expect(religionOn(after, "2026-11-05")).toBeUndefined();
    expect(religionOn(after, "2026-11-12")?.skipped).toBe(false);
  });

  it("says so when that day is already deleted", () => {
    const deleted = [deleteDay(religion, "2026-11-05"), economics];
    expect(planAction(deleteThursday, deleted, idsByRef)).toEqual({
      ok: false,
      problem: "REL 110 is already deleted on Thursday, Nov 5.",
    });
  });
});

describe("“REL 110 isn't canceled after all”", () => {
  const restoreThursday: AssistantAction = {
    type: "restore_day",
    eventRef: refOf("class-rel"),
    date: "2026-11-05",
  };

  it("brings back a deleted day", () => {
    const deleted = [deleteDay(religion, "2026-11-05"), economics];
    const result = planAction(restoreThursday, deleted, idsByRef);
    if (!result.ok) throw new Error(result.problem);
    expect(result.change.card).toEqual({
      verb: "Bring back",
      category: "class",
      title: "REL 110 · World Religions",
      when: "Thu, Nov 5 · 14:00–15:20",
      detail: "Was deleted",
    });
    const after = result.change.apply(deleted);
    expect(religionOn(after, "2026-11-05")?.skipped).toBe(false);
  });

  it("brings back a canceled day", () => {
    const canceled = [skipDay(religion, "2026-11-05"), economics];
    const result = planAction(restoreThursday, canceled, idsByRef);
    if (!result.ok) throw new Error(result.problem);
    expect(result.change.card.detail).toBe("Was canceled");
    const after = result.change.apply(canceled);
    expect(religionOn(after, "2026-11-05")?.skipped).toBe(false);
  });

  it("says so when the day was never canceled or deleted", () => {
    expect(plan(restoreThursday)).toEqual({
      ok: false,
      problem: "REL 110 isn't canceled or deleted on Thursday, Nov 5.",
    });
  });
});

describe("deleting, and what the app turns down", () => {
  it("deletes a dropped class from every week", () => {
    const result = plan({ type: "delete_event", eventRef: refOf("class-rel") });
    if (!result.ok) throw new Error(result.problem);
    expect(result.change.card).toMatchObject({
      verb: "Delete",
      title: "REL 110 · World Religions",
      detail: "Every week",
    });
    expect(result.change.apply(events).map((event) => event.id)).toEqual([
      "class-econ",
      "hw-1",
      "shift-1",
    ]);
  });

  it("deletes Mark's own shift", () => {
    const result = plan({ type: "delete_event", eventRef: refOf("shift-1") });
    if (!result.ok) throw new Error(result.problem);
    expect(result.change.apply(events).map((event) => event.id)).toEqual([
      "class-rel",
      "class-econ",
      "hw-1",
    ]);
  });

  it("ignores an event the AI made up", () => {
    const result = plan({
      type: "cancel_day",
      eventRef: "e99",
      date: "2026-11-05",
    });
    expect(result.ok).toBe(false);
  });
});

describe("asking the server", () => {
  const request = {
    message: "hi",
    today: "2026-11-03",
    events: [],
    history: [],
  };

  it("says to wait when Google's free AI is busy", async () => {
    const busy = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ error: "assistant-busy" }), {
          status: 503,
        }),
    );
    expect(await askAssistant(request, "token", busy)).toEqual({
      ok: false,
      message:
        "Google's free AI is busy right now. Wait a minute and try again.",
    });
  });

  it("explains when the app's server can't be reached", async () => {
    const offline = async () => {
      throw new TypeError("Failed to fetch");
    };
    const result = await askAssistant(request, "token", offline);
    expect(result.ok).toBe(false);
  });

  it("sends the account's sign-in token, so the server lets the message through", async () => {
    const answering = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ reply: "Done", actions: [] })),
    );
    await askAssistant(request, "sign-in-token", answering);
    const headers = new Headers(answering.mock.calls[0][1]?.headers);
    expect(headers.get("authorization")).toBe("Bearer sign-in-token");
  });

  it("asks to sign in again when the server says the sign-in isn't good", async () => {
    const refusing = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ error: "sign-in-needed" }), {
          status: 401,
        }),
    );
    expect(await askAssistant(request, null, refusing)).toEqual({
      ok: false,
      message:
        "Ask AI is for signed-in accounts. Sign in again, then send it once more.",
    });
    const headers = new Headers(refusing.mock.calls[0][1]?.headers);
    expect(headers.has("authorization")).toBe(false);
  });
});

describe("Ask AI's daily limit in the chat", () => {
  const request = {
    message: "hi",
    today: "2026-12-01",
    events: [],
    history: [],
  };
  const json = (body: object, status = 200) =>
    vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify(body), { status }),
    );

  it("passes on how many messages are left with each answer", async () => {
    const answering = json({
      reply: "Done",
      actions: [],
      usage: { limit: 10, left: 9 },
    });
    expect(await askAssistant(request, "token", answering)).toEqual({
      ok: true,
      reply: { reply: "Done", actions: [] },
      usage: { limit: 10, left: 9 },
    });
  });

  it("says when today's messages are used up, and when more come", async () => {
    const refusing = json(
      { error: "daily-limit-reached", usage: { limit: 10, left: 0 } },
      429,
    );
    expect(await askAssistant(request, "token", refusing)).toEqual({
      ok: false,
      message:
        "You've used all 10 of today's Ask AI messages. You'll get 10 more after midnight.",
      usage: { limit: 10, left: 0 },
    });
  });

  it("asks for today's count with the sign-in token when the chat opens", async () => {
    const server = json({ usage: { limit: 10, left: 4 } });
    expect(await checkAssistantUsage("sign-in-token", server)).toEqual({
      limit: 10,
      left: 4,
    });
    const [url, init] = server.mock.calls[0];
    expect(url).toBe("/api/assistant");
    expect(init?.method ?? "GET").toBe("GET");
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer sign-in-token",
    );
    expect(
      await checkAssistantUsage("t", json({ usage: { unlimited: true } })),
    ).toEqual({ unlimited: true });
  });

  it("shows no count when the server can't say or says something odd", async () => {
    expect(
      await checkAssistantUsage(
        "t",
        json({ error: "usage-check-unavailable" }, 503),
      ),
    ).toBeNull();
    expect(
      await checkAssistantUsage("t", json({ usage: { limit: 10, left: 11 } })),
    ).toBeNull();
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await checkAssistantUsage("t", offline)).toBeNull();
  });
});
