import { DIALOG_HEADER_MARKUP, el } from "./dom";

export interface Drawer {
  /** Where the content goes, under the title and close button. */
  body: HTMLElement;
  open: () => void;
  close: () => void;
}

/**
 * A panel that slides in from one side, for screens too narrow to keep it
 * beside the week. A tap on the dimmed page next to it closes it.
 */
export function createDrawer(
  side: "left" | "right",
  title: string,
  label: string,
): Drawer {
  const dialog = el("dialog", `drawer drawer-${side}`);
  dialog.setAttribute("aria-label", label);
  const body = el("div", "drawer-body");
  body.innerHTML = DIALOG_HEADER_MARKUP;
  body.querySelector(".dialog-title")!.textContent = title;
  body
    .querySelector(".dialog-close")!
    .addEventListener("click", () => dialog.close());
  dialog.append(body);
  dialog.addEventListener("click", (click) => {
    if (click.target === dialog) {
      dialog.close();
    }
  });
  document.body.append(dialog);
  return {
    body,
    // A tapped reminder can ask for a drawer that's already open.
    open: () => {
      if (!dialog.open) {
        dialog.showModal();
      }
    },
    close: () => dialog.close(),
  };
}
