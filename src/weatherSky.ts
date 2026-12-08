import { el } from "./dom";
import type { WeatherKind } from "./weather";

/**
 * A faint animated sky behind each day in the week grid and the phone's day
 * list, showing that day's weather (Mark's idea): the sun glowing, clouds
 * drifting, fog sliding, rain falling, snow drifting down, and lightning.
 * style.css draws and moves the parts; this file says which parts a day gets.
 */
export type SkyPart = "sun" | "cloud" | "fog" | "drop" | "flake" | "flash";

/** One moving part of a day's sky. */
export interface SkyParticle {
  part: SkyPart;
  /** Across the day, in percent; drops and flakes use it. */
  left: number;
  /** Down the day, in percent; clouds and fog use it. */
  top: number;
  /** One trip, in seconds. */
  duration: number;
  /** How far into its trip it is at time zero, from 0 to 1, so the parts don't move in step. */
  offset: number;
}

/** How many of each part a kind of weather gets. */
const PARTS: Record<WeatherKind, [SkyPart, number][]> = {
  clear: [["sun", 1]],
  "partly-cloudy": [
    ["sun", 1],
    ["cloud", 2],
  ],
  cloudy: [["cloud", 5]],
  fog: [["fog", 5]],
  rain: [
    ["cloud", 2],
    ["drop", 18],
  ],
  snow: [["flake", 16]],
  storm: [
    ["cloud", 3],
    ["drop", 24],
    ["flash", 1],
  ],
};

/** The shortest and longest trip for each part, in seconds. */
const DURATIONS: Record<SkyPart, [number, number]> = {
  sun: [5, 5],
  cloud: [28, 44],
  fog: [9, 15],
  drop: [1.3, 2.1],
  flake: [9, 14],
  flash: [7, 9],
};

/** Clouds and fog stay out of the very bottom, where they'd be cut off. */
const HIGHEST_TOP = 90;

/**
 * The same numbers every time for the same day, so a day keeps its sky when
 * the week redraws (mulberry32, seeded from the text).
 */
function seededRandom(seed: string): () => number {
  let state = 0;
  for (const char of seed) {
    state = (Math.imul(state, 31) + char.charCodeAt(0)) | 0;
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The parts of one day's sky; the same `seed` (the day) always gives the same sky. */
export function skyParticles(kind: WeatherKind, seed: string): SkyParticle[] {
  const random = seededRandom(`${seed} ${kind}`);
  const between = (low: number, high: number) =>
    round(low + random() * (high - low));
  return PARTS[kind].flatMap(([part, count]) =>
    Array.from({ length: count }, (_, index) => ({
      part,
      left: between(2, 96),
      // Spread evenly down the day, with a little wobble.
      top: round(
        Math.min(((index + random() * 0.6) / count) * 100, HIGHEST_TOP),
      ),
      duration: between(...DURATIONS[part]),
      offset: between(0, 1),
    })),
  );
}

/**
 * The CSS delay that puts a part where the clock says it should be. The week
 * redraws every minute, and a part drawn anew picks up exactly where the old
 * one was instead of starting its trip over.
 */
export function animationDelay(particle: SkyParticle, nowMs: number): number {
  const trips = nowMs / 1000 / particle.duration + particle.offset;
  return -round((trips % 1) * particle.duration);
}

/** The sky to put behind a day, as the first thing in its column or section. */
export function renderWeatherSky(
  kind: WeatherKind,
  date: string,
  nowMs = Date.now(),
): HTMLElement {
  const sky = el("div", `weather-sky sky-${kind}`);
  sky.setAttribute("aria-hidden", "true");
  for (const particle of skyParticles(kind, date)) {
    const part = el("i", `sky-${particle.part}`);
    if (particle.part === "drop" || particle.part === "flake") {
      part.style.left = `${particle.left}%`;
    } else if (particle.part === "cloud" || particle.part === "fog") {
      part.style.top = `${particle.top}%`;
    }
    part.style.animationDuration = `${particle.duration}s`;
    part.style.animationDelay = `${animationDelay(particle, nowMs)}s`;
    sky.append(part);
  }
  return sky;
}
