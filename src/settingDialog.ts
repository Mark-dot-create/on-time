import { DIALOG_HEADER_MARKUP, el } from "./dom";

export interface SettingDialog {
  /** Opens the form; `afterSave` runs once the setting is saved or removed. */
  open: (afterSave?: () => void) => void;
}

export interface SettingDialogOptions {
  title: string;
  /** Fixed markup written in this app (never user text) explaining the setting. */
  noteMarkup: string;
  label: string;
  placeholder: string;
  inputType: "text" | "url" | "password" | "time";
  autocomplete: string;
  maxLength: number;
  /** What the Save button says while saving, e.g. "Finding on map…". */
  busyLabel: string;
  /** What the Save button says otherwise; "Save" unless given. */
  saveLabel?: () => string;
  /** "destructive" makes the Save button red, for something that can't be undone. */
  saveStyle?: "primary" | "destructive";
  /** What the Remove button says; "Remove" unless given. */
  removeLabel?: string;
  getValue: () => string;
  /** Filled in while the setting isn't set; Remove stays hidden until it is. */
  defaultValue?: string;
  /** A message saying what to fix, or null when the value can be saved. */
  validate: (value: string) => string | null;
  /**
   * Saves the value (an empty one removes the setting). Resolves to a message
   * to show in the form, keeping it open, or null when done.
   */
  onSave: (value: string) => Promise<string | null>;
  /** Asked before removing, when removing loses something. */
  removeQuestion?: string;
}

/** A small form for one setting: a note, one text box, Remove and Save. */
export function createSettingDialog(
  options: SettingDialogOptions,
): SettingDialog {
  const dialog = el("dialog", "event-dialog");
  const form = el("form", "event-form");
  form.noValidate = true;
  form.innerHTML = `${DIALOG_HEADER_MARKUP}<div class="dialog-note">${options.noteMarkup}</div>`;
  form.querySelector(".dialog-title")!.textContent = options.title;

  const field = el("label", "field");
  const input = el("input");
  input.type = options.inputType;
  input.placeholder = options.placeholder;
  input.maxLength = options.maxLength;
  input.autocomplete = options.autocomplete as AutoFill;
  field.append(el("span", "field-label", options.label), input);

  const errorMessage = el("p", "form-error");
  errorMessage.setAttribute("role", "alert");
  errorMessage.hidden = true;

  const removeButton = el(
    "button",
    "button danger",
    options.removeLabel ?? "Remove",
  );
  removeButton.type = "button";
  const saveButton = el(
    "button",
    `button ${options.saveStyle ?? "primary"}`,
    "Save",
  );
  saveButton.type = "submit";
  const actions = el("div", "dialog-actions");
  const start = el("div", "actions-start");
  const end = el("div", "actions-end");
  start.append(removeButton);
  end.append(saveButton);
  actions.append(start, end);

  form.append(field, errorMessage, actions);
  dialog.append(form);
  document.body.append(dialog);

  let afterSave: (() => void) | undefined;

  const showError = (message: string | null) => {
    errorMessage.textContent = message ?? "";
    errorMessage.hidden = !message;
  };

  const showSaveLabel = () => {
    saveButton.textContent = options.saveLabel?.() ?? "Save";
  };

  const save = async (value: string) => {
    showError(null);
    saveButton.disabled = true;
    saveButton.textContent = options.busyLabel;
    const problem = await options.onSave(value);
    saveButton.disabled = false;
    showSaveLabel();
    if (problem) {
      showError(problem);
      return;
    }
    dialog.close();
    afterSave?.();
  };

  form.addEventListener("submit", (submitEvent) => {
    submitEvent.preventDefault();
    // A password's spaces are part of it, as on the sign-in form.
    const value =
      options.inputType === "password" ? input.value : input.value.trim();
    const problem = options.validate(value);
    if (problem) {
      showError(problem);
      return;
    }
    void save(value);
  });
  removeButton.addEventListener("click", () => {
    if (!options.removeQuestion || window.confirm(options.removeQuestion)) {
      void save("");
    }
  });
  form
    .querySelector(".dialog-close")!
    .addEventListener("click", () => dialog.close());

  return {
    open(callback) {
      afterSave = callback;
      const value = options.getValue();
      input.value = value || (options.defaultValue ?? "");
      removeButton.hidden = !value;
      showSaveLabel();
      showError(null);
      dialog.showModal();
      input.focus();
    },
  };
}
