// On Time's service worker: the small helper a browser keeps around so a
// notification can appear while the app is closed. That's its only job. It has
// no "fetch" handler and caches nothing, so the app always loads fresh.

// A new version of this file takes over right away instead of waiting for
// every copy of the app to close.
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("push", (event) => {
  event.waitUntil(showReminder(event));
});

function showReminder(event) {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Browsers require a notification for every push, so a garbled one still shows.
  }
  return self.registration.showNotification(message.title ?? "On Time", {
    body: message.body ?? "You have work left to do.",
    icon: "/icons/icon-192.png",
    // A newer daily reminder replaces an older one instead of stacking up; each
    // leave reminder comes with a tag of its own.
    tag: message.tag ?? "daily-reminder",
    data: { url: message.url ?? "/" },
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openApp(event.notification.data?.url ?? "/"));
});

// Where a tapped notification's link waits for the app (src/tappedLink.ts
// reads it, by the same names). An iPhone brings the app forward by itself
// when a notification is tapped, but may not let this worker focus it or get
// a message to it, so the app also looks here whenever it comes forward.
const TAPPED_CACHE = "on-time-tapped";
const TAPPED_KEY = "/tapped-notification";

async function rememberTapped(url) {
  try {
    const cache = await self.caches.open(TAPPED_CACHE);
    await cache.put(
      TAPPED_KEY,
      new Response(JSON.stringify({ url, at: Date.now() })),
    );
  } catch {
    // Without storage, the message below still works where it can.
  }
}

/** Tells a copy of the app that's already open what to show, or else opens one. */
async function openApp(url) {
  await rememberTapped(url);
  const open = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  if (open.length === 0) {
    await self.clients.openWindow(url);
    return;
  }
  // The message goes first, so the app learns what to open even if focusing fails.
  for (const client of open) {
    client.postMessage({ open: url });
  }
  try {
    await open[0].focus();
  } catch {
    // The phone brings the app forward itself.
  }
}
