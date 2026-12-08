// Runs public/sw.js against a stand-in for the browser, to check what a push
// shows and where tapping it goes. Real delivery needs a real phone.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { takeTappedLink } from "../src/tappedLink";

const SOURCE = readFileSync(
  new URL("../public/sw.js", import.meta.url),
  "utf8",
);

type Handler = (event: object) => void;

/** A stand-in for the browser's cache storage, shared by the worker and the app. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  return {
    async open(name: string) {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        put: async (key: string, response: Response) => {
          store.set(key, response);
        },
        match: async (key: string) => store.get(key)?.clone(),
        delete: async (key: string) => store.delete(key),
      };
    },
  };
}

function loadServiceWorker(openWindows: object[] = [], caches = fakeCaches()) {
  const handlers = new Map<string, Handler>();
  const showNotification = vi.fn(async () => {});
  const openWindow = vi.fn(async () => {});
  const skipWaiting = vi.fn();
  const self = {
    skipWaiting,
    addEventListener: (type: string, handler: Handler) =>
      handlers.set(type, handler),
    registration: { showNotification },
    clients: { matchAll: async () => openWindows, openWindow },
    caches,
  };
  runInNewContext(SOURCE, { self, console, Response });

  /** Fires an event and waits for the work it passed to waitUntil. */
  const fire = async (type: string, event: object) => {
    let work: Promise<unknown> = Promise.resolve();
    handlers.get(type)!({
      ...event,
      waitUntil: (promise: Promise<unknown>) => {
        work = promise;
      },
    });
    await work;
  };
  return { fire, showNotification, openWindow, skipWaiting, handlers };
}

const tap = (url: string) => ({
  notification: { close: vi.fn(), data: { url } },
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the service worker", () => {
  it("shows the reminder the server sent", async () => {
    const { fire, showNotification } = loadServiceWorker();
    await fire("push", {
      data: {
        json: () => ({
          title: "1 due today",
          body: "Today 23:59: Problem set 7",
          url: "/?open=homework",
        }),
      },
    });
    const [title, options] = showNotification.mock.calls[0] as unknown as [
      string,
      { body: string; tag: string; data: { url: string } },
    ];
    expect(title).toBe("1 due today");
    expect(options.body).toBe("Today 23:59: Problem set 7");
    expect(options.data.url).toBe("/?open=homework");
    expect(options.tag).toBe("daily-reminder");
  });

  it("gives a leave reminder its own tag, so it doesn't replace the daily one", async () => {
    const { fire, showNotification } = loadServiceWorker();
    await fire("push", {
      data: {
        json: () => ({
          title: "Leave by 10:43 for ECON 202",
          body: "12 min walk to Wohlers Hall 141 · starts 11:00",
          url: "/?open=event&id=e1&date=2026-11-06",
          tag: "leave 2026-11-06 11:00 e1",
        }),
      },
    });
    const [, options] = showNotification.mock.calls[0] as unknown as [
      string,
      { tag: string },
    ];
    expect(options.tag).toBe("leave 2026-11-06 11:00 e1");
  });

  it("takes over from an older version right away", () => {
    const { handlers, skipWaiting } = loadServiceWorker();
    handlers.get("install")!({});
    expect(skipWaiting).toHaveBeenCalled();
  });

  it("still shows something for a garbled message, as browsers require", async () => {
    const { fire, showNotification } = loadServiceWorker();
    await fire("push", {
      data: {
        json: () => {
          throw new Error("not JSON");
        },
      },
    });
    expect(showNotification).toHaveBeenCalledOnce();
    expect(showNotification.mock.calls[0]).toContain("On Time");
  });

  it("opens the app at the homework list when tapped with the app closed", async () => {
    const { fire, openWindow } = loadServiceWorker();
    const event = tap("/?open=homework");
    await fire("notificationclick", event);
    expect(event.notification.close).toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledWith("/?open=homework");
  });

  it("uses a copy of the app that's already open", async () => {
    const appWindow = {
      focus: vi.fn(async () => {}),
      postMessage: vi.fn(),
    };
    const { fire, openWindow } = loadServiceWorker([appWindow]);
    await fire("notificationclick", tap("/?open=homework"));
    expect(appWindow.focus).toHaveBeenCalled();
    expect(appWindow.postMessage).toHaveBeenCalledWith({
      open: "/?open=homework",
    });
    expect(openWindow).not.toHaveBeenCalled();
  });
  it("still tells an open app what to show when it can't bring it forward, as on an iPhone", async () => {
    const appWindow = {
      focus: vi.fn(async () => {
        throw new Error("not allowed");
      }),
      postMessage: vi.fn(),
    };
    const { fire } = loadServiceWorker([appWindow]);
    await fire("notificationclick", tap("/?open=event&id=e1&date=2026-11-19"));
    expect(appWindow.postMessage).toHaveBeenCalledWith({
      open: "/?open=event&id=e1&date=2026-11-19",
    });
  });
});

describe("a tapped notification's link left for the app", () => {
  const LINK = "/?open=event&id=e1&date=2026-11-19";

  it("is picked up once when the app comes forward", async () => {
    const caches = fakeCaches();
    vi.stubGlobal("caches", caches);
    const { fire } = loadServiceWorker([], caches);
    await fire("notificationclick", tap(LINK));
    expect(await takeTappedLink()).toBe(LINK);
    expect(await takeTappedLink()).toBeNull();
  });

  it("is ignored once it's a few minutes old", async () => {
    const caches = fakeCaches();
    vi.stubGlobal("caches", caches);
    const { fire } = loadServiceWorker([], caches);
    await fire("notificationclick", tap(LINK));
    expect(await takeTappedLink(Date.now() + 3 * 60_000)).toBeNull();
  });

  it("is nothing where the browser has no cache storage", async () => {
    vi.stubGlobal("caches", undefined);
    expect(await takeTappedLink()).toBeNull();
  });
});
