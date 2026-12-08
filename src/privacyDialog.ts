import { DIALOG_HEADER_MARKUP, el } from "./dom";

export interface PrivacyDialog {
  open: () => void;
}

/**
 * What On Time saves, where, and who can see it. Keep it in step with the
 * code, and with "Your data" in HOW_TO_USE.md and the list in README.md.
 */
const PRIVACY_MARKUP = `
  <p>On Time keeps only what it needs to get you to class. It has no ads and doesn't track you.</p>
  <h3>Without an account</h3>
  <p>Your calendar, apartment, and Canvas link are saved only in this browser.</p>
  <h3>With an account</h3>
  <p>They're also saved in your account, with your email and name, at Supabase, the database On Time uses, so every device you sign in on shows the same calendar. Only you can open them. Mark, who made On Time, runs the database, doesn't look at anyone's calendar, and never sells or shares it.</p>
  <h3>What other services get</h3>
  <ul>
    <li><strong>Ask AI:</strong> what you type and your events' names and times go to Google's Gemini AI, which may use them to improve it. Homework and your address are never sent.</li>
    <li><strong>Maps:</strong> your apartment and class buildings are looked up on OpenStreetMap. Walk and Bus open Google Maps with your address.</li>
    <li><strong>Weather:</strong> from Open-Meteo, for your area rounded to about 10 km, never your address.</li>
    <li><strong>Bus times:</strong> On Time's server gets the two ends of a trip, and asks Google outside Champaign-Urbana.</li>
    <li><strong>Canvas and reminders:</strong> On Time's server reads your Canvas link for due dates. With reminders on, it keeps this browser's notification address and reads your calendar to send them.</li>
  </ul>
  <h3>Deleting it</h3>
  <p>In Account and settings, <strong>Delete account</strong> deletes your account and everything saved in it, on every device. Signing out removes your calendar from that device.</p>
`;

export function createPrivacyDialog(): PrivacyDialog {
  const dialog = el("dialog", "event-dialog");
  const panel = el("div", "event-form");
  panel.innerHTML = `${DIALOG_HEADER_MARKUP}<div class="dialog-note privacy-note">${PRIVACY_MARKUP}</div>`;
  panel.querySelector(".dialog-title")!.textContent = "Privacy";
  dialog.append(panel);
  document.body.append(dialog);
  panel
    .querySelector(".dialog-close")!
    .addEventListener("click", () => dialog.close());
  return {
    open() {
      dialog.showModal();
      // The note is long on a phone, so it starts at the top with the title.
      panel.querySelector<HTMLElement>(".dialog-title")!.focus();
    },
  };
}
