import {
  formatClockTime,
  formatDuration,
  formatMonthDay,
  formatWeekdayShort,
} from "./dates";
import { el } from "./dom";
import { CHEVRON_DOWN } from "./icons";
import {
  DEFAULT_STUDY_HOURS,
  STUDY_DAY_END,
  STUDY_DAY_START,
  STUDY_HOUR_CHOICES,
  STUDY_WINDOW_DAYS,
  type StudyPlan,
  type StudySession,
} from "./studyPlan";

/**
 * The exam's "Study" box in its details: how long until it, study already
 * planned for it, and Plan study time when there are days left to plan.
 */
export function renderExamStudy(
  countdown: string,
  plannedMinutes: number,
  onPlan: (() => void) | null,
): HTMLElement {
  const block = el("section", "details-section");
  block.append(
    el("h3", "details-label", "Study"),
    el("p", "details-place", countdown),
  );
  if (plannedMinutes > 0) {
    block.append(
      el(
        "p",
        "details-muted",
        `${formatDuration(plannedMinutes)} of study planned`,
      ),
    );
  }
  if (onPlan) {
    const button = el("button", "button secondary study-plan-button");
    button.type = "button";
    button.textContent =
      plannedMinutes > 0 ? "Plan more study time" : "Plan study time";
    button.addEventListener("click", onPlan);
    block.append(button);
  }
  return block;
}

export interface StudyPlannerOptions {
  /** Suggests sessions for a total, in minutes. */
  plan: (totalMinutes: number) => StudyPlan;
  /** Called with the sessions that Add would add, each time they change. */
  onChange: (sessions: StudySession[]) => void;
}

/**
 * Plan study time (Mark's choices): pick a total, see the suggested sessions,
 * and remove any before adding them. Nothing changes on the calendar here.
 */
export function renderStudyPlanner(options: StudyPlannerOptions): HTMLElement {
  const planner = el("div", "details");

  const totalField = el("label", "details-section");
  const frame = el("span", "field-select-frame");
  const select = el("select", "field-select");
  select.name = "studyHours";
  select.append(
    ...STUDY_HOUR_CHOICES.map((hours) => {
      const option = el(
        "option",
        undefined,
        hours === 1 ? "1 hour" : `${hours} hours`,
      );
      option.value = String(hours);
      return option;
    }),
  );
  select.value = String(DEFAULT_STUDY_HOURS);
  frame.innerHTML = CHEVRON_DOWN;
  frame.prepend(select);
  totalField.append(el("span", "details-label", "Study time in all"), frame);

  const sessionsBlock = el("section", "details-section");
  const list = el("ul", "study-sessions");
  const note = el("p", "details-muted");
  sessionsBlock.append(
    el("h3", "details-label", "Suggested sessions"),
    list,
    note,
  );

  let sessions: StudySession[] = [];
  let unplannedMinutes = 0;

  const drawSessions = () => {
    list.replaceChildren(
      ...sessions.map((session) => {
        const item = el("li", "study-session");
        const remove = el("button", "link-button", "Remove");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove ${sessionText(session)}`);
        remove.addEventListener("click", () => {
          sessions = sessions.filter((other) => other !== session);
          drawSessions();
        });
        item.append(
          el(
            "span",
            "study-session-day",
            `${formatWeekdayShort(session.date)}, ${formatMonthDay(session.date)}`,
          ),
          el(
            "span",
            "study-session-time",
            `${formatClockTime(session.startTime)} – ${formatClockTime(session.endTime)}`,
          ),
          remove,
        );
        return item;
      }),
    );
    list.hidden = sessions.length === 0;
    note.textContent = plannerNote(sessions.length, unplannedMinutes);
    options.onChange(sessions);
  };

  const replan = () => {
    const plan = options.plan(Number(select.value) * 60);
    sessions = plan.sessions;
    unplannedMinutes = plan.unplannedMinutes;
    drawSessions();
  };
  select.addEventListener("change", replan);

  planner.append(totalField, sessionsBlock);
  replan();
  return planner;
}

function sessionText(session: StudySession): string {
  return `${formatWeekdayShort(session.date)}, ${formatMonthDay(session.date)} at ${formatClockTime(session.startTime)}`;
}

/** Under the list: where the sessions came from, or why some are missing. */
function plannerNote(count: number, unplannedMinutes: number): string {
  const hours = `${formatClockTime(STUDY_DAY_START)} and ${formatClockTime(STUDY_DAY_END)}`;
  if (count === 0 && unplannedMinutes > 0) {
    return `No free time between ${hours} in the ${STUDY_WINDOW_DAYS} days before the exam.`;
  }
  if (count === 0) {
    return "Nothing left to add. Pick a total above to start over.";
  }
  const shortBy =
    unplannedMinutes > 0
      ? ` Only found time for part of it: ${formatDuration(unplannedMinutes)} didn't fit.`
      : "";
  return `In your free time between ${hours}, in the ${STUDY_WINDOW_DAYS} days before the exam.${shortBy} You can move or delete them later.`;
}
