import { describe, expect, it, vi } from "vitest";
import {
  dayWeatherText,
  fetchForecast,
  forecastArea,
  formatDegrees,
  parseForecast,
  walkWeather,
  weatherKind,
  weatherText,
  type Forecast,
} from "./weather";

const THURSDAY = "2026-11-19";

/** A made-up answer in Open-Meteo's shape, for 10:00 to 13:00 on Thursday. */
const answer = {
  hourly: {
    time: [
      `${THURSDAY}T10:00`,
      `${THURSDAY}T11:00`,
      `${THURSDAY}T12:00`,
      `${THURSDAY}T13:00`,
    ],
    precipitation_probability: [5, 80, 30, null],
    snowfall: [0, 0, 0.4, 0],
    weather_code: [3, 61, 71, 3],
  },
  daily: {
    time: ["2026-11-18", THURSDAY, "2026-11-20"],
    weather_code: [0, 61, 999],
    temperature_2m_max: [12.6, 8.4, 5],
    temperature_2m_min: [-3.6, 1.2, 0],
  },
};

const forecast = parseForecast(answer)!;

/** A made-up apartment on Green Street in Champaign. */
const APARTMENT = { latitude: 40.1105641, longitude: -88.2314575 };

describe("reading the forecast", () => {
  it("keeps each hour's chance of rain or snow, and whether it's snow", () => {
    expect(forecast.hours.get(`${THURSDAY}T11:00`)).toEqual({
      chance: 80,
      snow: false,
    });
    expect(forecast.hours.get(`${THURSDAY}T12:00`)).toEqual({
      chance: 30,
      snow: true,
    });
  });

  it("leaves out hours with no chance given", () => {
    expect(forecast.hours.has(`${THURSDAY}T13:00`)).toBe(false);
  });

  it("turns down anything that isn't a forecast", () => {
    expect(parseForecast(null)).toBeNull();
    expect(parseForecast({ hourly: { time: [] } })).toBeNull();
    expect(parseForecast({ error: true, reason: "Bad request" })).toBeNull();
  });

  it("gives null when Open-Meteo can't be reached or answers with an error", async () => {
    const offline = vi.fn<typeof fetch>(async () => {
      throw new Error("offline");
    });
    expect(await fetchForecast(APARTMENT, offline)).toBeNull();
    const failing = vi.fn<typeof fetch>(
      async () => new Response("{}", { status: 500 }),
    );
    expect(await fetchForecast(APARTMENT, failing)).toBeNull();
  });

  it("asks about the apartment's area, rounded to about 10 km, in that place's own time", async () => {
    const fake = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify(answer)),
    );
    expect((await fetchForecast(APARTMENT, fake))?.hours.size).toBe(3);
    const url = new URL(String(fake.mock.calls[0][0]));
    expect(url.origin).toBe("https://api.open-meteo.com");
    expect(url.searchParams.get("latitude")).toBe("40.1");
    expect(url.searchParams.get("longitude")).toBe("-88.2");
    expect(url.searchParams.get("timezone")).toBe("auto");
    // Six days back, so a whole Monday-to-Sunday week has its weather.
    expect(url.searchParams.get("past_days")).toBe("6");
    // Celsius is Open-Meteo's own unit, so none is asked for.
    expect(url.searchParams.has("temperature_unit")).toBe(false);
  });
});

describe("the area a forecast is for", () => {
  it("is the place rounded to a tenth of a degree", () => {
    expect(forecastArea(APARTMENT)).toBe("40.1,-88.2");
  });

  it("is the same for places a few blocks apart, and different in another town", () => {
    const quad = { latitude: 40.1075, longitude: -88.2272 };
    const purdue = { latitude: 40.4237, longitude: -86.9212 };
    expect(forecastArea(quad)).toBe(forecastArea(APARTMENT));
    expect(forecastArea(purdue)).toBe("40.4,-86.9");
  });
});

describe("the weather for a walk", () => {
  it("reads the hour after the walk, since each hour tells about the one before", () => {
    // 10:43 to 11:00 falls in the hour that ends at 11:00.
    expect(walkWeather(forecast, THURSDAY, "10:43", "11:00")).toEqual({
      wet: true,
      kind: "rain",
      chance: 80,
    });
    // 10:00 to 10:20 is in that hour too, not the one ending at 10:00.
    expect(walkWeather(forecast, THURSDAY, "10:00", "10:20")?.chance).toBe(80);
  });

  it("goes by the wettest hour when a walk crosses the hour", () => {
    // 10:50 to 11:10 is in the hours ending at 11:00 (rain, 80%) and 12:00 (snow, 30%).
    expect(walkWeather(forecast, THURSDAY, "10:50", "11:10")).toEqual({
      wet: true,
      kind: "rain",
      chance: 80,
    });
    expect(walkWeather(forecast, THURSDAY, "11:10", "11:30")).toEqual({
      wet: false,
      kind: "snow",
      chance: 30,
    });
  });

  it("counts 50% or more as wet", () => {
    const at = (chance: number): Forecast => ({
      hours: new Map([[`${THURSDAY}T11:00`, { chance, snow: false }]]),
      days: new Map(),
    });
    expect(walkWeather(at(49), THURSDAY, "10:40", "11:00")?.wet).toBe(false);
    expect(walkWeather(at(50), THURSDAY, "10:40", "11:00")?.wet).toBe(true);
  });

  it("is unknown outside the forecast", () => {
    expect(walkWeather(forecast, THURSDAY, "12:40", "13:00")).toBeNull();
    expect(walkWeather(forecast, "2026-12-25", "10:40", "11:00")).toBeNull();
  });

  it("reads the next day's 00:00 for a walk just before midnight", () => {
    const lateNight: Forecast = {
      hours: new Map([["2026-11-20T00:00", { chance: 70, snow: false }]]),
      days: new Map(),
    };
    expect(walkWeather(lateNight, THURSDAY, "23:40", "23:59")?.wet).toBe(true);
  });

  it("says it in a few words", () => {
    expect(weatherText({ wet: true, kind: "rain", chance: 80 })).toBe(
      "Rain likely (80%)",
    );
    expect(weatherText({ wet: false, kind: "snow", chance: 20 })).toBe(
      "Snow unlikely (20%)",
    );
  });
});

describe("each day's weather", () => {
  it("reads the day's kind of weather and its high and low, rounded", () => {
    expect(forecast.days.get("2026-11-18")).toEqual({
      kind: "clear",
      high: 13,
      low: -4,
    });
    expect(forecast.days.get(THURSDAY)).toEqual({
      kind: "rain",
      high: 8,
      low: 1,
    });
  });

  it("leaves out a day with a weather code it doesn't know", () => {
    expect(forecast.days.has("2026-11-20")).toBe(false);
  });

  it("still reads the hours when the days are missing", () => {
    expect(parseForecast({ hourly: answer.hourly })?.days.size).toBe(0);
  });

  it("knows each kind of weather from its code", () => {
    const kinds = [0, 2, 3, 45, 53, 66, 81, 73, 86, 95, 42].map(weatherKind);
    expect(kinds).toEqual([
      "clear",
      "partly-cloudy",
      "cloudy",
      "fog",
      "rain",
      "rain",
      "rain",
      "snow",
      "snow",
      "storm",
      null,
    ]);
  });

  it("writes degrees with a true minus sign, and no minus for zero", () => {
    expect(formatDegrees(13)).toBe("13°");
    expect(formatDegrees(-4)).toBe("\u22124°");
    expect(formatDegrees(-0.4)).toBe("0°");
  });

  it("says the day's weather in words", () => {
    expect(dayWeatherText({ kind: "cloudy", high: 13, low: -4 })).toBe(
      "Cloudy, high 13°C, low \u22124°C",
    );
  });
});
