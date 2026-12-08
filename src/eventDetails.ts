import { fetchBusTrip } from "./bus";
import type { BusAnswer, BusTrip } from "./busTypes";
import {
  formatClockTime,
  formatMonthDay,
  formatWeekdayShort,
  fromMinutes,
  toMinutes,
} from "./dates";
import {
  busFits,
  busQueryFor,
  chooseTravel,
  directionsUrl,
  placeOf,
  placeUrl,
  walkPlan,
  weatherMinutesText,
  type Place,
  type TripStart,
  type WalkPlan,
} from "./directions";
import { el, externalLink } from "./dom";
import type { Occurrence } from "./schedule";
import type { ClockTime, DateKey, PlaceBook } from "./types";
import { ARRIVE_EARLY_MINUTES } from "./walking";
import { WEATHER_CREDIT_URL, weatherText, type Forecast } from "./weather";

/** Where an event is and how to get there, shown when Mark taps it. */
export function renderEventDetails(
  occurrence: Occurrence,
  start: TripStart,
  places: PlaceBook,
  forecast: Promise<Forecast | null>,
  onSetHome: () => void,
): HTMLElement {
  const details = el("div", "details");
  const where = section("Where");
  const place = placeOf(occurrence, places);
  if (!place) {
    where.append(
      el("p", "details-muted", "No place yet. Use Edit to add one."),
    );
    details.append(where);
    return details;
  }
  where.append(
    el("p", "details-place", place.label),
    externalLink(
      place.address ?? "Open in Google Maps",
      placeUrl(place),
      "details-address",
    ),
  );
  details.append(
    where,
    renderGettingThere(occurrence, place, start, forecast, onSetHome),
  );
  return details;
}

function renderGettingThere(
  occurrence: Occurrence,
  place: Place,
  start: TripStart,
  forecast: Promise<Forecast | null>,
  onSetHome: () => void,
): HTMLElement {
  const block = section("Getting there");
  if (start.kind === "same-building") {
    block.append(
      el(
        "p",
        "details-muted",
        `Same building as ${start.from.name}, which ends at ${formatClockTime(start.from.endTime)}. No travel needed.`,
      ),
    );
    return block;
  }

  const from = el("p", "details-muted");
  if (start.kind === "previous") {
    from.append(
      `From ${start.from.name} at ${start.place.label}, which ends at ${formatClockTime(start.from.endTime)}`,
    );
  } else if (start.kind === "home") {
    from.append("From home · ", linkButton("Change", onSetHome));
  } else {
    from.append(
      "From where you are now · ",
      linkButton("Set your apartment", onSetHome),
      " for walking times",
    );
  }

  const buttons = el("div", "travel-buttons");
  buttons.append(
    externalLink(
      "Walk ↗",
      directionsUrl(place, start, "walking"),
      "button secondary",
    ),
    externalLink(
      "Bus ↗",
      directionsUrl(place, start, "transit"),
      "button secondary",
    ),
  );
  block.append(from);
  const plan = walkPlan(occurrence, place, start);
  // The walk at its usual pace shows at once; once the forecast is in, snow or
  // rain likely on the way adds time.
  const walk = plan
    ? forecast.then(
        (forecast) => walkPlan(occurrence, place, start, forecast) ?? plan,
        () => plan,
      )
    : Promise.resolve(null);
  const query = busQueryFor(occurrence, place, start);
  // Asked once, for both the bus line and the weather advice; live from MTD
  // when the bus leaves within half an hour.
  const bus = query ? fetchBusTrip(query, true) : null;
  if (plan) {
    const walkLine = renderWalkPlan(plan);
    void walk.then((inWeather) => {
      if (inWeather && inWeather.weatherMinutes > 0) {
        walkLine.replaceWith(renderWalkPlan(inWeather));
      }
    });
    block.append(renderWeatherAdvice(start, bus, walk), walkLine);
  } else if (start.kind === "home" && !start.location) {
    block.append(
      el(
        "p",
        "details-muted",
        "Your apartment isn't on the map yet, so there's no walking time.",
      ),
    );
  } else if (start.kind !== "current-location") {
    block.append(
      el("p", "details-muted", "No walking time for this place yet."),
    );
  }
  if (bus) {
    block.append(renderBusEstimate(bus, start, walk, occurrence.startTime));
  }
  const footnote = el(
    "p",
    "details-footnote",
    "Bus times come from MTD in Champaign-Urbana, live within half an hour of the bus, and from Google Maps elsewhere. Weather by ",
  );
  footnote.append(
    externalLink("Open-Meteo.com", WEATHER_CREDIT_URL, "credit-link"),
    ".",
  );
  block.append(buttons, footnote);
  return block;
}

/**
 * "Rain likely (80%) around 10:43, so take the bus and stay dry." Same rule
 * as the leave reminder. Stays hidden when the forecast doesn't cover the day.
 */
function renderWeatherAdvice(
  start: TripStart,
  bus: Promise<BusAnswer> | null,
  walkInWeather: Promise<WalkPlan | null>,
): HTMLElement {
  const line = el("p", "weather-advice");
  line.hidden = true;
  void walkInWeather.then(async (walk) => {
    const weather = walk?.weather;
    if (!walk || !weather) {
      return;
    }
    const around = `${weatherText(weather)} around ${formatClockTime(walk.leaveBy)}`;
    let advice = `${around}, so walk.`;
    if (weather.wet) {
      try {
        const answer = bus ? await bus : null;
        advice =
          chooseTravel(weather, answer, start).mode === "bus"
            ? `${around}, so take the bus and stay dry.`
            : `${around}, but no bus fits, so walk.`;
      } catch {
        // The bus line below says bus times couldn't be loaded.
        advice = `${around}.`;
      }
    }
    line.textContent = advice;
    line.classList.toggle("is-wet", weather.wet);
    line.hidden = false;
  });
  return line;
}

/**
 * The bus line: "Checking bus times…" until the bus server answers and the
 * forecast is in, so "walking is as fast" goes by the walk in that weather.
 */
function renderBusEstimate(
  bus: Promise<BusAnswer>,
  start: TripStart,
  walkInWeather: Promise<WalkPlan | null>,
  startsAt: ClockTime,
): HTMLElement {
  const area = el("div", "bus-estimate");
  area.append(muted("Checking bus times…"));
  Promise.all([bus, walkInWeather]).then(
    ([answer, walk]) =>
      area.replaceChildren(...renderBusAnswer(answer, start, walk, startsAt)),
    () =>
      area.replaceChildren(
        muted(
          "Couldn't load bus times. Bus ↗ still shows them in Google Maps.",
        ),
      ),
  );
  return area;
}

function renderBusAnswer(
  answer: BusAnswer,
  start: TripStart,
  walk: WalkPlan | null,
  startsAt: ClockTime,
): HTMLElement[] {
  if (answer.status === "no-schedule") {
    return [muted("MTD hasn't published bus times for this day.")];
  }
  if (answer.status === "not-covered") {
    return [muted("Bus ↗ shows bus times for this trip in Google Maps.")];
  }
  if (answer.status === "none") {
    return [muted("No bus gets you there in time.")];
  }
  const { trip } = answer;
  if (start.kind === "previous" && !busFits(trip, start)) {
    return [muted(`No bus fits between ${start.from.name} and this class.`)];
  }
  const summary = el("p", "travel-estimate");
  summary.append(
    el("strong", undefined, `Bus ${trip.doorToDoorMinutes} min`),
    ` · leave by ${formatClockTime(trip.leaveBy)}`,
  );
  if (walk && walk.minutes <= trip.doorToDoorMinutes) {
    summary.append(el("span", "estimate-note", " · walking is as fast"));
  }
  const route = el("p", "bus-route");
  const badge = el("span", "route-badge", trip.route);
  badge.style.setProperty("--route-color", `#${trip.routeColor}`);
  route.append(
    badge,
    ` from ${trip.boardStop} at ${formatClockTime(trip.boardTime)}, off at ${trip.alightStop} at ${formatClockTime(trip.alightTime)}`,
  );
  if (trip.source !== "google") {
    return trip.live
      ? [summary, route, renderLive(trip, startsAt)]
      : [summary, route];
  }
  // Google asks that its content be credited, as "Google Maps", right with it.
  const bus = el("div", "google-content");
  bus.append(summary, route, el("p", "google-maps-credit", "Google Maps"));
  return [bus];
}

/**
 * "Live from MTD: 4 min late (due 10:48), so leave-by moved later." The times
 * above it are already the live ones. When the delay means getting there
 * after the start, it says so, since the timetable's bus no longer fits.
 */
function renderLive(trip: BusTrip, startsAt: ClockTime): HTMLElement {
  const late = trip.live?.minutesLate ?? 0;
  const due = formatClockTime(trip.live?.scheduledBoardTime ?? trip.boardTime);
  let text =
    late === 0
      ? "Live from MTD: on time."
      : late > 0
        ? `Live from MTD: ${late} min late (due ${due}), so leave-by moved later.`
        : `Live from MTD: ${-late} min early (due ${due}), so leave-by moved earlier.`;
  const atDoor = toMinutes(trip.alightTime) + trip.walkFromStopMinutes;
  const afterStart = atDoor > toMinutes(startsAt);
  if (afterStart) {
    text += ` It gets you there at ${formatClockTime(fromMinutes(atDoor))}, after the start.`;
  }
  const line = el("p", "bus-live");
  line.classList.toggle("is-late", late > 0 || afterStart);
  line.append(el("span", "bus-live-dot"), text);
  return line;
}

function muted(text: string): HTMLElement {
  return el("p", "details-muted", text);
}

/**
 * "Walk 12 min · leave by 10:43" from home, or "Walk 15 min (+3 for snow) ·
 * leave by 10:40" when snow is likely; between classes, also the time between
 * them, "leave right away" when there's no time to spare, and a warning when
 * the walk takes longer than the gap.
 */
function renderWalkPlan(plan: WalkPlan): HTMLElement {
  const line = el("p", "travel-estimate");
  line.append(el("strong", undefined, `Walk ${plan.minutes} min`));
  const extra = weatherMinutesText(plan);
  if (extra) {
    line.append(el("span", "estimate-note", extra));
  }
  if (plan.kind === "from-home") {
    line.append(` · leave by ${formatClockTime(plan.leaveBy)}`);
  } else {
    const tooTight = plan.minutes >= plan.gapMinutes;
    const noTimeToSpare =
      plan.minutes + ARRIVE_EARLY_MINUTES >= plan.gapMinutes;
    line.classList.toggle("is-tight", tooTight);
    line.append(
      noTimeToSpare
        ? " · leave right away"
        : ` · leave by ${formatClockTime(plan.leaveBy)}`,
      ` · ${tooTight ? "only " : ""}${plan.gapMinutes} min between classes`,
    );
  }
  return line;
}

/** Homework or a task: whether it's done and, from Canvas, a link to it there. */
export function renderHomeworkDetails(occurrence: Occurrence): HTMLElement {
  const details = el("div", "details");
  const block = section(
    occurrence.event.source === "manual" ? "Task" : "Homework",
  );
  block.append(
    el(
      "p",
      "details-place",
      occurrence.event.done
        ? "✓ Done"
        : `Due ${formatClockTime(occurrence.endTime)}`,
    ),
  );
  if (occurrence.event.courseCode) {
    block.append(muted(occurrence.event.courseCode));
  }
  if (occurrence.event.url) {
    block.append(
      externalLink("Open in Canvas ↗", occurrence.event.url, "details-address"),
    );
  }
  details.append(block);
  return details;
}

/** "Deleted days": each day the event was deleted from, with a button to bring it back. */
export function renderDeletedDays(
  days: DateKey[],
  onBringBack: (date: DateKey) => void,
): HTMLElement {
  const block = section("Deleted days");
  const list = el("ul", "deleted-days");
  for (const date of days) {
    const item = el("li", "deleted-day");
    item.append(
      el(
        "span",
        undefined,
        `${formatWeekdayShort(date)}, ${formatMonthDay(date)}`,
      ),
      linkButton("Bring back", () => onBringBack(date)),
    );
    list.append(item);
  }
  block.append(list);
  return block;
}

function section(label: string): HTMLElement {
  const block = el("section", "details-section");
  block.append(el("h3", "details-label", label));
  return block;
}

function linkButton(text: string, onClick: () => void): HTMLButtonElement {
  const button = el("button", "link-button", text);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}
