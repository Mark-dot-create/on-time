import { addDays, pad2, toMinutes } from "./dates";
import type { ClockTime, DateKey, LatLng } from "./types";

/**
 * Open-Meteo's free forecast (no key needed; its terms ask for credit,
 * "Weather by Open-Meteo.com", wherever its data shows): hourly for walks,
 * daily for the day headings, from six days back so the whole week on screen
 * is covered, to 15 days ahead. It's asked about the apartment's area (Mark's
 * choice, so it works at any school), rounded to about 10 km so the address
 * itself never leaves the device. Times come back in that place's own time
 * zone, temperatures in °C (Mark's choice).
 */
function forecastUrl(area: string): string {
  const [latitude, longitude] = area.split(",");
  return (
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
    "&hourly=precipitation_probability,snowfall,weather_code" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min" +
    "&timezone=auto&past_days=6&forecast_days=16"
  );
}

/**
 * "40.1,-88.2": the place rounded to a tenth of a degree, about 10 km. The
 * weather is the same across that, and forecasts are kept per area.
 */
export function forecastArea(place: LatLng): string {
  return `${place.latitude.toFixed(1)},${place.longitude.toFixed(1)}`;
}

/** Where the credit for the forecast links to. */
export const WEATHER_CREDIT_URL = "https://open-meteo.com/";

/** At this chance of rain or snow (percent) or more, a walk counts as wet. */
export const WET_CHANCE_PERCENT = 50;

/** WMO weather codes for snow, snow grains, and snow showers. */
const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);

/** A forecast is reused this long before it's fetched again. */
const FRESH_FOR_MS = 30 * 60_000;
/** When a new forecast can't be had, an older one is still used up to this age. */
const USABLE_FOR_MS = 3 * 60 * 60_000;

interface ForecastHour {
  /** Chance (percent) of more than 0.1 mm of rain or snow in the hour before. */
  chance: number;
  /** Whether it would fall as snow. */
  snow: boolean;
}

/** What a day's weather looks like, for its icon. */
export type WeatherKind =
  "clear" | "partly-cloudy" | "cloudy" | "fog" | "rain" | "snow" | "storm";

/** What each kind is called, for the icon's label. */
export const WEATHER_NAMES: Record<WeatherKind, string> = {
  clear: "Sunny",
  "partly-cloudy": "Partly cloudy",
  cloudy: "Cloudy",
  fog: "Foggy",
  rain: "Rain",
  snow: "Snow",
  storm: "Thunderstorms",
};

/** One day's weather, for the day headings. */
export interface DayWeather {
  kind: WeatherKind;
  /** The day's high and low, in °C. */
  high: number;
  low: number;
}

export interface Forecast {
  /** Keyed by the local time each hour ends: "2026-11-19T11:00". */
  hours: Map<string, ForecastHour>;
  /** Keyed by the day: "2026-11-19". */
  days: Map<DateKey, DayWeather>;
}

/**
 * The kind of weather a WMO weather code stands for, or null for a code that
 * isn't one. Freezing drizzle and freezing rain count as rain.
 */
export function weatherKind(code: number): WeatherKind | null {
  if (code === 0) {
    return "clear";
  }
  if (code === 1 || code === 2) {
    return "partly-cloudy";
  }
  if (code === 3) {
    return "cloudy";
  }
  if (code === 45 || code === 48) {
    return "fog";
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return "rain";
  }
  if (SNOW_CODES.has(code)) {
    return "snow";
  }
  if (code >= 95 && code <= 99) {
    return "storm";
  }
  return null;
}

/** The weather for one walk. */
export interface WalkWeather {
  /** A chance of WET_CHANCE_PERCENT or more in some hour of the walk. */
  wet: boolean;
  /** Whether the wettest hour of the walk brings rain or snow. */
  kind: "rain" | "snow";
  /** The chance (percent) of rain or snow in the wettest hour of the walk. */
  chance: number;
}

/**
 * Reads Open-Meteo's answer, or null when it has no hourly forecast. Hours and
 * days with missing values are left out.
 */
export function parseForecast(raw: unknown): Forecast | null {
  const answer = raw as {
    hourly?: Record<string, unknown>;
    daily?: Record<string, unknown>;
  } | null;
  const hours = parseHours(answer?.hourly ?? {});
  return hours.size > 0
    ? { hours, days: parseDays(answer?.daily ?? {}) }
    : null;
}

function parseHours(hourly: Record<string, unknown>): Forecast["hours"] {
  const hours: Forecast["hours"] = new Map();
  const times = hourly.time;
  const chances = hourly.precipitation_probability;
  const snowfall = hourly.snowfall;
  const codes = hourly.weather_code;
  if (
    !Array.isArray(times) ||
    !Array.isArray(chances) ||
    !Array.isArray(snowfall) ||
    !Array.isArray(codes)
  ) {
    return hours;
  }
  times.forEach((time: unknown, index) => {
    const chance: unknown = chances[index];
    const snowCm: unknown = snowfall[index];
    if (typeof time === "string" && typeof chance === "number") {
      hours.set(time, {
        chance,
        snow:
          (typeof snowCm === "number" && snowCm > 0) ||
          SNOW_CODES.has(codes[index]),
      });
    }
  });
  return hours;
}

function parseDays(daily: Record<string, unknown>): Forecast["days"] {
  const days: Forecast["days"] = new Map();
  const dates = daily.time;
  const codes = daily.weather_code;
  const highs = daily.temperature_2m_max;
  const lows = daily.temperature_2m_min;
  if (
    !Array.isArray(dates) ||
    !Array.isArray(codes) ||
    !Array.isArray(highs) ||
    !Array.isArray(lows)
  ) {
    return days;
  }
  dates.forEach((date: unknown, index) => {
    const code: unknown = codes[index];
    const high: unknown = highs[index];
    const low: unknown = lows[index];
    const kind = typeof code === "number" ? weatherKind(code) : null;
    if (
      typeof date === "string" &&
      kind &&
      typeof high === "number" &&
      typeof low === "number"
    ) {
      days.set(date, { kind, high: Math.round(high), low: Math.round(low) });
    }
  });
  return days;
}

/** "13°" or "−4°", with a true minus sign. */
export function formatDegrees(celsius: number): string {
  const rounded = Math.round(celsius);
  return `${rounded < 0 ? "\u2212" : ""}${Math.abs(rounded)}°`;
}

/** "Cloudy, high 13°C, low −4°C", for screen readers and the tooltip. */
export function dayWeatherText(weather: DayWeather): string {
  return `${WEATHER_NAMES[weather.kind]}, high ${formatDegrees(weather.high)}C, low ${formatDegrees(weather.low)}C`;
}

/** Asks Open-Meteo for the forecast near a place; null when it can't be had right now. */
export async function fetchForecast(
  place: LatLng,
  fetchFn: typeof fetch = fetch,
): Promise<Forecast | null> {
  try {
    const response = await fetchFn(forecastUrl(forecastArea(place)), {
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok ? parseForecast(await response.json()) : null;
  } catch {
    return null;
  }
}

/** The last forecast fetched for each area, and the ones on their way. */
const latest = new Map<string, { at: number; forecast: Forecast }>();
const pending = new Map<string, Promise<Forecast | null>>();

/**
 * The forecast near a place, fetched at most every half hour per area and
 * shared by everything that asks. If Open-Meteo can't be reached, a forecast
 * from the last few hours is used instead.
 */
export async function currentForecast(place: LatLng): Promise<Forecast | null> {
  const area = forecastArea(place);
  const last = latest.get(area);
  if (last && Date.now() - last.at < FRESH_FOR_MS) {
    return last.forecast;
  }
  let request = pending.get(area);
  if (!request) {
    request = fetchForecast(place).finally(() => pending.delete(area));
    pending.set(area, request);
  }
  const forecast = await request;
  if (forecast) {
    latest.set(area, { at: Date.now(), forecast });
    return forecast;
  }
  return last && Date.now() - last.at < USABLE_FOR_MS ? last.forecast : null;
}

/**
 * The weather for a walk from `from` until `to` on `date`, or null when the
 * forecast doesn't cover it. Each forecast hour tells about the hour before
 * it, so a walk from 10:43 to 11:00 is the 11:00 hour, and one from 10:50 to
 * 11:10 is the 11:00 and 12:00 hours.
 */
export function walkWeather(
  forecast: Forecast,
  date: DateKey,
  from: ClockTime,
  to: ClockTime,
): WalkWeather | null {
  const firstHour = Math.floor(toMinutes(from) / 60) + 1;
  const lastHour = Math.max(
    firstHour,
    Math.floor((toMinutes(to) - 1) / 60) + 1,
  );
  let wettest: ForecastHour | undefined;
  for (let hour = firstHour; hour <= lastHour; hour++) {
    const forecastHour = forecast.hours.get(hourKey(date, hour));
    if (!forecastHour) {
      return null;
    }
    if (!wettest || forecastHour.chance > wettest.chance) {
      wettest = forecastHour;
    }
  }
  // There's always at least one hour, so the loop has found the wettest.
  const { chance, snow } = wettest!;
  return {
    wet: chance >= WET_CHANCE_PERCENT,
    kind: snow ? "snow" : "rain",
    chance,
  };
}

/** "2026-11-19T11:00"; the hour that ends at midnight is the next day's 00:00. */
function hourKey(date: DateKey, hour: number): string {
  return hour < 24 ? `${date}T${pad2(hour)}:00` : `${addDays(date, 1)}T00:00`;
}

/** "Rain likely (60%)" or "Snow unlikely (20%)". */
export function weatherText(weather: WalkWeather): string {
  const kind = weather.kind === "snow" ? "Snow" : "Rain";
  return `${kind} ${weather.wet ? "likely" : "unlikely"} (${weather.chance}%)`;
}
