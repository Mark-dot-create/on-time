import { validateCredentials } from "./accountErrors";
import { MAX_NAME_LENGTH } from "./calendarTitle";
import { DIALOG_HEADER_MARKUP, el } from "./dom";

export interface AccountActions {
  /** Each resolves to a message to show, or null when it worked. */
  signIn: (email: string, password: string) => Promise<string | null>;
  createAccount: (
    email: string,
    password: string,
    name: string,
  ) => Promise<string | null>;
  sendPasswordReset: (email: string) => Promise<string | null>;
  /** Opens the privacy note over this form, which stays as it was. */
  showPrivacy: () => void;
}

export interface AccountDialog {
  open: () => void;
}

const FORM_MARKUP = `
  ${DIALOG_HEADER_MARKUP}
  <p class="dialog-note">Use On Time on your computer and iPhone with one account. Your calendar is saved to it. <button type="button" class="link-button" data-action="privacy">What's saved, and who can see it</button></p>
  <label class="field name-field">
    <span class="field-label">Name <span class="optional">(optional)</span></span>
    <input name="name" type="text" autocomplete="given-name" placeholder="Shown as “Name's Calendar”" maxlength="${MAX_NAME_LENGTH}" />
  </label>
  <label class="field">
    <span class="field-label">Email</span>
    <input name="email" type="email" autocomplete="email" placeholder="name@illinois.edu" maxlength="200" />
  </label>
  <label class="field">
    <span class="field-label">Password</span>
    <input name="password" type="password" maxlength="200" />
  </label>
  <p class="form-error" role="alert" hidden></p>
  <p class="form-info" role="status" hidden></p>
  <div class="dialog-actions">
    <div class="actions-start">
      <button type="button" class="link-button" data-action="reset">Forgot password?</button>
    </div>
    <div class="actions-end">
      <button type="submit" class="button primary"></button>
    </div>
  </div>
  <p class="account-switch">
    <span class="account-switch-text"></span>
    <button type="button" class="link-button" data-action="switch"></button>
  </p>
`;

/** Sign in, create an account, or get a password reset email. */
export function createAccountDialog(actions: AccountActions): AccountDialog {
  const dialog = el("dialog", "event-dialog");
  const form = el("form", "event-form");
  form.noValidate = true;
  form.innerHTML = FORM_MARKUP;
  dialog.append(form);
  document.body.append(dialog);

  const find = <T extends Element>(selector: string) =>
    form.querySelector<T>(selector)!;
  const title = find<HTMLHeadingElement>(".dialog-title");
  const nameField = find<HTMLLabelElement>(".name-field");
  const name = form.elements.namedItem("name") as HTMLInputElement;
  const email = form.elements.namedItem("email") as HTMLInputElement;
  const password = form.elements.namedItem("password") as HTMLInputElement;
  const error = find<HTMLParagraphElement>(".form-error");
  const info = find<HTMLParagraphElement>(".form-info");
  const submit = find<HTMLButtonElement>('button[type="submit"]');
  const resetButton = find<HTMLButtonElement>('[data-action="reset"]');
  const switchText = find<HTMLSpanElement>(".account-switch-text");
  const switchButton = find<HTMLButtonElement>('[data-action="switch"]');

  let creating = false;

  const show = (message: string | null, kind: "error" | "info" = "error") => {
    error.hidden = !(message && kind === "error");
    info.hidden = !(message && kind === "info");
    (kind === "error" ? error : info).textContent = message ?? "";
  };

  const setMode = (createMode: boolean) => {
    creating = createMode;
    title.textContent = creating ? "Create your account" : "Sign in";
    submit.textContent = creating ? "Create account" : "Sign in";
    password.autocomplete = creating ? "new-password" : "current-password";
    password.placeholder = creating ? "At least 8 characters" : "";
    resetButton.hidden = creating;
    nameField.hidden = !creating;
    switchText.textContent = creating ? "Have an account?" : "New to On Time?";
    switchButton.textContent = creating ? "Sign in" : "Create an account";
    show(null);
  };

  const busy = async (label: string, work: () => Promise<void>) => {
    // A message from the last try would be misleading while this one runs.
    show(null);
    const original = submit.textContent;
    submit.disabled = true;
    submit.textContent = label;
    try {
      await work();
    } finally {
      submit.disabled = false;
      submit.textContent = original;
    }
  };

  form.addEventListener("submit", (submitEvent) => {
    submitEvent.preventDefault();
    const problem = validateCredentials(email.value, password.value, creating);
    if (problem) {
      show(problem);
      return;
    }
    void busy(creating ? "Creating…" : "Signing in…", async () => {
      const failure = creating
        ? await actions.createAccount(email.value, password.value, name.value)
        : await actions.signIn(email.value, password.value);
      if (failure) {
        show(failure);
      } else {
        password.value = "";
        dialog.close();
      }
    });
  });

  resetButton.addEventListener("click", () => {
    const problem = validateCredentials(email.value, "-", false);
    if (problem) {
      show("Enter your email above first, then tap Forgot password.");
      return;
    }
    void busy("Sending…", async () => {
      const failure = await actions.sendPasswordReset(email.value);
      // Says the same thing whether or not the account exists.
      show(
        failure ??
          "If there's an account for that email, a reset link is on its way.",
        failure ? "error" : "info",
      );
    });
  });

  switchButton.addEventListener("click", () => setMode(!creating));
  find('[data-action="privacy"]').addEventListener(
    "click",
    actions.showPrivacy,
  );
  find(".dialog-close").addEventListener("click", () => dialog.close());

  return {
    open() {
      setMode(false);
      name.value = "";
      password.value = "";
      dialog.showModal();
      email.focus();
    },
  };
}
