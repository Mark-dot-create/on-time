import { el } from "./dom";
import { CHECK } from "./icons";
import type { SetupStep, SetupStepId } from "./setupSteps";

/**
 * The setup steps as a numbered list. A finished step shows a checkmark in
 * place of its number and button; the first unfinished one gets the filled
 * button, so it's clear what to do next.
 */
export function renderSetupChecklist(
  steps: SetupStep[],
  onAction: (id: SetupStepId) => void,
): HTMLOListElement {
  const list = el("ol", "setup-steps");
  const nextStep = steps.find((step) => !step.done);
  steps.forEach((step, index) => {
    const item = el("li", step.done ? "setup-step is-done" : "setup-step");
    const marker = el("span", "setup-marker");
    marker.setAttribute("aria-hidden", "true");
    if (step.done) {
      marker.innerHTML = CHECK;
    } else {
      marker.textContent = String(index + 1);
    }
    const text = el("div", "setup-text");
    const title = el("h3", "setup-title", step.title);
    if (step.done) {
      title.prepend(el("span", "visually-hidden", "Done: "));
    }
    text.append(title, el("p", "setup-why", step.why));
    item.append(marker, text);
    if (!step.done) {
      const button = el(
        "button",
        step === nextStep ? "button primary small" : "button secondary small",
        step.action,
      );
      button.type = "button";
      button.addEventListener("click", () => onAction(step.id));
      item.append(button);
    }
    list.append(item);
  });
  return list;
}
