import type { ClockTime } from "./types";

/** Whether this browser, as it's opened right now, can get notifications. */
export type ReminderSupport =
  | "ok"
  /** iPhones and iPads only allow them in an app opened from the Home Screen. */
  | "needs-home-screen"
  /** Mark said no earlier; only the device's settings can change that. */
  | "blocked"
  | "unsupported";

/** Why a reminder can't be turned on here yet. */
export type ReminderObstacle =
  { kind: "sign-in-first" } | { kind: Exclude<ReminderSupport, "ok"> };

/** What the Settings row shows about the daily reminder. */
export type ReminderStatus =
  { kind: "on"; time: ClockTime } | { kind: "off" } | ReminderObstacle;

/** What the Settings row shows about leave reminders. */
export type LeaveReminderStatus =
  | { kind: "on" }
  | { kind: "off" }
  /** Without the apartment on the map there's no walk to time. */
  | { kind: "set-apartment-first" }
  | ReminderObstacle;

/** iPads say they're Macs, but Macs don't have touch screens. */
function isIphoneOrIpad(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

export function reminderSupport(): ReminderSupport {
  const hasEverything =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  if (!hasEverything) {
    return isIphoneOrIpad() ? "needs-home-screen" : "unsupported";
  }
  return Notification.permission === "denied" ? "blocked" : "ok";
}
