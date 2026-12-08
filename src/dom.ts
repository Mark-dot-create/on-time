/**
 * Creates an element with a class and optional text. Text always goes in
 * through textContent, so an event named "<b>hi</b>" shows up as typed instead
 * of being run as HTML.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

/** The title row every dialog starts with: a heading and a close (×) button. */
export const DIALOG_HEADER_MARKUP = `
  <div class="dialog-header">
    <h2 class="dialog-title" tabindex="-1"></h2>
    <button type="button" class="icon-button dialog-close" aria-label="Close">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
    </button>
  </div>
`;

/** A link that opens in a new tab (or the Google Maps app on a phone). */
export function externalLink(
  text: string,
  href: string,
  className: string,
): HTMLAnchorElement {
  const link = el("a", className, text);
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}
