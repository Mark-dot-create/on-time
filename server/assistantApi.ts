import type { IncomingMessage, ServerResponse } from "node:http";
import {
  MAX_ASSISTANT_MESSAGE_LENGTH,
  type AssistantAction,
  type AssistantEvent,
  type AssistantReply,
  type AssistantRequest,
  type AssistantTurn,
  type AssistantUsage,
} from "../src/assistantTypes";
import {
  addDays,
  daysOfWeek,
  formatFullDate,
  formatWeekdayList,
  formatWeekdayShort,
  isValidClockTime,
  isValidDateKey,
  startOfWeek,
} from "../src/dates";
import { supabaseConfig } from "../src/supabaseConfig";
import type { Category } from "../src/types";
import {
  ASSISTANT_DAILY_LIMIT,
  champaignDay,
  databaseUsageStore,
  unlimitedAccounts,
  type UsageStore,
} from "./assistantUsage";
import { readBody, sendJson } from "./http";

/**
 * Google's Gemini models on the free tier, tried in order. The free tier
 * sometimes answers "high demand", and each model allows 5 requests a minute,
 * so when one is busy the next one gets the same request.
 */
export const GEMINI_MODELS = ["gemini-3.6-flash", "gemini-3.5-flash"];
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models";
/** Per model; a busy model can take this long to say so. */
const TIMEOUT_MS = 12_000;
const MAX_REQUEST_BYTES = 100_000;
const MAX_EVENTS = 400;
const MAX_HISTORY = 8;
const MAX_TEXT = 120;
/** How many weeks of dates the AI gets spelled out, from this week on. */
const WEEKS_SHOWN = 10;

/** Kinds of events the AI can create or switch to. Homework only comes from Canvas. */
const ASSISTANT_CATEGORIES: readonly Category[] = [
  "class",
  "exam",
  "work",
  "meeting",
  "personal",
];

const SYSTEM_INSTRUCTION = `You help the user change their calendar in On Time, a class schedule app for a University of Illinois student. You change the calendar only by calling the functions. The app shows every change you propose as a card, and the user taps to confirm it, so propose changes directly instead of asking "should I?".

How to read requests:
- Times use a 24-hour clock ("HH:MM"). "7–9pm" is 19:00 to 21:00; "10 to 4" for a work shift is 10:00 to 16:00.
- Dates are "YYYY-MM-DD". Take them from the date table in the message; never work a date out on your own when the table has it.
- "Thursday" or "this Thursday" means the soonest Thursday from today on (today counts). "Next Thursday" means the Thursday in next week's row.
- Refer to existing events only by their ref from the event list (like "e3"). Match course codes loosely: "econ 202" is ECON 202.

Which function to use:
- A midterm, final, quiz, or exam at its own time (for example in the evening) is a new event: add_event with category "exam". Name it after the course, like "ECON 202 Midterm". Only when the user says the exam takes place during a class meeting, change that day's meeting to category "exam" with change_event instead.
- "Cancel", "skip", "no class", "not going", or "off" on a day: cancel_day. It stays on the calendar, crossed out.
- "Delete" or "remove" one day of an event ("delete my shift this Saturday"): delete_day. It disappears from that day; the other days stay.
- A canceled or deleted day is back on ("not canceled after all", "bring it back"): restore_day.
- Changing a time, name, place, or type: change_event. Use scope "this_day" unless the user says every week, always, or from now on.
- To move one meeting of a weekly event to another day, delete that day with delete_day and add a one-time event on the new day.
- Deleting a whole event or class, every week ("I dropped ECON 202", "delete my retail shift"): delete_event.
- Homework comes from Canvas and can't be changed here.

If something you need is missing or unclear (which class, which day, a start or end time), ask one short question instead of guessing. If the event isn't on the day the user named, say so. If asked for something other than calendar changes, say briefly what you can do.

Reply in one or two short, friendly sentences of plain text with no formatting. Don't repeat the details the cards already show.`;

const CATEGORY_SCHEMA = {
  type: "STRING",
  enum: ASSISTANT_CATEGORIES,
  description:
    "class, exam (shown in red as high priority), work (a job shift), meeting, or personal",
};
const DATE_SCHEMA = { type: "STRING", description: "YYYY-MM-DD" };
const TIME_SCHEMA = { type: "STRING", description: "HH:MM, 24-hour clock" };
const REF_SCHEMA = {
  type: "STRING",
  description: "The event's ref from the event list, like e3",
};

/** The menu of actions, in the form Gemini's function calling expects. */
const FUNCTION_DECLARATIONS = [
  {
    name: "add_event",
    description: "Adds a new event, once or every week on that weekday.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "e.g. ECON 202 Midterm" },
        category: CATEGORY_SCHEMA,
        date: { ...DATE_SCHEMA, description: "YYYY-MM-DD, the (first) day" },
        startTime: TIME_SCHEMA,
        endTime: TIME_SCHEMA,
        location: { type: "STRING", description: "Where, if the user said" },
        repeatsWeekly: {
          type: "BOOLEAN",
          description: "True when it happens every week on that weekday",
        },
      },
      required: ["title", "category", "date", "startTime", "endTime"],
    },
  },
  {
    name: "change_event",
    description:
      "Changes an existing event on one day, or every week. Include only the fields that change.",
    parameters: {
      type: "OBJECT",
      properties: {
        eventRef: REF_SCHEMA,
        date: {
          ...DATE_SCHEMA,
          description: "YYYY-MM-DD, the day the change is for",
        },
        scope: { type: "STRING", enum: ["this_day", "every_week"] },
        title: { type: "STRING" },
        category: CATEGORY_SCHEMA,
        startTime: TIME_SCHEMA,
        endTime: TIME_SCHEMA,
        location: { type: "STRING" },
        newDate: {
          ...DATE_SCHEMA,
          description:
            "YYYY-MM-DD, to move an event that happens only once to another day",
        },
      },
      required: ["eventRef", "date", "scope"],
    },
  },
  {
    name: "cancel_day",
    description:
      "Cancels the event on one day; it stays on the calendar, crossed out, and the other days stay.",
    parameters: {
      type: "OBJECT",
      properties: { eventRef: REF_SCHEMA, date: DATE_SCHEMA },
      required: ["eventRef", "date"],
    },
  },
  {
    name: "delete_day",
    description:
      "Deletes the event from one day only; it disappears that day and the other days stay.",
    parameters: {
      type: "OBJECT",
      properties: { eventRef: REF_SCHEMA, date: DATE_SCHEMA },
      required: ["eventRef", "date"],
    },
  },
  {
    name: "restore_day",
    description:
      "Brings back one day of an event that was canceled or deleted.",
    parameters: {
      type: "OBJECT",
      properties: { eventRef: REF_SCHEMA, date: DATE_SCHEMA },
      required: ["eventRef", "date"],
    },
  },
  {
    name: "delete_event",
    description: "Deletes an event or a class entirely, every day it happens.",
    parameters: {
      type: "OBJECT",
      properties: { eventRef: REF_SCHEMA },
      required: ["eventRef"],
    },
  },
];

/** Checks what the app sent. Null when anything is missing, the wrong type, or too long. */
export function parseAssistantRequest(body: unknown): AssistantRequest | null {
  if (!isRecord(body)) {
    return null;
  }
  const { message, today, events, history } = body;
  if (
    typeof message !== "string" ||
    !message.trim() ||
    message.length > MAX_ASSISTANT_MESSAGE_LENGTH ||
    typeof today !== "string" ||
    !isValidDateKey(today) ||
    !Array.isArray(events) ||
    events.length > MAX_EVENTS ||
    !Array.isArray(history)
  ) {
    return null;
  }
  const parsedEvents = events.map(parseAssistantEvent);
  if (parsedEvents.some((event) => event === null)) {
    return null;
  }
  const parsedHistory = history
    .slice(-MAX_HISTORY)
    .filter(
      (turn): turn is AssistantTurn =>
        isRecord(turn) &&
        (turn.role === "user" || turn.role === "assistant") &&
        typeof turn.text === "string",
    )
    .map((turn) => ({
      role: turn.role,
      text: turn.text.slice(0, MAX_ASSISTANT_MESSAGE_LENGTH * 2),
    }));
  return {
    message: message.trim(),
    today,
    events: parsedEvents as AssistantEvent[],
    history: parsedHistory,
  };
}

function parseAssistantEvent(value: unknown): AssistantEvent | null {
  if (!isRecord(value)) {
    return null;
  }
  const { ref, name, category, kind, date, weekdays, untilDate } = value;
  const { startTime, endTime, location } = value;
  const valid =
    typeof ref === "string" &&
    /^e\d{1,4}$/.test(ref) &&
    typeof name === "string" &&
    typeof category === "string" &&
    (kind === "class" || kind === "own") &&
    typeof date === "string" &&
    isValidDateKey(date) &&
    typeof startTime === "string" &&
    isValidClockTime(startTime) &&
    typeof endTime === "string" &&
    isValidClockTime(endTime) &&
    (weekdays === undefined ||
      (Array.isArray(weekdays) &&
        weekdays.every(
          (day) => Number.isInteger(day) && day >= 0 && day <= 6,
        ))) &&
    (untilDate === undefined ||
      (typeof untilDate === "string" && isValidDateKey(untilDate))) &&
    (location === undefined || typeof location === "string");
  if (!valid) {
    return null;
  }
  return {
    ref,
    name: oneLine(name),
    category: category as Category,
    kind,
    date,
    ...(weekdays ? { weekdays: weekdays as number[] } : {}),
    ...(untilDate ? { untilDate } : {}),
    startTime,
    endTime,
    ...(location ? { location: oneLine(location) } : {}),
  };
}

/** The date table: every day from this week's Monday on, so the AI never does date math. */
export function describeDates(today: string): string {
  const thisMonday = startOfWeek(today);
  const rows = Array.from({ length: WEEKS_SHOWN }, (_, week) => {
    const label =
      week === 0 ? "This week" : week === 1 ? "Next week" : `In ${week} weeks`;
    const days = daysOfWeek(addDays(thisMonday, week * 7)).map(
      (day) =>
        `${formatWeekdayShort(day)} ${day}${day === today ? " (today)" : ""}`,
    );
    return `${label}: ${days.join(", ")}`;
  });
  return [`Today is ${formatFullDate(today)} (${today}).`, ...rows].join("\n");
}

/** One line per event, e.g. "e3: REL 110 · … | class from the UIUC import | Class | every Tuesday and Thursday …". */
export function describeEvents(events: AssistantEvent[]): string {
  if (events.length === 0) {
    return "The calendar is empty.";
  }
  return events
    .map((event) => {
      const when = event.weekdays
        ? `every ${formatWeekdayList(event.weekdays)}, ${event.date} to ${event.untilDate ?? "no end"}`
        : `once, on ${formatWeekdayShort(event.date)} ${event.date}`;
      const parts = [
        `${event.ref}: ${event.name}`,
        event.kind === "class"
          ? "class from the UIUC import"
          : "added by the user",
        `type ${event.category}`,
        when,
        `${event.startTime}–${event.endTime}`,
        ...(event.location ? [`at ${event.location}`] : []),
      ];
      return parts.join(" | ");
    })
    .join("\n");
}

/** The body of Gemini's generateContent request. */
export function geminiRequestBody(request: AssistantRequest) {
  // Gemini expects the conversation to start with the user.
  const firstUserTurn = request.history.findIndex(
    (turn) => turn.role === "user",
  );
  const history =
    firstUserTurn === -1 ? [] : request.history.slice(firstUserTurn);
  const context = [
    describeDates(request.today),
    "",
    "The user's events:",
    describeEvents(request.events),
  ].join("\n");
  return {
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
    contents: [
      ...history.map((turn) => ({
        role: turn.role === "user" ? "user" : "model",
        parts: [{ text: turn.text }],
      })),
      {
        role: "user",
        parts: [{ text: context }, { text: `Request: ${request.message}` }],
      },
    ],
    tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
    toolConfig: { functionCallingConfig: { mode: "AUTO" } },
  };
}

/** Turns Gemini's answer into a reply and actions. Null when it has neither. */
export function parseGeminiResponse(json: unknown): AssistantReply | null {
  const candidates = isRecord(json) ? json.candidates : undefined;
  const content =
    Array.isArray(candidates) && isRecord(candidates[0])
      ? candidates[0].content
      : undefined;
  const parts =
    isRecord(content) && Array.isArray(content.parts) ? content.parts : [];
  const texts: string[] = [];
  const actions: AssistantAction[] = [];
  for (const part of parts) {
    if (!isRecord(part) || part.thought === true) {
      continue;
    }
    if (typeof part.text === "string") {
      texts.push(part.text);
    }
    if (isRecord(part.functionCall)) {
      const { name, args } = part.functionCall;
      const action = parseAction(name, isRecord(args) ? args : {});
      if (action) {
        actions.push(action);
      }
    }
  }
  // One answer can arrive split over several parts, mid-sentence.
  const reply = texts.join("").trim();
  return reply || actions.length > 0 ? { reply, actions } : null;
}

/** Keeps a function call only when it is one of the four actions with the fields it needs. */
export function parseAction(
  name: unknown,
  args: Record<string, unknown>,
): AssistantAction | null {
  const text = (key: string) =>
    typeof args[key] === "string" && args[key].trim() !== ""
      ? oneLine(args[key])
      : undefined;
  const category = (key: string) => {
    const value = text(key);
    return value && ASSISTANT_CATEGORIES.includes(value as Category)
      ? (value as Category)
      : undefined;
  };
  const eventRef = text("eventRef");
  const date = text("date");
  switch (name) {
    case "add_event": {
      const title = text("title");
      const kind = category("category");
      const startTime = text("startTime");
      const endTime = text("endTime");
      if (!title || !kind || !date || !startTime || !endTime) {
        return null;
      }
      const location = text("location");
      return {
        type: "add_event",
        title,
        category: kind,
        date,
        startTime,
        endTime,
        ...(location ? { location } : {}),
        ...(args.repeatsWeekly === true ? { repeatsWeekly: true } : {}),
      };
    }
    case "change_event": {
      const scope = args.scope === "every_week" ? "every_week" : "this_day";
      if (!eventRef || !date) {
        return null;
      }
      const changes = {
        title: text("title"),
        category: category("category"),
        startTime: text("startTime"),
        endTime: text("endTime"),
        location: text("location"),
        newDate: text("newDate"),
      };
      return {
        type: "change_event",
        eventRef,
        date,
        scope,
        ...Object.fromEntries(
          Object.entries(changes).filter(([, value]) => value !== undefined),
        ),
      };
    }
    case "cancel_day":
    case "delete_day":
    case "restore_day":
      return eventRef && date ? { type: name, eventRef, date } : null;
    case "delete_event":
      return eventRef ? { type: "delete_event", eventRef } : null;
    default:
      return null;
  }
}

export type AssistantResult =
  | { ok: true; reply: AssistantReply }
  | { ok: false; status: number; error: string };

export interface GeminiOptions {
  apiKey: string;
  models?: readonly string[];
  fetchFn?: typeof fetch;
}

/** Asks Gemini what to do, moving on to the next model when one fails. */
export async function askGemini(
  request: AssistantRequest,
  { apiKey, models = GEMINI_MODELS, fetchFn = fetch }: GeminiOptions,
): Promise<AssistantResult> {
  if (!apiKey) {
    return { ok: false, status: 503, error: "assistant-not-set-up" };
  }
  let failure: AssistantResult = {
    ok: false,
    status: 502,
    error: "assistant-failed",
  };
  for (const model of models) {
    const result = await askModel(request, model, apiKey, fetchFn);
    if (result.ok) {
      return result;
    }
    // "Busy" tells the user what to do (wait), so it wins over other failures.
    if (failure.ok || failure.error !== "assistant-busy") {
      failure = result;
    }
  }
  return failure;
}

/** One request to one model. The key goes in a header, never the URL, which logs often record. */
async function askModel(
  request: AssistantRequest,
  model: string,
  apiKey: string,
  fetchFn: typeof fetch,
): Promise<AssistantResult> {
  let response: Response;
  try {
    response = await fetchFn(
      `${GEMINI_URL}/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(geminiRequestBody(request)),
      },
    );
  } catch {
    return { ok: false, status: 504, error: "assistant-unreachable" };
  }
  // 429: this model's free requests for the minute are used up; 503: "high demand".
  if (response.status === 429 || response.status === 503) {
    return { ok: false, status: 503, error: "assistant-busy" };
  }
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    // Google's own explanation ("API key not valid", "model not found"), never the user's message.
    const detail =
      isRecord(json) && isRecord(json.error) ? json.error.message : "";
    console.error(`${model} answered ${response.status}: ${String(detail)}`);
    return { ok: false, status: 502, error: "assistant-failed" };
  }
  const reply = parseGeminiResponse(json);
  return reply
    ? { ok: true, reply }
    : { ok: false, status: 502, error: "assistant-no-answer" };
}

/** What Supabase says about a sign-in sent with a message. */
export type AccountCheck =
  | { status: "signed-in"; userId: string }
  | { status: "not-signed-in" }
  | { status: "unreachable" };

/**
 * Asks Supabase whether `accessToken` is a real, current sign-in to the app.
 * It answers for the app's own accounts only, so a token from anywhere else
 * fails.
 */
export async function checkAccount(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<AccountCheck> {
  try {
    const response = await fetchFn(`${supabaseConfig.url}/auth/v1/user`, {
      signal: AbortSignal.timeout(5_000),
      headers: {
        apikey: supabaseConfig.publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!response.ok) {
      return { status: "not-signed-in" };
    }
    const user = (await response.json()) as { id?: unknown };
    return typeof user.id === "string" && user.id
      ? { status: "signed-in", userId: user.id }
      : { status: "not-signed-in" };
  } catch {
    return { status: "unreachable" };
  }
}

/** A status and JSON body for the server to send back. */
export interface ServerAnswer {
  status: number;
  body: object;
}

/**
 * Ask AI is only for signed-in accounts (Mark's choice), so strangers with the
 * app's link can't use up its free Gemini requests: the app sends the
 * account's sign-in token, and this lets the message through only when
 * Supabase vouches for it. Returns the account's id, or what to answer.
 */
export async function signedInAccount(
  authorization: string | undefined,
  check: (accessToken: string) => Promise<AccountCheck> = checkAccount,
): Promise<{ userId: string } | { refusal: ServerAnswer }> {
  const signInNeeded = {
    refusal: { status: 401, body: { error: "sign-in-needed" } },
  };
  const accessToken = /^Bearer (\S+)$/.exec(authorization ?? "")?.[1];
  if (!accessToken) {
    return signInNeeded;
  }
  const result = await check(accessToken);
  if (result.status === "unreachable") {
    return {
      refusal: { status: 503, body: { error: "account-check-unavailable" } },
    };
  }
  return result.status === "signed-in"
    ? { userId: result.userId }
    : signInNeeded;
}

/** What answering an Ask AI request needs, swapped for stand-ins in tests. */
export interface AssistantServices {
  checkAccount: (accessToken: string) => Promise<AccountCheck>;
  /** Null when the server has no database key, so the daily limit can't be kept. */
  usage: UsageStore | null;
  /** Accounts with no daily limit. */
  unlimitedAccounts: ReadonlySet<string>;
  askGemini: (request: AssistantRequest) => Promise<AssistantResult>;
  /** Today in Champaign, when the daily count starts over. */
  today: () => string;
}

const USAGE_UNAVAILABLE: ServerAnswer = {
  status: 503,
  body: { error: "usage-check-unavailable" },
};

/**
 * GET /api/assistant says how many messages the account has left today, for
 * the line under the chat's box. POST sends a message: it counts against the
 * day's limit before going to Gemini, so going over can't cost a request, and
 * is given back when the AI doesn't answer.
 */
export async function answerAssistant(
  method: string | undefined,
  authorization: string | undefined,
  readRequestBody: () => Promise<string>,
  services: AssistantServices,
): Promise<ServerAnswer> {
  if (method !== "GET" && method !== "POST") {
    return { status: 405, body: { error: "use-get-or-post" } };
  }
  const account = await signedInAccount(authorization, services.checkAccount);
  if ("refusal" in account) {
    return account.refusal;
  }
  const { userId } = account;
  const unlimited = services.unlimitedAccounts.has(userId);
  const day = services.today();
  const limit = ASSISTANT_DAILY_LIMIT;

  if (method === "GET") {
    if (unlimited) {
      return { status: 200, body: { usage: { unlimited: true } } };
    }
    if (!services.usage) {
      return USAGE_UNAVAILABLE;
    }
    try {
      const used = await services.usage.used(userId, day);
      return {
        status: 200,
        body: { usage: { limit, left: Math.max(0, limit - used) } },
      };
    } catch {
      return USAGE_UNAVAILABLE;
    }
  }

  let assistantRequest: AssistantRequest | null = null;
  try {
    assistantRequest = parseAssistantRequest(
      JSON.parse(await readRequestBody()),
    );
  } catch {
    // Unreadable or too large; answered below like any other bad request.
  }
  if (!assistantRequest) {
    return { status: 400, body: { error: "bad-request" } };
  }

  let usage: AssistantUsage = { unlimited: true };
  if (!unlimited) {
    if (!services.usage) {
      return USAGE_UNAVAILABLE;
    }
    let left: number | null;
    try {
      left = await services.usage.use(userId, day, limit);
    } catch {
      return USAGE_UNAVAILABLE;
    }
    if (left === null) {
      return {
        status: 429,
        body: { error: "daily-limit-reached", usage: { limit, left: 0 } },
      };
    }
    usage = { limit, left };
  }

  const result = await services.askGemini(assistantRequest);
  if (result.ok) {
    return { status: 200, body: { ...result.reply, usage } };
  }
  if (!unlimited) {
    try {
      await services.usage!.giveBack(userId, day);
    } catch {
      // The message stays counted; better than failing the answer over it.
      console.error("Couldn't give back an unanswered Ask AI message");
    }
  }
  return { status: result.status, body: { error: result.error } };
}

/** Handles /api/assistant, on Vercel and in the dev server. */
export async function handleAssistantRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const secretKey = process.env.SUPABASE_SECRET_KEY ?? "";
  const answer = await answerAssistant(
    request.method,
    request.headers.authorization,
    () => readBody(request, MAX_REQUEST_BYTES),
    {
      checkAccount,
      usage: secretKey ? databaseUsageStore(secretKey) : null,
      unlimitedAccounts: unlimitedAccounts(
        process.env.ASSISTANT_UNLIMITED_USERS,
      ),
      askGemini: (assistantRequest) =>
        askGemini(assistantRequest, {
          apiKey: process.env.GEMINI_API_KEY ?? "",
        }),
      today: () => champaignDay(),
    },
  );
  sendJson(response, answer.status, answer.body);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Keeps event names and AI answers to one short line each. */
function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}
