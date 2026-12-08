/**
 * The link of a notification Mark tapped, which the service worker
 * (public/sw.js) leaves in the browser's cache storage under these names. An
 * iPhone may bring the app forward without the worker's message, so the app
 * looks here whenever it starts or comes forward.
 */
const TAPPED_CACHE = "on-time-tapped";
const TAPPED_KEY = "/tapped-notification";

/** A tap older than this is old news: the app came forward for some other reason. */
const FRESH_MS = 2 * 60_000;

/**
 * The part of the browser's cache storage used here, spelled out so the tests
 * (type-checked without the browser's types) can use this file too.
 */
interface CacheStorageLike {
  open(name: string): Promise<{
    match(key: string): Promise<{ json(): Promise<unknown> } | undefined>;
    delete(key: string): Promise<boolean>;
  }>;
}

/**
 * The link of a notification tapped in the last two minutes, or null. It's
 * removed as it's read, so each tap opens its event once.
 */
export async function takeTappedLink(now = Date.now()): Promise<string | null> {
  const storage = (globalThis as { caches?: CacheStorageLike }).caches;
  try {
    if (!storage) {
      return null;
    }
    const cache = await storage.open(TAPPED_CACHE);
    const saved = await cache.match(TAPPED_KEY);
    if (!saved) {
      return null;
    }
    await cache.delete(TAPPED_KEY);
    const { url, at } = (await saved.json()) as { url?: unknown; at?: unknown };
    return typeof url === "string" &&
      typeof at === "number" &&
      now - at < FRESH_MS
      ? url
      : null;
  } catch {
    // Storage that can't be read means nothing to open.
    return null;
  }
}
