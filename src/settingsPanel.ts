import type { Account } from "./account";
import { calendarTitle } from "./calendarTitle";
import { formatClockTime } from "./dates";
import { DIALOG_HEADER_MARKUP, el } from "./dom";
import { LEAVE_HEADS_UP_MINUTES } from "./leaveReminder";
import type {
  LeaveReminderStatus,
  ReminderObstacle,
  ReminderStatus,
} from "./reminderSupport";
import type { CanvasSettings, Home } from "./types";

export interface SettingsPanel {
  open: () => void;
}

export interface SettingsPanelOptions {
  accountsAvailable: boolean;
  getAccount: () => Account | null;
  getHome: () => Home;
  getCanvas: () => CanvasSettings;
  getReminderStatus: () => ReminderStatus;
  getLeaveReminderStatus: () => LeaveReminderStatus;
  onSignIn: () => void;
  onSignOut: () => void;
  onEditName: () => void;
  onEditHome: () => void;
  onEditCanvas: () => void;
  onEditReminder: () => void;
  onSetLeaveReminders: (on: boolean) => void;
  onShowPrivacy: () => void;
  onDeleteAccount: () => void;
}

/** One place for the account, the apartment, and the Canvas link. */
export function createSettingsPanel(
  options: SettingsPanelOptions,
): SettingsPanel {
  const dialog = el("dialog", "event-dialog");
  const panel = el("div", "event-form");
  panel.innerHTML = DIALOG_HEADER_MARKUP;
  panel.querySelector(".dialog-title")!.textContent = "Account and settings";
  const rows = el("div", "settings-rows");
  panel.append(rows);
  dialog.append(panel);
  document.body.append(dialog);
  panel
    .querySelector(".dialog-close")!
    .addEventListener("click", () => dialog.close());

  /**
   * A row closes the panel before its action opens the next dialog. A row with
   * no action only explains something, with no button. A `danger` button's
   * words are red, for something that can't be undone.
   */
  const row = (
    heading: string,
    detail: string,
    buttonLabel?: string,
    action?: () => void,
    danger = false,
  ) => {
    const item = el("section", "settings-row");
    const text = el("div", "settings-text");
    text.append(el("h3", undefined, heading), el("p", undefined, detail));
    item.append(text);
    if (buttonLabel && action) {
      const button = el(
        "button",
        `button secondary small${danger ? " is-danger" : ""}`,
        buttonLabel,
      );
      button.type = "button";
      button.addEventListener("click", () => {
        dialog.close();
        action();
      });
      item.append(button);
    }
    return item;
  };

  /** Why a kind of reminder can't be turned on here yet, and what to do about it. */
  const obstacleRow = (heading: string, obstacle: ReminderObstacle) => {
    switch (obstacle.kind) {
      case "sign-in-first":
        return row(
          heading,
          "Sign in first, so reminders can see your calendar while the app is closed.",
          "Sign in",
          options.onSignIn,
        );
      case "needs-home-screen":
        return row(
          heading,
          "On iPhone and iPad, this only works in the app on your Home Screen. In Safari, tap Share, then Add to Home Screen, and open On Time from there.",
        );
      case "blocked":
        return row(
          heading,
          "Notifications are blocked for On Time. Allow them in this device's or browser's settings, then come back here.",
        );
      case "unsupported":
        return row(heading, "This browser can't show notifications.");
    }
  };

  const reminderRow = () => {
    const status = options.getReminderStatus();
    const heading = "Daily reminder";
    switch (status.kind) {
      case "on":
        return row(
          heading,
          `On at ${formatClockTime(status.time)} every day on this device, with the work you haven't checked off.`,
          "Change",
          options.onEditReminder,
        );
      case "off":
        return row(
          heading,
          "Off on this device. Get one notification a day with the work you haven't checked off.",
          "Turn on",
          options.onEditReminder,
        );
      default:
        return obstacleRow(heading, status);
    }
  };

  const leaveReminderRow = () => {
    const status = options.getLeaveReminderStatus();
    const heading = "Leave reminders";
    switch (status.kind) {
      case "on":
        return row(
          heading,
          `On for this device. ${LEAVE_HEADS_UP_MINUTES} minutes before it's time to leave your apartment for an event, a notification tells you when to go, and which bus to take when rain or snow is likely.`,
          "Turn off",
          () => options.onSetLeaveReminders(false),
        );
      case "off":
        return row(
          heading,
          `Off on this device. Get a notification ${LEAVE_HEADS_UP_MINUTES} minutes before it's time to leave your apartment for a class or other event, with the bus to take when rain or snow is likely.`,
          "Turn on",
          () => options.onSetLeaveReminders(true),
        );
      case "set-apartment-first":
        return row(
          heading,
          "Set your apartment first, so On Time knows how long each walk takes.",
          "Set",
          options.onEditHome,
        );
      default:
        return obstacleRow(heading, status);
    }
  };

  const render = () => {
    const account = options.getAccount();
    const home = options.getHome();
    const canvas = options.getCanvas();
    const items: HTMLElement[] = [];
    if (options.accountsAvailable && account) {
      items.push(
        row(
          "Account",
          `Signed in as ${account.email}. Your calendar syncs across your devices.`,
          "Sign out",
          options.onSignOut,
        ),
        row(
          "Name",
          account.name
            ? `${account.name} · shown as “${calendarTitle(account.name)}”`
            : "Not set. Add one to see “Your name's Calendar” at the top.",
          account.name ? "Change" : "Add",
          options.onEditName,
        ),
      );
    } else if (options.accountsAvailable) {
      items.push(
        row(
          "Account",
          "Sign in to use On Time on all your devices.",
          "Sign in",
          options.onSignIn,
        ),
      );
    }
    items.push(
      row(
        "Apartment",
        home.address || "Not set. Directions and walking times start here.",
        home.address ? "Change" : "Set",
        options.onEditHome,
      ),
      row(
        "Canvas",
        canvas.feedUrl
          ? `Connected${canvas.lastSynced ? ` · homework updated ${timeAgo(canvas.lastSynced)}` : ""}`
          : "Not connected. Homework due dates come from here.",
        canvas.feedUrl ? "Change" : "Connect",
        options.onEditCanvas,
      ),
    );
    if (options.accountsAvailable) {
      items.push(reminderRow(), leaveReminderRow());
    }
    items.push(
      row(
        "Privacy",
        "What On Time saves, where, and who can see it.",
        "Read",
        options.onShowPrivacy,
      ),
    );
    if (options.accountsAvailable && account) {
      // Last, away from everyday settings, since it can't be undone.
      items.push(
        row(
          "Delete account",
          "Deletes your account and everything saved in it, on every device.",
          "Delete…",
          options.onDeleteAccount,
          true,
        ),
      );
    }
    rows.replaceChildren(...items);
  };

  return {
    open() {
      render();
      dialog.showModal();
    },
  };
}

/** "just now", "12 min ago", "3 hr ago", "2 days ago". */
export function timeAgo(isoTime: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(isoTime)) / 60_000));
  if (minutes < 1) {
    return "just now";
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours} hr ago`;
  }
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
