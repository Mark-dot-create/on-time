/** What the app and its /api/assistant server send each other. */
import type { Category, ClockTime, DateKey } from "./types";

/**
 * One event as the AI sees it: enough to find it and describe it. Homework,
 * the apartment, and the Canvas link are never sent.
 */
export interface AssistantEvent {
  /** A short stand-in for the event's id ("e3"), which the AI hands back. */
  ref: string;
  /** "REL 110 · Introduction to Religion" for classes, the plain title otherwise. */
  name: string;
  category: Category;
  /** Classes from the UIUC import, or events added by hand. */
  kind: "class" | "own";
  /** The first (or only) day it happens. */
  date: DateKey;
  /** 0 = Sunday … 6 = Saturday, when it repeats every week. */
  weekdays?: number[];
  /** The last day a weekly event can happen. */
  untilDate?: DateKey;
  startTime: ClockTime;
  endTime: ClockTime;
  location?: string;
}

/** An earlier message in the chat, so a follow-up like "make it 8 instead" makes sense. */
export interface AssistantTurn {
  role: "user" | "assistant";
  text: string;
}

export interface AssistantRequest {
  message: string;
  /** The device's own date, so "this Thursday" means the same thing to the AI as to Mark. */
  today: DateKey;
  events: AssistantEvent[];
  history: AssistantTurn[];
}

/** The only things the AI can ask the app to do. Mark confirms each one first. */
export type AssistantAction =
  | {
      type: "add_event";
      title: string;
      category: Category;
      date: DateKey;
      startTime: ClockTime;
      endTime: ClockTime;
      location?: string;
      repeatsWeekly?: boolean;
    }
  | {
      type: "change_event";
      eventRef: string;
      /** The day Mark means; for "every_week", any day it happens on. */
      date: DateKey;
      scope: "this_day" | "every_week";
      title?: string;
      category?: Category;
      startTime?: ClockTime;
      endTime?: ClockTime;
      location?: string;
      /** Moves an event that happens once to another day. */
      newDate?: DateKey;
    }
  /** Canceled that day: it stays on the calendar, crossed out. */
  | { type: "cancel_day"; eventRef: string; date: DateKey }
  /** Deleted from that one day: it disappears from that day. */
  | { type: "delete_day"; eventRef: string; date: DateKey }
  /** A canceled or deleted day comes back. */
  | { type: "restore_day"; eventRef: string; date: DateKey }
  | { type: "delete_event"; eventRef: string };

export interface AssistantReply {
  /** A sentence or two to show; may be a question when the request was unclear. */
  reply: string;
  actions: AssistantAction[];
}

/**
 * How many Ask AI messages an account has left today, sent with each answer
 * and when the chat opens. Some accounts (Mark's) have no limit.
 */
export type AssistantUsage =
  { limit: number; left: number } | { unlimited: true };

/** Longest message the box accepts. */
export const MAX_ASSISTANT_MESSAGE_LENGTH = 500;
