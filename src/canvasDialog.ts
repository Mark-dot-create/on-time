import { normalizeCanvasFeedUrl } from "./canvas";
import { createSettingDialog, type SettingDialog } from "./settingDialog";

/** The form for connecting Mark's Canvas calendar, where homework comes from. */
export function createCanvasDialog(options: {
  getFeedUrl: () => string;
  /** Connects (or, with "", disconnects); resolves to a message if it didn't work. */
  onSave: (feedUrl: string) => Promise<string | null>;
}): SettingDialog {
  return createSettingDialog({
    title: "Homework from Canvas",
    noteMarkup: `
      <p>Due dates come from your Canvas calendar and update on their own.</p>
      <ol class="steps">
        <li>In Canvas, open <strong>Calendar</strong>.</li>
        <li>At the bottom right, click <strong>Calendar Feed</strong> and copy the link.</li>
        <li>Paste it here.</li>
      </ol>
      <p>Anyone with this link can see your Canvas calendar, so it is saved only on this device and in your On Time account.</p>`,
    label: "Canvas calendar link",
    placeholder: "https://canvas.illinois.edu/feeds/calendars/…",
    inputType: "url",
    autocomplete: "off",
    maxLength: 300,
    busyLabel: "Importing…",
    getValue: options.getFeedUrl,
    validate: (link) =>
      normalizeCanvasFeedUrl(link)
        ? null
        : "That isn't a Canvas calendar link. It starts with https://canvas.illinois.edu/feeds/calendars/.",
    onSave: options.onSave,
    removeQuestion:
      "Disconnect Canvas and remove its homework from your calendar?",
  });
}
