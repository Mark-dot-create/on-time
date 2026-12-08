import { deviceTimeZone } from "./dates";
import { VAPID_PUBLIC_KEY } from "./reminderConfig";
import { reminderSupport } from "./reminderSupport";
import { supabase } from "./supabase";
import type { ClockTime } from "./types";

const COULD_NOT_SAVE =
  "Couldn't set up notifications on this device. Check your connection and try again.";

function base64UrlToBytes(value: string) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/** This browser's address for notifications, signing it up the first time. */
async function browserSubscription(): Promise<PushSubscription> {
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  return (
    (await registration.pushManager.getSubscription()) ??
    registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToBytes(VAPID_PUBLIC_KEY),
    })
  );
}

/** Which reminders this device gets. */
export interface DeviceReminders {
  /** When the daily reminder goes off, or null when it's off here. */
  dailyTime: ClockTime | null;
  /** Whether to notify when it's time to leave for an event. */
  leave: boolean;
}

/** Saves this browser's row, so the server knows where and when to remind. */
async function saveRow(
  uid: string,
  reminders: DeviceReminders,
  extra: { last_sent_on?: null } = {},
): Promise<void> {
  const { endpoint, keys } = (await browserSubscription()).toJSON();
  const { error } = await supabase.from("push_subscriptions").upsert({
    endpoint,
    user_id: uid,
    p256dh: keys?.p256dh,
    auth: keys?.auth,
    remind_at: reminders.dailyTime,
    leave_reminders: reminders.leave,
    time_zone: deviceTimeZone(),
    updated_at: new Date().toISOString(),
    ...extra,
  });
  if (error) {
    throw error;
  }
}

/**
 * Saves which reminders this device gets; with both off, it stops listening.
 * A new daily time counts as a fresh start, so it can fire today even if
 * today's reminder already went out. Resolves to a message to show, or null
 * when it worked.
 */
export async function saveDeviceReminders(
  uid: string,
  reminders: DeviceReminders,
  dailyTimeChanged: boolean,
): Promise<string | null> {
  if (!reminders.dailyTime && !reminders.leave) {
    return removeDeviceReminders();
  }
  try {
    await saveRow(
      uid,
      reminders,
      dailyTimeChanged ? { last_sent_on: null } : {},
    );
    return null;
  } catch {
    return COULD_NOT_SAVE;
  }
}

/**
 * Keeps the row current when the app opens: browsers sometimes replace their
 * address, and the time zone can change. Failures wait for the next open.
 */
export async function refreshDeviceReminders(
  uid: string,
  reminders: DeviceReminders,
): Promise<void> {
  if (reminderSupport() !== "ok" || Notification.permission !== "granted") {
    return;
  }
  try {
    await saveRow(uid, reminders);
  } catch {
    // Offline; the row stays as it was.
  }
}

/** Turns every reminder off here. Resolves to a message to show, or null when it worked. */
export async function removeDeviceReminders(): Promise<string | null> {
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) {
      return null;
    }
    const { error } = await supabase
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", subscription.endpoint);
    if (error) {
      return COULD_NOT_SAVE;
    }
    await subscription.unsubscribe();
    return null;
  } catch {
    return COULD_NOT_SAVE;
  }
}
