import {
  askAssistant,
  assistantCalendar,
  checkAssistantUsage,
  planAction,
  type ChangeCard,
  type PlannedChange,
} from "./assistant";
import {
  MAX_ASSISTANT_MESSAGE_LENGTH,
  type AssistantTurn,
  type AssistantUsage,
} from "./assistantTypes";
import { DIALOG_HEADER_MARKUP, el } from "./dom";
import { SEND } from "./icons";
import { CATEGORY_LABELS, type DateKey, type ScheduleEvent } from "./types";

export interface AssistantPanelOptions {
  getEvents: () => ScheduleEvent[];
  today: () => DateKey;
  /** Makes the confirmed changes, says so in a toast, and shows the day they're on. */
  onApply: (
    apply: (events: ScheduleEvent[]) => ScheduleEvent[],
    message: string,
    date?: DateKey,
  ) => void;
  /** Ask AI is only for signed-in accounts (Mark's choice). */
  isSignedIn: () => boolean;
  /** The account's sign-in token, sent with each message so the server lets it through. */
  getAccessToken: () => Promise<string | null>;
  /** Opens the sign-in form. */
  onSignIn: () => void;
}

export interface AssistantPanel {
  open: () => void;
}

/** Tapping one puts it in the box to send or edit, so a first-time user sees what to type. */
const EXAMPLES = [
  "Add my midterm Nov 12 7–9pm",
  "Cancel my class this Thursday",
  "I work every Saturday 10am–4pm",
];

/** How many earlier messages go along with each new one, for follow-ups. */
const HISTORY_SENT = 6;

const PLACEHOLDER = "What should change?";

/**
 * The "Ask AI" chat: Mark says what to change in plain words, the AI suggests
 * changes, and nothing happens until Mark taps Do it.
 */
export function createAssistantPanel(
  options: AssistantPanelOptions,
): AssistantPanel {
  const dialog = el("dialog", "event-dialog assistant-dialog");
  const body = el("div", "assistant-body");
  body.innerHTML = DIALOG_HEADER_MARKUP;
  body.querySelector(".dialog-title")!.textContent = "Ask AI";

  const log = el("div", "assistant-log");
  log.setAttribute("role", "log");
  log.setAttribute("aria-live", "polite");
  log.append(createIntro());

  const form = el("form", "assistant-form");
  const input = el("textarea", "assistant-input");
  input.rows = 1;
  input.maxLength = MAX_ASSISTANT_MESSAGE_LENGTH;
  input.placeholder = PLACEHOLDER;
  input.enterKeyHint = "send";
  input.setAttribute("aria-label", PLACEHOLDER);
  const sendButton = el("button", "icon-button assistant-send");
  sendButton.type = "submit";
  sendButton.innerHTML = SEND;
  sendButton.setAttribute("aria-label", "Send");
  form.append(input, sendButton);

  // "9 of 10 left today", or "No daily limit on this account" (Mark's choice:
  // always shown, once the server has said).
  const usageLine = el("p", "assistant-usage");
  usageLine.hidden = true;

  // Shown instead of the chat to someone who isn't signed in.
  const signInNote = el("div", "assistant-intro assistant-sign-in");
  const signInButton = el("button", "button primary", "Sign in");
  signInButton.type = "button";
  signInButton.addEventListener("click", () => {
    dialog.close();
    options.onSignIn();
  });
  signInNote.append(
    el("p", undefined, "Sign in to use Ask AI."),
    el(
      "p",
      undefined,
      "Ask AI is only for signed-in accounts, so people who just have the app's link can't use up its free AI. Making an account takes a minute, and it also keeps your calendar the same on all your devices.",
    ),
    signInButton,
  );

  body.append(log, form, usageLine, signInNote);
  dialog.append(body);
  document.body.append(dialog);

  /** Earlier messages, so "make it 8 instead" knows what "it" is. */
  const history: AssistantTurn[] = [];
  let busy = false;
  /** Today's messages are used up, so the box is locked until tomorrow. */
  let limitReached = false;

  function createIntro(): HTMLElement {
    const intro = el("div", "assistant-intro");
    intro.append(
      el(
        "p",
        undefined,
        "Tell me what to change in your own words. I'll show you each change first, and nothing happens until you tap Do it.",
      ),
    );
    const examples = el("div", "assistant-examples");
    for (const example of EXAMPLES) {
      const chip = el("button", "assistant-example", example);
      chip.type = "button";
      chip.addEventListener("click", () => {
        input.value = example;
        fitInput();
        input.focus();
      });
      examples.append(chip);
    }
    intro.append(
      examples,
      el(
        "p",
        "assistant-privacy",
        "Uses Google's free Gemini AI: what you type and your events' names and times go to Google, which may use them to improve its AI. Homework and your address are never sent.",
      ),
    );
    return intro;
  }

  /** The box grows with the text, up to a few lines. */
  function fitInput() {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  }

  function scrollToEnd() {
    log.scrollTop = log.scrollHeight;
  }

  function setBusy(next: boolean) {
    busy = next;
    updateLock();
  }

  function updateLock() {
    input.disabled = limitReached;
    input.placeholder = limitReached ? "No messages left today" : PLACEHOLDER;
    sendButton.disabled = busy || limitReached;
  }

  function showUsage(usage: AssistantUsage | undefined) {
    if (!usage) {
      return;
    }
    usageLine.hidden = false;
    if ("unlimited" in usage) {
      limitReached = false;
      usageLine.textContent = "No daily limit on this account";
    } else {
      limitReached = usage.left === 0;
      usageLine.textContent = limitReached
        ? `0 of ${usage.limit} left today · more after midnight`
        : `${usage.left} of ${usage.limit} left today`;
    }
    usageLine.classList.toggle("is-empty", limitReached);
    updateLock();
  }

  /** Asks the server for today's count when the chat opens. */
  async function refreshUsage() {
    const usage = await checkAssistantUsage(await options.getAccessToken());
    // A message sent meanwhile brings a newer count of its own.
    if (usage && !busy) {
      showUsage(usage);
    }
  }

  async function send(message: string) {
    if (busy || limitReached || !message) {
      return;
    }
    setBusy(true);
    const bubble = el("div", "assistant-message from-user", message);
    log.append(bubble);
    const thinking = el("div", "assistant-message from-ai is-thinking");
    thinking.append(el("span", "visually-hidden", "Thinking"));
    thinking.append(el("span", "thinking-dots"));
    log.append(thinking);
    scrollToEnd();

    const events = options.getEvents();
    const calendar = assistantCalendar(events);
    const result = await askAssistant(
      {
        message,
        today: options.today(),
        events: calendar.events,
        history: history.slice(-HISTORY_SENT),
      },
      await options.getAccessToken(),
    );
    thinking.remove();
    setBusy(false);
    showUsage(result.usage);

    if (!result.ok) {
      log.append(createError(result.message, message, bubble));
      scrollToEnd();
      return;
    }
    const plans = result.reply.actions.map((action) =>
      planAction(action, events, calendar.idsByRef),
    );
    const changes = plans.flatMap((plan) => (plan.ok ? [plan.change] : []));
    const problems = plans.flatMap((plan) => (plan.ok ? [] : [plan.problem]));
    const replyText =
      result.reply.reply ||
      (changes.length > 0 ? "Here's what I'll do:" : "") ||
      (problems.length === 0
        ? "Sorry, I didn't catch that. Try saying it another way."
        : "");
    const turn: AssistantTurn = {
      role: "assistant",
      text: summarize(replyText, changes, problems),
    };
    history.push({ role: "user", text: message }, turn);
    log.append(createAnswer(replyText, changes, problems, turn));
    scrollToEnd();
  }

  function createAnswer(
    replyText: string,
    changes: PlannedChange[],
    problems: string[],
    turn: AssistantTurn,
  ): HTMLElement {
    const answer = el("div", "assistant-message from-ai");
    if (replyText) {
      answer.append(el("p", "assistant-reply", replyText));
    }
    for (const change of changes) {
      answer.append(createCard(change.card));
    }
    for (const problem of problems) {
      answer.append(el("p", "assistant-problem", problem));
    }
    if (changes.length > 0) {
      answer.append(createConfirmButtons(changes, turn));
    }
    return answer;
  }

  /** Do it and Cancel; what Mark picked is added to the answer's history so the AI knows. */
  function createConfirmButtons(
    changes: PlannedChange[],
    turn: AssistantTurn,
  ): HTMLElement {
    const buttons = el("div", "assistant-confirm");
    const doIt = el(
      "button",
      "button primary small",
      changes.length === 1 ? "Do it" : `Do all ${changes.length}`,
    );
    doIt.type = "button";
    const cancel = el("button", "button secondary small", "Cancel");
    cancel.type = "button";
    buttons.append(cancel, doIt);

    const settle = (text: string) =>
      buttons.replaceChildren(el("span", "assistant-settled", text));
    doIt.addEventListener("click", () => {
      settle(
        changes.length === 1 ? "Done ✓" : `Done: ${changes.length} changes ✓`,
      );
      turn.text += "\n(The user tapped Do it, so these changes were made.)";
      dialog.close();
      options.onApply(
        (events) =>
          changes.reduce((next, change) => change.apply(next), events),
        changes.length === 1
          ? changes[0].message
          : `Made ${changes.length} changes`,
        changes.find((change) => change.date)?.date,
      );
    });
    cancel.addEventListener("click", () => {
      settle("Canceled. Nothing changed.");
      turn.text += "\n(The user tapped Cancel, so nothing changed.)";
      input.focus();
    });
    return buttons;
  }

  function createError(
    message: string,
    original: string,
    bubble: HTMLElement,
  ): HTMLElement {
    const error = el("div", "assistant-message from-ai");
    error.append(el("p", "assistant-problem", message));
    if (limitReached) {
      // Trying again can't help until tomorrow.
      return error;
    }
    const retry = el("button", "button secondary small", "Try again");
    retry.type = "button";
    retry.addEventListener("click", () => {
      // Sending again shows the message again, so the first copy goes.
      error.remove();
      bubble.remove();
      void send(original);
    });
    error.append(retry);
    return error;
  }

  form.addEventListener("submit", (submitEvent) => {
    submitEvent.preventDefault();
    const message = input.value.trim();
    if (!message || busy || limitReached) {
      return;
    }
    input.value = "";
    fitInput();
    void send(message);
  });
  input.addEventListener("input", fitInput);
  input.addEventListener("keydown", (key) => {
    // Enter sends; Shift+Enter starts a new line. Not while picking characters in an IME.
    if (key.key === "Enter" && !key.shiftKey && !key.isComposing) {
      key.preventDefault();
      form.requestSubmit();
    }
  });
  body
    .querySelector(".dialog-close")!
    .addEventListener("click", () => dialog.close());

  return {
    open() {
      const signedIn = options.isSignedIn();
      dialog.classList.toggle("is-signed-out", !signedIn);
      log.hidden = !signedIn;
      form.hidden = !signedIn;
      usageLine.hidden = !signedIn || !usageLine.textContent;
      signInNote.hidden = signedIn;
      if (!dialog.open) {
        dialog.showModal();
      }
      if (signedIn) {
        scrollToEnd();
        input.focus();
        void refreshUsage();
      }
    },
  };
}

/** One suggested change, colored like its event: "ADD · EXAM", the title, and when. */
function createCard(card: ChangeCard): HTMLElement {
  const element = el(
    "div",
    `change-card cat-${card.category}${
      card.verb === "Cancel" || card.verb === "Delete" ? " is-removal" : ""
    }`,
  );
  element.append(
    el(
      "span",
      "change-kind",
      `${card.verb} · ${CATEGORY_LABELS[card.category]}`,
    ),
    el("strong", "change-title", card.title),
    el("span", "change-when", card.when),
  );
  if (card.detail) {
    element.append(el("span", "change-detail", card.detail));
  }
  return element;
}

/** What the AI said and suggested, in words, for the next message's history. */
function summarize(
  replyText: string,
  changes: PlannedChange[],
  problems: string[],
): string {
  const lines = [
    replyText,
    ...changes.map(
      ({ card }) =>
        `Suggested: ${card.verb} ${CATEGORY_LABELS[card.category]} "${card.title}", ${card.when}${card.detail ? ` (${card.detail})` : ""}`,
    ),
    ...problems.map((problem) => `Couldn't do: ${problem}`),
  ];
  return lines.filter(Boolean).join("\n");
}
