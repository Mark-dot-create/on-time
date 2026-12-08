/**
 * The color themes in Account and settings. Original is the look On Time has
 * always had, light or dark with the device; the others are fixed palettes in
 * src/style.css, under `:root[data-theme="…"]`.
 */
export const THEMES = [
  { id: "original", label: "Original", statusBarColor: null },
  { id: "sage", label: "Sage", statusBarColor: "#eef1ea" },
  { id: "mist", label: "Mist", statusBarColor: "#edf1f5" },
  { id: "clay", label: "Clay", statusBarColor: "#f4eee9" },
  { id: "dusk", label: "Dusk (dark)", statusBarColor: "#23272f" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "original";

export function isThemeId(value: unknown): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

/**
 * Colors the page with the theme, and the phone's status bar to match its
 * background. index.html does the first part before the page draws.
 */
export function applyTheme(id: ThemeId, page: Document = document) {
  const root = page.documentElement;
  if (id === DEFAULT_THEME) {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = id;
  }
  const statusBarColor = THEMES.find(
    (theme) => theme.id === id,
  )?.statusBarColor;
  const metas = page.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  for (const meta of metas) {
    // Original has a light and a dark color; remember them to go back to.
    meta.dataset.original ??= meta.content;
    meta.content = statusBarColor ?? meta.dataset.original;
  }
}
