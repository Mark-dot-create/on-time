import { chooseStartingData, parseCloudData, type AppData } from "./cloudData";
import { supabase } from "./supabase";

/** Changes made in quick succession are saved together after this pause. */
const SAVE_DELAY_MS = 500;

/**
 * Tells this open copy of the app apart from Mark's other devices, so it can
 * ignore its own saves when the database announces them.
 */
const DEVICE_ID =
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * How new data reached this device: "uploaded" (the account was empty, so it
 * now has this device's calendar), "loaded" (the account's calendar replaced
 * this device's when signing in), or "updated" (another device changed it).
 */
export type SyncChange = "uploaded" | "loaded" | "updated";

export interface CloudSync {
  /** Saves the latest data to the account (shortly, to batch quick edits). */
  save: (data: AppData) => void;
  /** Saves a change still waiting for its pause right away (before signing out). */
  flush: () => Promise<void>;
  /** Checks the account for changes, for when the app comes back to the front. */
  refresh: () => Promise<void>;
  stop: () => void;
}

interface CalendarRow {
  data: unknown;
  device_id: string | null;
  updated_at: string;
}

/**
 * Keeps this device and the signed-in account's calendar (one row in the
 * `calendars` table) in step, with live updates from Supabase Realtime.
 */
export function startCloudSync(
  uid: string,
  options: {
    getDeviceData: () => AppData;
    onRemoteChange: (data: AppData, change: SyncChange) => void;
    onError: (message: string) => void;
  },
): CloudSync {
  let stopped = false;
  let loaded = false;
  let timer: number | undefined;
  let waiting: AppData | null = null;
  /** When the newest version this device has (saved or received) was saved. */
  let newestSeen = 0;

  const write = async (data: AppData) => {
    const updatedAt = new Date().toISOString();
    const { error } = await supabase.from("calendars").upsert({
      user_id: uid,
      data,
      device_id: DEVICE_ID,
      updated_at: updatedAt,
    });
    if (error) {
      options.onError(
        "Couldn't save to your account. Your changes are on this device; they'll be saved with your next change.",
      );
    } else {
      newestSeen = Date.parse(updatedAt);
    }
  };

  const receive = (row: CalendarRow) => {
    const savedAt = Date.parse(row.updated_at);
    if (row.device_id === DEVICE_ID || savedAt <= newestSeen) {
      return;
    }
    newestSeen = savedAt;
    options.onRemoteChange(parseCloudData(row.data), "updated");
  };

  const load = async () => {
    const { data: row, error } = await supabase
      .from("calendars")
      .select("data, device_id, updated_at")
      .eq("user_id", uid)
      .maybeSingle<CalendarRow>();
    if (stopped) {
      return;
    }
    if (error) {
      options.onError(
        "Couldn't load your calendar from your account. Showing what's on this device.",
      );
      return;
    }
    if (loaded) {
      if (row) {
        receive(row);
      }
      return;
    }
    // First load after signing in on this device.
    loaded = true;
    waiting = null;
    const start = chooseStartingData(
      options.getDeviceData(),
      row ? parseCloudData(row.data) : null,
    );
    if (start.upload) {
      await write(start.data);
    } else if (row) {
      newestSeen = Date.parse(row.updated_at);
    }
    options.onRemoteChange(start.data, start.upload ? "uploaded" : "loaded");
  };

  const channel = supabase
    .channel(`calendar:${uid}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "calendars",
        filter: `user_id=eq.${uid}`,
      },
      (payload) => {
        const row = payload.new as Partial<CalendarRow>;
        if (loaded && row.data && row.updated_at) {
          receive(row as CalendarRow);
        }
      },
    )
    .subscribe();

  void load();

  const flush = async () => {
    window.clearTimeout(timer);
    if (waiting && loaded) {
      const data = waiting;
      waiting = null;
      await write(data);
    }
  };

  return {
    save(data) {
      waiting = data;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    flush,
    async refresh() {
      // A phone can miss live updates while the app is in the background.
      if (loaded && !waiting) {
        await load();
      }
    },
    stop() {
      stopped = true;
      window.clearTimeout(timer);
      waiting = null;
      void supabase.removeChannel(channel);
    },
  };
}
