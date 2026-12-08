# On Time

A class schedule web app that gets you to class on time. Import your UIUC course schedule (.ics), see your week with big, clear start times, and add your own events (work shifts, exams, meetings). Importing a new schedule replaces only the classes. On a phone, it opens on **Today**: your next class, when to leave for it, the rest of the day, and what's due today.

It works at other schools too: walking times, weather, and bus times follow your apartment, not UIUC.

**Just want to use it?** Open https://on-time-sepia.vercel.app and see [How to use On Time](HOW_TO_USE.md). The rest of this page is for running and changing the code.

Your schedule is saved in the browser on each device. Here is what leaves it:

- Your apartment address is looked up once on OpenStreetMap. The names of class buildings the app doesn't already know are searched there too, within about 10 km of the apartment.
- The weather comes from [Open-Meteo](https://open-meteo.com/) for your apartment's area, rounded to about 10 km, never the address itself.
- For bus times, the app sends the two map points of a trip to its own small bus server. In Champaign-Urbana that server uses MTD's timetable; elsewhere it asks Google's Routes API (only when the server has a Google key; see below).

People using the app read the same in its **Privacy** note (Account and settings → Privacy, `src/privacyDialog.ts`); keep the two in step.

## Getting your schedule file

Export your course schedule as an .ics file from UIUC Registration, then use **Import schedule** in the app.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
cp .env.example .env
npm run dev
```

Then open http://localhost:5173. The `.env` file holds your keys; it stays on your computer and git ignores it:

- `GEMINI_API_KEY` turns on **Ask AI** (free at https://aistudio.google.com/apikey; see below).
- `MTD_API_KEY` is your CU-MTD API key (free at https://mtd.dev/account/keys). It makes Getting there's bus live within half an hour of it (`server/mtdLive.ts`); the schedule-based bus times work without it. The deployed site needs it in Vercel's settings too.
- `GOOGLE_ROUTES_API_KEY` turns on bus times outside Champaign-Urbana, and on days MTD hasn't published yet (see **Bus times**).

## Ask AI

The **Ask AI** button opens a chat where you say what to change in plain words ("add my ECON 202 midterm Nov 12 7–9pm", "cancel REL 110 this Thursday"). The AI suggests changes as cards, and nothing changes until you tap **Do it**. It can add events, change an event on one day or every week, cancel a single day, and delete events you added yourself.

- It's only for signed-in accounts, so people who just have the link can't use up the free AI: the app sends the account's sign-in token, and the server asks Supabase to vouch for it before anything goes to Google.
- Each account gets **10 messages a day** (`ASSISTANT_DAILY_LIMIT` in `server/assistantUsage.ts`), starting over at midnight in Champaign, so one account can't use up the free AI for everyone. The line under the box says how many are left; at 0 the box locks until the next day. A message Google doesn't answer (busy, too slow) is given back. The count lives in the `assistant_usage` table (`supabase/migrations/20261130000000_assistant_usage.sql`), which only the server's secret key can reach, so it needs `SUPABASE_SECRET_KEY` (see **Daily reminder**); without it Ask AI says it can't check the count. Accounts listed in `ASSISTANT_UNLIMITED_USERS` (account ids from Supabase → Authentication → Users, separated by commas) have no limit.
- The app sends your message and a list of your classes and own events (names, days, times, places) to its server function `/api/assistant` (`server/assistantApi.ts`), which adds a table of dates and asks Google's Gemini. Homework, your apartment address, and your Canvas link are never sent.
- It uses Gemini's **free tier**: no credit card, so nothing can be billed. Each model allows about 5 requests a minute; when one is busy, the server tries a second model (`GEMINI_MODELS`). On the free tier Google may use what's sent to improve its products. Don't turn on billing in Google AI Studio unless you mean to pay.
- The app checks every suggestion against your real calendar (`src/assistant.ts`) and uses the same code as the Edit form to make the change.

## Bus times

Bus estimates come from MTD's public GTFS timetable in `server/data/mtd-gtfs.zip`, which covers one semester. When MTD publishes a new one (each semester), refresh it with:

```bash
npm run update-bus-data
```

While developing, the bus planner (`server/`) runs inside the Vite dev server at `/api/bus-trip`. On Vercel, `/api/bus-trip` and `/api/send-reminders` (which plans the bus for leave reminders on rainy and snowy days) each carry the timetable.

Where MTD's timetable can't answer (another town, or a day it hasn't published), the server asks Google's Routes API (`server/googleTransit.ts`), if `GOOGLE_ROUTES_API_KEY` is set. Google's answers are shown with "Google Maps" next to them and never saved, as its terms ask. A rainy-day reminder asks Google once, when the walking reminder would go out. The phone's Today screen asks about the next event's bus only on rainy and snowy days, at most every 15 minutes while it's open, keeping the answer in memory meanwhile.

Google bills this API: the first 10,000 requests a month are free, then $5 per 1,000. To set it up, in the [Google Cloud console](https://console.cloud.google.com/): make a project with billing turned on, enable the **Routes API**, create an API key restricted to the Routes API, and lower the Routes API's per-day quota to 300, so it can never pass the free 10,000 a month. Put the key in `.env`, and on Vercel:

```bash
npx vercel env add GOOGLE_ROUTES_API_KEY production
```

## Check it

```bash
npm test          # run the tests
npm run typecheck # check types
npm run format    # format the code with Prettier
npm run build     # build the site into dist/
```

## Demo video

`docs/demo/on-time-demo.mp4` is a one-minute video of On Time: setting it up on a laptop, its most important part (when to leave for each class), and a day with it on a phone. It's 1920×1080, ready to upload to YouTube; `on-time-demo.gif` is the same video for [How to use On Time](HOW_TO_USE.md), since GitHub plays GIFs in the page. `scripts/record-demo.mjs` records it: it starts the dev server, has Playwright click through the app with the sample schedule, a public campus address, and a made-up forecast, on a clock fixed to Wednesday, Oct 21, 2026, and draws title cards, captions, and the pointer on top. Re-record it whenever a change alters what it shows:

```bash
brew install ffmpeg   # once; turns the recordings into MP4 and GIF
npm run demo-video
```

## Accounts (Supabase / PostgreSQL)

Accounts (email + password) and the synced calendar use [Supabase](https://supabase.com): the accounts and a `calendars` table (one row per person) live in the same PostgreSQL database, and Supabase Realtime sends changes to a person's other devices.

- `supabase/migrations/` holds the database setup: the table, row-level security (each person can only read and change their own row), and live updates. Run it once in the Supabase dashboard's SQL Editor.
- `src/supabaseConfig.ts` holds the project URL and publishable key. Both are public by design; never put the secret (`service_role`) key there. Until they're filled in, the app works without accounts.
- `tests/calendarSecurity.test.ts` runs the same SQL in PGlite (Postgres inside the tests) and checks the security rules.
- **Delete account** (Account and settings, after typing the password again) asks `/api/delete-account` (`server/accountApi.ts`) to delete the signed-in account with the server's `SUPABASE_SECRET_KEY`. Every table's rows are set to go with the account (`on delete cascade`), so the calendar, reminders, and Ask AI counts are deleted too.

## Deploy

The app runs on [Vercel](https://vercel.com): the web app plus five small server functions (`/api/assistant`, `/api/bus-trip`, `/api/canvas-feed`, `/api/delete-account`, and `/api/send-reminders`, from `server/functions/`). It is deployed from this computer, not from GitHub:

```bash
npx vercel login
npm run deploy
```

`npm run deploy` builds everything into `.vercel/output` (`scripts/build-vercel.mjs`) and uploads it. The first time, Vercel asks which project to use.

Ask AI needs the Gemini key on Vercel too (once; it asks you to paste the key, which stays out of the code):

```bash
npx vercel env add GEMINI_API_KEY production
```

Its daily limit needs the `assistant_usage` table: run `supabase/migrations/20261130000000_assistant_usage.sql` once in the Supabase dashboard's SQL Editor, before deploying. To take the limit off your own account, add its id (Supabase → Authentication → Users → your row → User UID):

```bash
npx vercel env add ASSISTANT_UNLIMITED_USERS production
```

On an iPhone, open the link in Safari, tap Share, then **Add to Home Screen**.

## Daily reminder

Settings → **Daily reminder** sends one notification a day, at a time you choose on each device, listing the homework and tasks you haven't checked off: past due, due today, and due tomorrow. It stays quiet when none of those are left, and it works with the app closed. You need to be signed in; on an iPhone or iPad, the app must be opened from the Home Screen.

How it works:

- `public/sw.js`, the service worker, shows the notification and opens the homework list when you tap it. It also leaves the tapped link in cache storage, which the app checks as it comes forward (`src/tappedLink.ts`), because an iPhone may bring the app forward without passing the link on.
- The `push_subscriptions` table holds each browser's address, keys, chosen time, and time zone (`supabase/migrations/`, protected by row-level security).
- Every minute, a job in the database (`supabase/reminder-schedule.sql`) calls `/api/send-reminders` (`server/remindersApi.ts`). For each browser that's due, it reads the calendar, fetches Canvas fresh, writes the summary (`src/reminderSummary.ts`), and sends it encrypted (`server/webPush.ts`).

Setting it up on a new project takes three secrets, which stay out of the code:

- `VAPID_PRIVATE_KEY`: the private half of the app's notification keys. The public half is in `src/reminderConfig.ts`. Changing the keys means turning the reminder on again on every device.
- `CRON_SECRET`: any long random string. It proves a run was started by the database's job.
- `SUPABASE_SECRET_KEY`: from Supabase, Project Settings → API Keys → Secret keys. It can read every person's calendar, so it only ever goes in `.env` and Vercel's settings.

```bash
npx vercel env add SUPABASE_SECRET_KEY production
```

Add the other two the same way and deploy. Then, in the Supabase dashboard's SQL Editor, run `supabase/migrations/20261106000000_push_subscriptions.sql`, `supabase/migrations/20261109000000_leave_reminders.sql`, and `supabase/reminder-schedule.sql` once, with `__CRON_SECRET__` in the last replaced by the same `CRON_SECRET`.

## Leave reminders

Settings → **Leave reminders** sends a notification 10 minutes before it's time to leave for an event ("Leave by 10:43 for ECON 202"), on each device you turn it on. Tapping it opens the event with its Getting there box. It uses the same setup as the daily reminder, and needs your apartment set.

- `src/leaveReminder.ts` decides which events get one: today's events with a "leave by" time, which means a walk to a building the app knows, either from the apartment or from an event that ended within the hour before ("15 min walk from Wohlers Hall 141 to CIF 4029"). Both aim to arrive 5 minutes early; between classes, "leave by" is never before the earlier one ends. An event after one with no location counts as leaving from the apartment. Homework, canceled days, and a class in the same building as the one before get none.
- The same every-minute run (`server/remindersApi.ts`) sends them, and remembers which ones went out in the browser's `push_subscriptions` row so each comes once.

## Event reminders

Each event's form has a **Reminder** list (None, At start, 5 min … 1 day before). When the time comes, a notification says "ECON 202 Midterm starts in 15 min", and tapping it opens the event. It goes to every device where the daily reminder or leave reminders are on, using the same setup.

- `src/eventReminder.ts` holds the choices and decides which reminders are due, looking at today and tomorrow. A weekly class's reminder can be set for every week or one day, like its time.
- The same every-minute run (`server/remindersApi.ts`) sends them, and remembers which went out in the same list as leave reminders, so each comes once.
