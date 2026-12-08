import { describe, expect, it, vi } from "vitest";
import type { AssistantRequest } from "../src/assistantTypes";
import {
  answerAssistant,
  askGemini,
  checkAccount,
  describeDates,
  parseAssistantRequest,
  parseGeminiResponse,
  signedInAccount,
  type AccountCheck,
  type AssistantServices,
} from "./assistantApi";
import type { UsageStore } from "./assistantUsage";

const request: AssistantRequest = {
  message: "cancel REL 110 this Thursday",
  today: "2026-11-03",
  history: [],
  events: [
    {
      ref: "e1",
      name: "REL 110 · World Religions",
      category: "class",
      kind: "class",
      date: "2026-08-25",
      weekdays: [2, 4],
      untilDate: "2026-12-09",
      startTime: "14:00",
      endTime: "15:20",
    },
  ],
};

/** Gemini's answer when it calls one function. */
function geminiCalls(name: string, args: object) {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ functionCall: { name, args } }] } }],
    }),
  );
}

describe("parseAssistantRequest", () => {
  it("accepts what the app sends", () => {
    expect(parseAssistantRequest(request)).toEqual(request);
  });

  it("rejects an empty or overly long message", () => {
    expect(parseAssistantRequest({ ...request, message: "   " })).toBeNull();
    expect(
      parseAssistantRequest({ ...request, message: "x".repeat(501) }),
    ).toBeNull();
  });

  it("rejects a made-up date or a broken event", () => {
    expect(
      parseAssistantRequest({ ...request, today: "2026-02-30" }),
    ).toBeNull();
    expect(
      parseAssistantRequest({
        ...request,
        events: [{ ...request.events[0], startTime: "25:00" }],
      }),
    ).toBeNull();
  });
});

describe("the date table", () => {
  it("spells out this Thursday and next Thursday", () => {
    const table = describeDates("2026-11-03");
    expect(table).toContain(
      "This week: Mon 2026-11-02, Tue 2026-11-03 (today)",
    );
    expect(table).toContain("Thu 2026-11-05");
    expect(table).toMatch(/Next week: .*Thu 2026-11-12/);
  });
});

describe("parseGeminiResponse", () => {
  it("keeps only actions the app knows, with the fields they need", async () => {
    const answer = {
      candidates: [
        {
          content: {
            parts: [
              { text: "thinking…", thought: true },
              { text: "Done!" },
              {
                functionCall: {
                  name: "cancel_day",
                  args: { eventRef: "e1", date: "2026-11-05" },
                },
              },
              {
                functionCall: {
                  name: "delete_day",
                  args: { eventRef: "e2", date: "2026-11-06" },
                },
              },
              {
                functionCall: {
                  name: "restore_day",
                  args: { eventRef: "e3" },
                },
              },
              { functionCall: { name: "delete_everything", args: {} } },
              {
                functionCall: {
                  name: "add_event",
                  args: {
                    title: "Fake homework",
                    category: "homework",
                    date: "2026-11-05",
                    startTime: "10:00",
                    endTime: "11:00",
                  },
                },
              },
            ],
          },
        },
      ],
    };
    expect(parseGeminiResponse(answer)).toEqual({
      reply: "Done!",
      actions: [
        { type: "cancel_day", eventRef: "e1", date: "2026-11-05" },
        { type: "delete_day", eventRef: "e2", date: "2026-11-06" },
      ],
    });
  });
});

describe("askGemini", () => {
  it("does nothing without a key", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    expect(
      await askGemini(request, { apiKey: "", fetchFn: fetchMock }),
    ).toEqual({ ok: false, status: 503, error: "assistant-not-set-up" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the key in a header, never in the URL", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      geminiCalls("cancel_day", { eventRef: "e1", date: "2026-11-05" }),
    );
    await askGemini(request, { apiKey: "secret-key", fetchFn: fetchMock });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).not.toContain("secret-key");
    expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("secret-key");
  });

  it("asks the next model when the first is busy", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(
        geminiCalls("cancel_day", { eventRef: "e1", date: "2026-11-05" }),
      );
    const result = await askGemini(request, {
      apiKey: "key",
      models: ["first", "second"],
      fetchFn: fetchMock,
    });
    expect(result).toEqual({
      ok: true,
      reply: {
        reply: "",
        actions: [{ type: "cancel_day", eventRef: "e1", date: "2026-11-05" }],
      },
    });
    expect(String(fetchMock.mock.calls[1][0])).toContain("/second:");
  });

  it("says busy when every model is", async () => {
    const busy = async () => new Response("{}", { status: 429 });
    expect(
      await askGemini(request, {
        apiKey: "key",
        models: ["first", "second"],
        fetchFn: busy,
      }),
    ).toMatchObject({ ok: false, error: "assistant-busy" });
  });
});

describe("only signed-in accounts may use Ask AI", () => {
  const signedIn = async (): Promise<AccountCheck> => ({
    status: "signed-in",
    userId: "mark",
  });

  it("turns away a message with no sign-in, without asking Supabase", async () => {
    const check = vi.fn(signedIn);
    const refusal = { status: 401, body: { error: "sign-in-needed" } };
    expect(await signedInAccount(undefined, check)).toEqual({ refusal });
    expect(await signedInAccount("Bearer ", check)).toEqual({ refusal });
    expect(check).not.toHaveBeenCalled();
  });

  it("lets a real sign-in through, and turns away one Supabase doesn't vouch for", async () => {
    expect(await signedInAccount("Bearer good", signedIn)).toEqual({
      userId: "mark",
    });
    expect(
      await signedInAccount("Bearer forged", async () => ({
        status: "not-signed-in",
      })),
    ).toEqual({
      refusal: { status: 401, body: { error: "sign-in-needed" } },
    });
  });

  it("says so when Supabase can't be reached, instead of blaming the sign-in", async () => {
    expect(
      await signedInAccount("Bearer good", async () => ({
        status: "unreachable",
      })),
    ).toEqual({
      refusal: { status: 503, body: { error: "account-check-unavailable" } },
    });
  });
});

describe("checking a sign-in with Supabase", () => {
  it("asks the app's own Supabase project, with the sign-in token", async () => {
    const supabase = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ id: "mark", email: "m@x" })),
    );
    expect(await checkAccount("token-1", supabase)).toEqual({
      status: "signed-in",
      userId: "mark",
    });
    const [url, init] = supabase.mock.calls[0];
    expect(String(url)).toMatch(/\.supabase\.co\/auth\/v1\/user$/);
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer token-1",
    );
  });

  it("counts a refused or empty answer as not signed in", async () => {
    const refused = vi.fn<typeof fetch>(
      async () => new Response("{}", { status: 401 }),
    );
    expect(await checkAccount("old", refused)).toEqual({
      status: "not-signed-in",
    });
    const empty = vi.fn<typeof fetch>(async () => new Response("{}"));
    expect(await checkAccount("odd", empty)).toEqual({
      status: "not-signed-in",
    });
  });

  it("says it couldn't reach Supabase when the request fails", async () => {
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await checkAccount("token", offline)).toEqual({
      status: "unreachable",
    });
  });
});

describe("Ask AI's daily limit", () => {
  /** A count kept in memory, like the assistant_usage table. */
  function memoryUsage(): UsageStore & { counts: Map<string, number> } {
    const counts = new Map<string, number>();
    const key = (userId: string, day: string) => `${userId} ${day}`;
    return {
      counts,
      async used(userId, day) {
        return counts.get(key(userId, day)) ?? 0;
      },
      async use(userId, day, limit) {
        const used = counts.get(key(userId, day)) ?? 0;
        if (used >= limit) {
          return null;
        }
        counts.set(key(userId, day), used + 1);
        return limit - used - 1;
      },
      async giveBack(userId, day) {
        const used = counts.get(key(userId, day)) ?? 0;
        counts.set(key(userId, day), Math.max(0, used - 1));
      },
    };
  }

  const answer = { reply: "Done.", actions: [] };

  function services(overrides: Partial<AssistantServices> = {}) {
    return {
      checkAccount: async (token: string): Promise<AccountCheck> => ({
        status: "signed-in",
        userId: token,
      }),
      usage: memoryUsage(),
      unlimitedAccounts: new Set(["mark"]),
      askGemini: vi.fn(async () => ({ ok: true as const, reply: answer })),
      today: () => "2026-12-01",
      ...overrides,
    } satisfies AssistantServices;
  }

  const send = (as: string, using: AssistantServices) =>
    answerAssistant(
      "POST",
      `Bearer ${as}`,
      async () => JSON.stringify(request),
      using,
    );
  const check = (as: string, using: AssistantServices) =>
    answerAssistant("GET", `Bearer ${as}`, async () => "", using);

  it("counts down with each answer, then stops before asking Google", async () => {
    const using = services();
    expect(await check("brady", using)).toEqual({
      status: 200,
      body: { usage: { limit: 10, left: 10 } },
    });
    const lefts = [];
    for (let message = 0; message < 10; message += 1) {
      const { body } = await send("brady", using);
      lefts.push((body as { usage: { left: number } }).usage.left);
    }
    expect(lefts).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(await send("brady", using)).toEqual({
      status: 429,
      body: { error: "daily-limit-reached", usage: { limit: 10, left: 0 } },
    });
    expect(using.askGemini).toHaveBeenCalledTimes(10);
    expect(await check("brady", using)).toEqual({
      status: 200,
      body: { usage: { limit: 10, left: 0 } },
    });
  });

  it("starts over the next day in Champaign", async () => {
    const using = services();
    for (let message = 0; message < 10; message += 1) {
      await send("brady", using);
    }
    using.today = () => "2026-12-02";
    expect((await send("brady", using)).body).toMatchObject({
      usage: { limit: 10, left: 9 },
    });
  });

  it("sends the answer along with the count", async () => {
    expect(await send("brady", services())).toEqual({
      status: 200,
      body: { ...answer, usage: { limit: 10, left: 9 } },
    });
  });

  it("gives the message back when the AI doesn't answer", async () => {
    const using = services({
      askGemini: async () => ({
        ok: false,
        status: 503,
        error: "assistant-busy",
      }),
    });
    expect(await send("brady", using)).toEqual({
      status: 503,
      body: { error: "assistant-busy" },
    });
    expect(await check("brady", using)).toMatchObject({
      body: { usage: { left: 10 } },
    });
  });

  it("never limits or counts Mark's account", async () => {
    const usage = memoryUsage();
    const using = services({ usage });
    for (let message = 0; message < 12; message += 1) {
      expect((await send("mark", using)).body).toEqual({
        ...answer,
        usage: { unlimited: true },
      });
    }
    expect(await check("mark", using)).toEqual({
      status: 200,
      body: { usage: { unlimited: true } },
    });
    expect(usage.counts.size).toBe(0);
  });

  it("doesn't count a message it can't read", async () => {
    const usage = memoryUsage();
    const using = services({ usage });
    expect(
      await answerAssistant(
        "POST",
        "Bearer brady",
        async () => "not json",
        using,
      ),
    ).toEqual({ status: 400, body: { error: "bad-request" } });
    expect(usage.counts.size).toBe(0);
  });

  it("refuses rather than going unlimited when the count can't be kept", async () => {
    const unavailable = {
      status: 503,
      body: { error: "usage-check-unavailable" },
    };
    const noDatabase = services({ usage: null });
    expect(await send("brady", noDatabase)).toEqual(unavailable);
    expect(await check("brady", noDatabase)).toEqual(unavailable);
    const broken = services({
      usage: {
        ...memoryUsage(),
        use: async () => {
          throw new Error("The database answered 500");
        },
      },
    });
    expect(await send("brady", broken)).toEqual(unavailable);
    expect(broken.askGemini).not.toHaveBeenCalled();
  });

  it("still asks for a sign-in first", async () => {
    const using = services();
    expect(
      await answerAssistant("POST", undefined, async () => "{}", using),
    ).toEqual({ status: 401, body: { error: "sign-in-needed" } });
  });
});
