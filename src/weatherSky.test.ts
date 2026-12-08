import { describe, expect, it } from "vitest";
import type { WeatherKind } from "./weather";
import { animationDelay, skyParticles, type SkyPart } from "./weatherSky";

const partsOf = (kind: WeatherKind): Set<SkyPart> =>
  new Set(skyParticles(kind, "2026-11-20").map((particle) => particle.part));

describe("a day's sky", () => {
  it("matches the day's weather", () => {
    expect(partsOf("clear")).toEqual(new Set(["sun"]));
    expect(partsOf("partly-cloudy")).toEqual(new Set(["sun", "cloud"]));
    expect(partsOf("cloudy")).toEqual(new Set(["cloud"]));
    expect(partsOf("fog")).toEqual(new Set(["fog"]));
    expect(partsOf("rain")).toEqual(new Set(["cloud", "drop"]));
    expect(partsOf("snow")).toEqual(new Set(["flake"]));
    expect(partsOf("storm")).toEqual(new Set(["cloud", "drop", "flash"]));
  });

  it("is the same every time it's drawn for the same day, and differs between days", () => {
    expect(skyParticles("rain", "2026-11-20")).toEqual(
      skyParticles("rain", "2026-11-20"),
    );
    expect(skyParticles("rain", "2026-11-20")).not.toEqual(
      skyParticles("rain", "2026-11-21"),
    );
  });

  it("keeps its parts inside the day", () => {
    for (const particle of skyParticles("storm", "2026-11-22")) {
      expect(particle.left).toBeGreaterThanOrEqual(0);
      expect(particle.left).toBeLessThanOrEqual(100);
      expect(particle.top).toBeGreaterThanOrEqual(0);
      expect(particle.top).toBeLessThanOrEqual(90);
      expect(particle.duration).toBeGreaterThan(0);
    }
  });
});

describe("when the week redraws", () => {
  /** How far into its trip a part is, `elapsedMs` after being drawn with `delay`. */
  const progress = (delay: number, elapsedMs: number, duration: number) =>
    ((((elapsedMs / 1000 - delay) / duration) % 1) + 1) % 1;

  it("each part carries on where it was instead of starting over", () => {
    const start = Date.UTC(2026, 10, 20, 15, 0, 0);
    for (const particle of skyParticles("rain", "2026-11-20")) {
      const first = animationDelay(particle, start);
      const redrawn = animationDelay(particle, start + 60_000);
      const before = progress(first, 60_000, particle.duration);
      const after = progress(redrawn, 0, particle.duration);
      // Equal up to rounding to hundredths of a second, allowing for wrap-around.
      const gap = Math.abs(before - after);
      expect(Math.min(gap, 1 - gap) * particle.duration).toBeLessThan(0.02);
    }
  });

  it("starts each part partway through its trip, so the rain is already falling", () => {
    const [drop] = skyParticles("rain", "2026-11-20").filter(
      (particle) => particle.part === "drop",
    );
    const delay = animationDelay(drop, Date.UTC(2026, 10, 20, 15, 0, 0));
    expect(delay).toBeLessThanOrEqual(0);
    expect(delay).toBeGreaterThan(-drop.duration);
  });
});
