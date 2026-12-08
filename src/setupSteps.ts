import type { AppData } from "./cloudData";

export type SetupStepId = "schedule" | "apartment" | "canvas";

/** One thing a new person does to get the app working for them. */
export interface SetupStep {
  id: SetupStepId;
  title: string;
  /** What doing it gets them, in a sentence. */
  why: string;
  /** The label on its button. */
  action: string;
  done: boolean;
}

/** The three setup steps in the order to do them, each marked done or not. */
export function setupSteps(data: AppData): SetupStep[] {
  return [
    {
      id: "schedule",
      title: "Import your class schedule",
      why: "Choose the .ics file you exported from UIUC Registration. Your classes show up with their times, buildings, and rooms.",
      action: "Import schedule (.ics)",
      done: data.events.some((event) => event.source === "import"),
    },
    {
      id: "apartment",
      title: "Set your apartment",
      why: "On Time shows how long the walk to each class is and when to leave.",
      action: "Set apartment",
      done: data.home.address !== "",
    },
    {
      id: "canvas",
      title: "Connect Canvas",
      why: "Your homework shows up with its due times. You copy one link from Canvas, and the next screen shows where to find it.",
      action: "Connect Canvas",
      done: data.canvas.feedUrl !== "",
    },
  ];
}

export function isSetupComplete(steps: SetupStep[]): boolean {
  return steps.every((step) => step.done);
}

/** "1 of 3 done", for the small card above the week. */
export function setupProgress(steps: SetupStep[]): string {
  return `${steps.filter((step) => step.done).length} of ${steps.length} done`;
}
