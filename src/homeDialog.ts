import { createSettingDialog, type SettingDialog } from "./settingDialog";

/** The form for Mark's apartment address, where directions start from. */
export function createHomeDialog(options: {
  getAddress: () => string;
  /** Saves the address (an empty one removes it); may take a moment to look it up. */
  onSave: (address: string) => Promise<void>;
}): SettingDialog {
  return createSettingDialog({
    title: "Your apartment",
    noteMarkup: `Directions start here unless you're coming from a class that just ended.
      It's saved on this device, and in your account when you're signed in.
      OpenStreetMap looks it up to find it on the map, and Google Maps sees it only when you tap Walk or Bus.`,
    label: "Address",
    placeholder: "e.g. 512 E Green St, Champaign",
    inputType: "text",
    autocomplete: "street-address",
    maxLength: 120,
    busyLabel: "Finding on map…",
    getValue: options.getAddress,
    validate: (address) =>
      address.length < 5
        ? "Enter your street address, like 512 E Green St, Champaign."
        : null,
    onSave: async (address) => {
      await options.onSave(address);
      return null;
    },
  });
}
