import type { WeatherKind } from "./weather";

/**
 * Weather icons drawn in On Time's line style (Mark's choice over emoji), on a
 * 24-pixel grid. style.css colors the parts by class: wx-sun and wx-bolt
 * amber, wx-cloud gray (filled, so it covers the sun behind it), wx-rain
 * blue, wx-snow pale blue, wx-fog gray.
 */
const CLOUD = "M7 19h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.2 11.1A4 4 0 0 0 7 19z";

/** The cloud raised to make room for rain, snow, or lightning under it. */
const HIGH_CLOUD = `<path class="wx-cloud" transform="translate(0 -4)" d="${CLOUD}"/>`;

const SUN_RAYS =
  "M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2" +
  "M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6";

const DRAWINGS: Record<WeatherKind, string> = {
  clear: `<circle class="wx-sun" cx="12" cy="12" r="4.2"/><path class="wx-sun" d="${SUN_RAYS}"/>`,
  // A small sun peeking out from behind the top left of a cloud.
  "partly-cloudy":
    `<circle class="wx-sun" cx="8.5" cy="8.5" r="3.2"/>` +
    `<path class="wx-sun" d="M8.5 2.3v1.4M2.3 8.5h1.4M4.1 4.1l1 1M12.9 4.1l-1 1M4.1 12.9l1-1"/>` +
    `<path class="wx-cloud" transform="translate(4.6 4.4) scale(.8)" d="${CLOUD}"/>`,
  cloudy: `<path class="wx-cloud" transform="translate(0 -1)" d="${CLOUD}"/>`,
  fog: `<path class="wx-fog" d="M3 8h18M5 12h14M3 16h18M7 20h10"/>`,
  rain: `${HIGH_CLOUD}<path class="wx-rain" d="M8.6 17.5l-1.3 3.6M12.6 17.5l-1.3 3.6M16.6 17.5l-1.3 3.6"/>`,
  snow:
    HIGH_CLOUD +
    `<circle class="wx-snow" cx="8" cy="19" r="1.2"/>` +
    `<circle class="wx-snow" cx="12" cy="21.2" r="1.2"/>` +
    `<circle class="wx-snow" cx="16" cy="19" r="1.2"/>`,
  storm: `${HIGH_CLOUD}<path class="wx-bolt" d="M13 15.6l-2.7 3.9h3.6l-2.6 3.9"/>`,
};

/**
 * The icon for a kind of weather, as SVG markup. Screen readers skip it; the
 * label around it says the weather in words.
 */
export function weatherIcon(kind: WeatherKind): string {
  return `<svg class="weather-icon" viewBox="0 0 24 24" aria-hidden="true">${DRAWINGS[kind]}</svg>`;
}
