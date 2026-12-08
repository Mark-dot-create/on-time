/**
 * Records the one-minute demo video in docs/demo/: what On Time is for, how to
 * set it up on a laptop, its most important part (when to leave for each
 * class), and a day with it on a phone. The MP4 is 1920×1080, ready for
 * YouTube; HOW_TO_USE.md shows the GIF, which GitHub plays in the page.
 *
 *   npm run demo-video
 *
 * Playwright clicks through the app on the dev server the way a newcomer
 * would, with title cards, captions, and a visible pointer drawn on top, and
 * ffmpeg turns the recording into the MP4 and the GIF. Needs ffmpeg (on a Mac:
 * `brew install ffmpeg`).
 *
 * Everything shown is sample data, never anyone's real calendar: the test
 * schedule, a public campus address as the apartment, and a made-up forecast.
 * The clock is fixed to a Wednesday morning in the sample semester, so the
 * video comes out the same whenever it is recorded.
 */
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUTPUT_DIR = path.join(ROOT, "docs", "demo");
const VIDEO_NAME = "on-time-demo";
const SAMPLE_SCHEDULE = path.join(
  ROOT,
  "src",
  "test-fixtures",
  "sample-schedule.ics",
);
/** Siebel Center for Computer Science: a public building, not a home. */
const DEMO_APARTMENT = "201 N Goodwin Ave, Urbana, IL";
/** Wednesday, 8:12 in Champaign, before ASTR 100 at 9:00. */
const DEMO_NOW = new Date("2026-10-21T08:12:00-05:00");
const LIVE_LINK = "on-time-sepia.vercel.app";
/**
 * A laptop screen. Chrome's recorder captures it at this size whatever the
 * pixel density, so the MP4 is scaled up to 1920×1080 afterwards; YouTube
 * gives 1080p uploads a higher bitrate, which keeps the text crisp.
 */
const VIEWPORT = { width: 1280, height: 720 };
const MP4_SIZE = "1920:1080";
/** The phone part runs the app in a phone-sized frame on this page. */
const PHONE_STAGE_PATH = "__demo-phone";

const TITLE_CARD = {
  title: "On Time",
  line: "Know exactly when to leave for class.",
  small: "A class schedule app for UIUC students",
};
const PHONE_CARD = {
  title: "Every day, on your phone",
  line: "Add it to your Home Screen: Safari → Share → Add to Home Screen",
};
const END_CARD = {
  title: "On Time",
  line: "Know exactly when to leave for class.",
  small: `Free at ${LIVE_LINK}`,
};

/** A made-up forecast for the weeks around DEMO_NOW, shaped like Open-Meteo's. */
function sampleForecast() {
  // Sunday Oct 18 to Saturday Oct 31, 2026: [WMO weather code, high, low].
  const days = [
    [2, 17, 6],
    [0, 19, 8],
    [3, 15, 9],
    [61, 13, 8],
    [0, 16, 5],
    [2, 18, 7],
    [0, 20, 9],
    [3, 14, 6],
    [61, 11, 5],
    [2, 12, 3],
    [0, 13, 2],
    [3, 9, 1],
    [71, 3, -2],
    [2, 6, -1],
  ];
  const dates = days.map((_, index) => {
    const date = new Date(Date.UTC(2026, 9, 18 + index));
    return date.toISOString().slice(0, 10);
  });
  const hourly = {
    time: [],
    precipitation_probability: [],
    snowfall: [],
    weather_code: [],
  };
  dates.forEach((date, dayIndex) => {
    const [code] = days[dayIndex];
    for (let hour = 0; hour < 24; hour++) {
      // Wet days are wettest in the morning, so the 9:00 class gets the bus.
      const wet = code === 61 || code === 71;
      const chance = wet ? (hour >= 6 && hour <= 12 ? 80 : 30) : 5;
      hourly.time.push(`${date}T${String(hour).padStart(2, "0")}:00`);
      hourly.precipitation_probability.push(chance);
      hourly.snowfall.push(code === 71 && chance > 50 ? 0.4 : 0);
      hourly.weather_code.push(code);
    }
  });
  return {
    timezone: "America/Chicago",
    hourly,
    daily: {
      time: dates,
      weather_code: days.map(([code]) => code),
      temperature_2m_max: days.map(([, high]) => high),
      temperature_2m_min: days.map(([, , low]) => low),
    },
  };
}

/**
 * The page for the phone part: the app in a 390-pixel-wide frame drawn as a
 * phone, with room on the right for big captions. It's served from the app's
 * own address, so the frame sees the calendar set up in the laptop part. It
 * starts behind the phone card, so the cut from the laptop doesn't show.
 */
const PHONE_STAGE_HTML = `<!doctype html>
<html lang="en" data-demo-stage data-demo-card='${JSON.stringify(PHONE_CARD).replaceAll("'", "&#39;")}'>
  <head>
    <meta charset="utf-8" />
    <title>On Time</title>
    <style>
      html, body { margin: 0; height: 100%; background: #14161c; }
      .stage { box-sizing: border-box; height: 100%; display: flex;
        align-items: center; padding-left: 150px; visibility: hidden; }
      html.demo-ready .stage { visibility: visible; }
      .phone { padding: 10px; border-radius: 48px; background: #000;
        box-shadow: 0 0 0 2px #3a3f4b, 0 30px 80px rgb(0 0 0 / 0.5); }
      .phone-screen { display: block; width: 390px; height: 672px; border: 0;
        border-radius: 38px; background: #f7f5f0; }
    </style>
  </head>
  <body>
    <div class="stage">
      <div class="phone"><iframe class="phone-screen" src="/" title="On Time"></iframe></div>
    </div>
  </body>
</html>`;

/**
 * Drawn over every page in the recording, in the browser's top layer so it
 * sits above the app's dialogs (raised again each time one opens):
 * - a caption: bottom left on the laptop, narrow enough to stay clear of the
 *   centered forms and the app's own messages; big, beside the phone, on the
 *   phone page;
 * - a pointer that follows the mouse (a fingertip inside the phone), with a
 *   ring on each click;
 * - full-screen title cards;
 * - an orange outline on whatever data-demo-highlight marks.
 */
const OVERLAY_SCRIPT = `(() => {
  const install = () => {
    const stage = document.documentElement.hasAttribute("data-demo-stage");
    const touch = !stage && innerWidth < 700;
    const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const style = document.createElement("style");
    style.textContent = \`
      #demo-overlay { position: fixed; inset: 0; width: 100vw; height: 100vh;
        margin: 0; padding: 0; border: 0; background: transparent;
        overflow: visible; pointer-events: none; }
      #demo-overlay * { pointer-events: none; }
      .demo-caption { position: absolute; left: 24px; bottom: 24px;
        width: fit-content; max-width: 360px; padding: 12px 20px;
        border-radius: 14px; background: rgb(20 22 28 / 0.9); color: #fff;
        font: 600 21px/1.3 \${font}; box-shadow: 0 10px 30px rgb(0 0 0 / 0.25);
        opacity: 0; transform: translateY(12px);
        transition: opacity 250ms, transform 250ms; }
      .demo-caption.is-shown { opacity: 1; transform: none; }
      [data-demo-stage] .demo-caption { left: 640px; right: 80px; top: 50%;
        bottom: auto; max-width: none; padding: 4px 0 4px 26px;
        border-left: 6px solid #ff8c00; border-radius: 0; background: none;
        box-shadow: none; font: 700 38px/1.25 \${font};
        transform: translateY(calc(-50% + 14px)); }
      [data-demo-stage] .demo-caption.is-shown { transform: translateY(-50%); }
      .demo-pointer { position: absolute; left: 0; top: 0; width: 26px; height: 26px;
        transform: translate(-100px, -100px); }
      .demo-pointer svg { width: 26px; height: 26px; filter: drop-shadow(0 2px 3px rgb(0 0 0 / 0.35)); }
      .demo-pointer.is-touch { width: 34px; height: 34px; margin: -17px 0 0 -17px;
        border-radius: 50%; background: rgb(120 120 130 / 0.35);
        border: 2px solid rgb(255 255 255 / 0.9); box-shadow: 0 2px 8px rgb(0 0 0 / 0.3); }
      [data-demo-stage] .demo-pointer { display: none; }
      .demo-ripple { position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px;
        border-radius: 50%; border: 3px solid rgb(255 140 0 / 0.9);
        animation: demo-ripple 450ms ease-out forwards; }
      @keyframes demo-ripple { from { transform: scale(0.3); opacity: 1; }
        to { transform: scale(1.4); opacity: 0; } }
      .demo-card { position: absolute; inset: 0; display: flex; flex-direction: column;
        align-items: center; justify-content: center; gap: 14px; padding: 40px;
        background: #14161c; color: #fff; text-align: center; font-family: \${font};
        opacity: 0; transition: opacity 450ms; }
      .demo-card.is-shown { opacity: 1; }
      .demo-card-icon { width: 96px; height: 96px; border-radius: 22px; margin-bottom: 10px; }
      .demo-card-title { font-size: 60px; font-weight: 800; letter-spacing: -0.02em; }
      .demo-card-line { font-size: 30px; font-weight: 500; color: #e8e4da; }
      .demo-card-small { margin-top: 18px; font-size: 22px; font-weight: 600; color: #ffa53d; }
      [data-demo-highlight] { outline: 3px solid #ff8c00 !important;
        outline-offset: 4px; border-radius: 8px;
        animation: demo-glow 700ms ease-in-out infinite alternate; }
      @keyframes demo-glow { from { outline-color: rgb(255 140 0 / 1); }
        to { outline-color: rgb(255 140 0 / 0.35); } }
    \`;
    document.head.append(style);
    const layer = document.createElement("div");
    layer.id = "demo-overlay";
    layer.popover = "manual";
    const caption = document.createElement("div");
    caption.className = "demo-caption";
    const pointer = document.createElement("div");
    pointer.className = touch ? "demo-pointer is-touch" : "demo-pointer";
    if (!touch) {
      pointer.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 2l16 11-7 1.4 4 7.6-3 1.5-4-7.7L4 21z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    }
    const card = document.createElement("div");
    card.className = "demo-card";
    card.innerHTML = '<img class="demo-card-icon" src="/icons/apple-touch-icon.png" alt=""><div class="demo-card-title"></div><div class="demo-card-line"></div><div class="demo-card-small"></div>';
    layer.append(caption, pointer, card);
    document.body.append(layer);
    layer.showPopover();
    const raise = () => {
      layer.hidePopover();
      layer.showPopover();
    };
    new MutationObserver(raise).observe(document.body, {
      attributes: true,
      attributeFilter: ["open"],
      subtree: true,
    });
    addEventListener("mousemove", (event) => {
      pointer.style.transform = \`translate(\${event.clientX}px, \${event.clientY}px)\`;
    }, true);
    addEventListener("mousedown", (event) => {
      const ripple = document.createElement("div");
      ripple.className = "demo-ripple";
      ripple.style.left = event.clientX + "px";
      ripple.style.top = event.clientY + "px";
      layer.append(ripple);
      setTimeout(() => ripple.remove(), 500);
    }, true);
    window.demoCaption = (text) => {
      caption.classList.remove("is-shown");
      setTimeout(() => {
        caption.textContent = text;
        caption.classList.toggle("is-shown", text !== "");
      }, text === "" ? 0 : 200);
    };
    window.demoCard = (content, instant) => {
      if (content) {
        card.querySelector(".demo-card-title").textContent = content.title;
        card.querySelector(".demo-card-line").textContent = content.line ?? "";
        card.querySelector(".demo-card-small").textContent = content.small ?? "";
      }
      card.style.transition = instant ? "none" : "";
      card.classList.toggle("is-shown", Boolean(content));
    };
    const startCard = document.documentElement.dataset.demoCard;
    if (startCard) {
      window.demoCard(JSON.parse(startCard), true);
    }
  };
  if (document.readyState === "loading") {
    addEventListener("DOMContentLoaded", install);
  } else {
    install();
  }
})();`;

/** Helpers that move, click, and point things out like a person would. */
function director(page) {
  const pause = (ms) => page.waitForTimeout(ms);
  return {
    pause,
    async caption(text, ms = 0) {
      await page.evaluate((value) => window.demoCaption(value), text);
      await pause(ms);
    },
    /** Shows a full-screen card (or, with null, fades it away). */
    async card(content, ms = 0, instant = false) {
      await page.evaluate(
        ([value, now]) => window.demoCard(value, now),
        [content, instant],
      );
      await pause(ms);
    },
    /** Glides the pointer to the middle of `locator` and clicks it. */
    async click(locator) {
      await locator.scrollIntoViewIfNeeded();
      const box = await locator.boundingBox();
      if (!box) throw new Error(`Nothing to click for ${locator}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
        steps: 22,
      });
      await pause(220);
      await page.mouse.down();
      await pause(90);
      await page.mouse.up();
    },
    async type(locator, text) {
      await this.click(locator);
      await locator.pressSequentially(text, { delay: 45 });
    },
    /** Outlines `locator` in orange for `ms`, to point it out. */
    async highlight(locator, ms) {
      await locator.scrollIntoViewIfNeeded();
      await locator.evaluate((element) =>
        element.setAttribute("data-demo-highlight", ""),
      );
      await pause(ms);
      await locator.evaluate((element) =>
        element.removeAttribute("data-demo-highlight"),
      );
    },
    /** Scrolls in small steps, so it reads as a scroll, not a jump. */
    async scroll(distance) {
      const steps = Math.ceil(Math.abs(distance) / 40);
      for (let step = 0; step < steps; step++) {
        await page.mouse.wheel(0, distance / steps);
        await pause(16);
      }
    },
  };
}

/** Setting up on a laptop, then the most important part: when to leave. */
async function laptopPart(page, demo) {
  await demo.card(null, 700);
  await page.mouse.move(640, 380, { steps: 10 });
  await demo.caption("Set it up once, in three steps", 2000);

  await demo.caption(
    "1. Import your schedule: the .ics file from UIUC Registration",
  );
  const chooser = page.waitForEvent("filechooser");
  await demo.click(
    page.getByRole("button", { name: "Import schedule (.ics)" }),
  );
  await (await chooser).setFiles(SAMPLE_SCHEDULE);
  await page.getByText("ASTR 100").first().waitFor();
  await demo.pause(2000);

  await demo.caption("2. Set your apartment, so On Time knows your walk");
  await demo.click(page.getByRole("button", { name: "Set apartment" }));
  const address = page.getByRole("dialog").getByRole("textbox");
  await demo.type(address, DEMO_APARTMENT);
  await demo.pause(300);
  await demo.click(
    page.getByRole("dialog").getByRole("button", { name: "Save" }),
  );
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await demo.pause(1000);

  await demo.caption("3. Connect Canvas to see your homework (optional)");
  await demo.click(page.getByRole("button", { name: "Connect Canvas" }));
  await demo.pause(2200);
  await demo.click(
    page.getByRole("dialog").getByRole("button", { name: "Close" }),
  );
  await demo.click(
    page
      .getByRole("region", { name: "Finish setting up" })
      .getByRole("button", { name: "Close" }),
  );

  await demo.caption("The most important part: when to leave for class");
  // Monday, Wednesday, Friday: Wednesday is today, with rain and the bus.
  await demo.click(page.locator(".week-view").getByText("ASTR 100").nth(1));
  const details = page.getByRole("dialog");
  await details.getByText("Getting there").waitFor();
  await demo.pause(1400);
  await demo.caption("Your walk from home, and the minute to leave");
  await demo.highlight(
    details.locator(".travel-estimate", { hasText: "Walk" }),
    3800,
  );
  await demo.caption("Rain coming? It tells you, and picks the bus to take");
  await demo.highlight(details.locator(".weather-advice"), 1800);
  await demo.highlight(details.locator(".bus-estimate"), 2400);
  await demo.click(details.getByRole("button", { name: "Close" }));

  await demo.caption("Add your own events: shifts, exams, meetings");
  await demo.click(
    page.getByRole("button", { name: "Add event", exact: true }),
  );
  const form = page.getByRole("dialog");
  await demo.type(form.getByRole("textbox", { name: "What" }), "Retail shift");
  await demo.click(form.locator(".category-picker").getByText("Work"));
  await form.locator('input[name="date"]').fill("2026-10-23");
  await form.locator('input[name="startTime"]').fill("17:00");
  await form.locator('input[name="endTime"]').fill("21:00");
  await demo.pause(300);
  await demo.click(form.locator(".repeat-label"));
  await demo.pause(300);
  await demo.click(form.locator(".dialog-actions .button.primary"));
  await form.waitFor({ state: "hidden" });
  await demo.scroll(360);
  await demo.pause(1600);
  await demo.caption("");
  await demo.card(PHONE_CARD, 2200);
}

/** A day on the phone: Today, directions, leave reminders, and the week. */
async function phonePart(page, demo, appUrl) {
  await page.goto(new URL(PHONE_STAGE_PATH, appUrl).href);
  const phone = page.frameLocator(".phone-screen");
  const today = phone.getByRole("region", { name: "Today" });
  await today.locator(".today-next").waitFor();
  await page.evaluate(() =>
    document.documentElement.classList.add("demo-ready"),
  );
  await demo.card(null, 600);

  await demo.caption("Open it: your next class, and exactly when to leave");
  await demo.highlight(today.locator(".today-next .today-travel"), 4400);

  await demo.caption("Tap it for the walk and the bus");
  await demo.click(today.locator(".today-next"));
  const details = phone.getByRole("dialog");
  await details.getByText("Getting there").waitFor();
  await demo.pause(3000);
  await demo.click(details.getByRole("button", { name: "Close" }));

  await demo.caption(
    "Sign in and turn on Leave reminders: your phone tells you when to go",
  );
  await demo.click(phone.getByRole("button", { name: "Account and settings" }));
  const settings = phone.getByRole("dialog");
  await demo.highlight(
    settings.locator(".settings-row", { hasText: "Leave reminders" }),
    4000,
  );
  await demo.click(settings.getByRole("button", { name: "Close" }));

  await demo.caption("And your whole week, with the weather");
  await demo.click(phone.getByRole("button", { name: "Week", exact: true }));
  await demo.pause(500);
  await demo.scroll(600);
  await demo.pause(1800);
  await demo.caption("");
  await demo.card(END_CARD, 5000);
}

/** Records the whole video; returns the raw recording and where to cut it. */
async function record(browser, appUrl, videoDir) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    timezoneId: "America/Chicago",
    locale: "en-US",
    colorScheme: "light",
    // Like a phone that said yes, so Leave reminders shows its real next
    // step (sign in) rather than "Notifications are blocked".
    permissions: ["notifications"],
    recordVideo: { dir: videoDir, size: VIEWPORT },
  });
  await context.clock.setFixedTime(DEMO_NOW);
  await context.route("https://api.open-meteo.com/**", (route) =>
    route.fulfill({ json: sampleForecast() }),
  );
  await context.route(new URL(PHONE_STAGE_PATH, appUrl).href, (route) =>
    route.fulfill({ contentType: "text/html", body: PHONE_STAGE_HTML }),
  );
  await context.addInitScript(OVERLAY_SCRIPT);

  const started = Date.now();
  const page = await context.newPage();
  const demo = director(page);
  await page.goto(appUrl);
  await page.getByText("Welcome to On Time").waitFor();
  await demo.card(TITLE_CARD, 0, true);
  const trimStart = (Date.now() - started) / 1000 + 0.3;
  await demo.pause(3400);

  await laptopPart(page, demo);
  await phonePart(page, demo, appUrl);

  const video = page.video();
  await context.close();
  return { video: await video.path(), trimStart };
}

/**
 * Writes the MP4 (1080p, for YouTube) and the GIF (for GitHub). The MP4's
 * quality setting (CRF 22) keeps the one-minute video under 5 MB, the size
 * Mark asked for; a lower number looks sharper but makes a bigger file.
 */
function convert({ video, trimStart }) {
  const start = trimStart.toFixed(2);
  const mp4 = path.join(OUTPUT_DIR, `${VIDEO_NAME}.mp4`);
  const gif = path.join(OUTPUT_DIR, `${VIDEO_NAME}.gif`);
  execFileSync("ffmpeg", [
    ...["-y", "-loglevel", "error", "-ss", start, "-i", video],
    ...["-vf", `scale=${MP4_SIZE}:flags=lanczos`, "-r", "30"],
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "22"],
    ...["-preset", "slow", "-movflags", "+faststart", mp4],
  ]);
  execFileSync("ffmpeg", [
    ...["-y", "-loglevel", "error", "-ss", start, "-i", video, "-vf"],
    "fps=7,scale=880:-1:flags=lanczos,split[a][b];" +
      "[a]palettegen=max_colors=96:stats_mode=diff[p];" +
      "[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
    gif,
  ]);
  console.log(
    `Wrote ${path.relative(ROOT, mp4)} and ${path.relative(ROOT, gif)}`,
  );
}

const server = await createServer({
  root: ROOT,
  logLevel: "warn",
  server: { port: 5199 },
});
await server.listen();
const appUrl = server.resolvedUrls.local[0];
const videoDir = await mkdtemp(path.join(tmpdir(), "on-time-demo-"));
// Full Chrome rather than Playwright's lighter headless shell, which answers
// "denied" for notifications even when they're allowed.
const browser = await chromium.launch({ channel: "chromium" });
try {
  await mkdir(OUTPUT_DIR, { recursive: true });
  convert(await record(browser, appUrl, videoDir));
} finally {
  await browser.close();
  await server.close();
  await rm(videoDir, { recursive: true, force: true });
}
