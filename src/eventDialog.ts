import {
  formatClockTime,
  formatMonthDay,
  formatWeekdayList,
  formatWeekdayLong,
  isTimeZone,
  isValidDateKey,
  timeZoneName,
  toDateKey,
} from "./dates";
import { DIALOG_HEADER_MARKUP, el } from "./dom";
import type { TripStart } from "./directions";
import { REMINDER_CHOICES, reminderLabel } from "./eventReminder";
import { CHEVRON_DOWN } from "./icons";
import {
  renderDeletedDays,
  renderEventDetails,
  renderHomeworkDetails,
} from "./eventDetails";
import {
  taskFromInput,
  updateTask,
  validateTask,
  type TaskInput,
} from "./homework";
import {
  deleteDay,
  deletedDays,
  eventTimeZone,
  fullName,
  manualEventFromInput,
  restoreDay,
  skipDay,
  updateDay,
  updateSeries,
  validateManualEvent,
  type ManualEventInput,
  type Occurrence,
  type PhoneClock,
} from "./schedule";
import {
  examCountdown,
  isExamAhead,
  planStudySessions,
  plannedStudyMinutes,
  studyEvents,
  type StudySession,
} from "./studyPlan";
import { renderExamStudy, renderStudyPlanner } from "./studyPlanView";
import type { Forecast } from "./weather";
import {
  CATEGORY_LABELS,
  MANUAL_CATEGORIES,
  type Category,
  type ClockTime,
  type DateKey,
  type EditableFields,
  type PlaceBook,
  type ScheduleEvent,
} from "./types";

export interface EventDialogHandlers {
  onAdd: (event: ScheduleEvent, message: string) => void;
  /**
   * Adds several events at once. The confirmation offers Undo, which removes
   * them and says `undoneMessage`; the calendar then shows the first one's day.
   */
  onAddMany: (
    added: ScheduleEvent[],
    message: string,
    undoneMessage: string,
  ) => void;
  /** Everything on the calendar, so study sessions land in free time. */
  events: () => ScheduleEvent[];
  /**
   * The event keeps its id; `event` is its new version. With `undoneMessage`,
   * the confirmation offers Undo, which puts the event back as it was and
   * says `undoneMessage`.
   */
  onReplace: (
    event: ScheduleEvent,
    message: string,
    undoneMessage?: string,
  ) => void;
  /** The confirmation offers Undo, which brings it back and says `undoneMessage`. */
  onDelete: (
    event: ScheduleEvent,
    message: string,
    undoneMessage: string,
  ) => void;
  /** Where the trip to this event would start, for the details view. */
  tripStartFor: (occurrence: Occurrence) => TripStart;
  /** The forecast near the apartment, for Getting there; null without one. */
  forecast: () => Promise<Forecast | null>;
  /** Class buildings looked up on the map, for where an event is. */
  places: () => PlaceBook;
  /** Mark tapped "Set your apartment" or "Change" in the details view. */
  onSetHome: (occurrence: Occurrence) => void;
  /**
   * Why a reminder set here might not reach this device, shown under the
   * Reminder list once one is picked; null when this device gets them.
   */
  reminderHint: () => string | null;
  /** Where the phone is, for which clock the form's times are on away from home. */
  clock: () => PhoneClock;
}

export interface EventDialog {
  /** `times` is set when Mark dragged the time out on the week grid. */
  openForNew: (
    date: DateKey,
    times?: { startTime: ClockTime; endTime: ClockTime },
  ) => void;
  openForNewTask: (date: DateKey) => void;
  openForOccurrence: (occurrence: Occurrence) => void;
}

/**
 * Away from home, which clock the form's times are on (Mark's choice): a new
 * event picks here or home, and one being edited stays on its own.
 */
type ZoneField =
  { choices: { timeZone: string; label: string }[] } | { fixed: string };

/** What the event form holds: always with a reminder choice, unlike a new event's input. */
type EventFormInput = ManualEventInput & EditableFields;

interface DialogAction {
  label: string;
  style: "primary" | "secondary" | "danger";
  run: () => void;
  /** Danger actions sit on the left, away from the save buttons. */
  side?: "start" | "end";
  /** The action Enter runs. */
  isDefault?: boolean;
}

const FORM_MARKUP = `
  ${DIALOG_HEADER_MARKUP}
  <p class="dialog-note" hidden></p>
  <div class="dialog-details" hidden></div>
  <div class="form-fields">
    <label class="field">
      <span class="field-label">What</span>
      <input name="title" type="text" placeholder="e.g. Retail work" maxlength="80" autocomplete="off" />
    </label>
    <fieldset class="field not-for-tasks">
      <legend class="field-label">Type</legend>
      <div class="category-picker"></div>
    </fieldset>
    <label class="field date-field">
      <span class="field-label date-label">Date</span>
      <input name="date" type="date" />
    </label>
    <div class="field-row">
      <label class="field not-for-tasks">
        <span class="field-label">Starts</span>
        <input name="startTime" type="time" />
      </label>
      <label class="field">
        <span class="field-label end-label">Ends</span>
        <input name="endTime" type="time" />
      </label>
    </div>
    <fieldset class="field zone-field not-for-tasks" hidden>
      <legend class="field-label">Time zone</legend>
      <div class="zone-picker"></div>
    </fieldset>
    <label class="field not-for-tasks">
      <span class="field-label">Where <span class="optional">(optional)</span></span>
      <input name="location" type="text" placeholder="e.g. Illini Union" maxlength="80" autocomplete="off" />
    </label>
    <label class="field not-for-tasks">
      <span class="field-label">Reminder</span>
      <span class="field-select-frame">
        <select name="reminderMinutes" class="field-select"></select>
        ${CHEVRON_DOWN}
      </span>
      <span class="field-hint reminder-hint" hidden></span>
    </label>
    <label class="check-field repeat-field not-for-tasks">
      <input name="repeatsWeekly" type="checkbox" />
      <span class="repeat-label">Repeats every week</span>
    </label>
  </div>
  <p class="form-error" role="alert" hidden></p>
  <div class="dialog-actions"></div>
`;

/** One form for adding events and for editing any event, classes included. */
export function createEventDialog(handlers: EventDialogHandlers): EventDialog {
  const dialog = el("dialog", "event-dialog");
  const form = el("form", "event-form");
  form.noValidate = true;
  form.innerHTML = FORM_MARKUP;
  dialog.append(form);
  document.body.append(dialog);

  const find = <T extends Element>(selector: string) =>
    form.querySelector<T>(selector)!;
  const title = find<HTMLHeadingElement>(".dialog-title");
  const note = find<HTMLParagraphElement>(".dialog-note");
  const detailsArea = find<HTMLDivElement>(".dialog-details");
  const formFields = find<HTMLDivElement>(".form-fields");
  const dateField = find<HTMLLabelElement>(".date-field");
  const repeatField = find<HTMLLabelElement>(".repeat-field");
  const repeatLabel = find<HTMLSpanElement>(".repeat-label");
  const dateLabel = find<HTMLSpanElement>(".date-label");
  const endLabel = find<HTMLSpanElement>(".end-label");
  const picker = find<HTMLDivElement>(".category-picker");
  const errorMessage = find<HTMLParagraphElement>(".form-error");
  const actionBar = find<HTMLDivElement>(".dialog-actions");
  const reminderHint = find<HTMLSpanElement>(".reminder-hint");
  const zoneField = find<HTMLFieldSetElement>(".zone-field");
  const zonePicker = find<HTMLDivElement>(".zone-picker");
  const fields = {
    title: form.elements.namedItem("title") as HTMLInputElement,
    date: form.elements.namedItem("date") as HTMLInputElement,
    startTime: form.elements.namedItem("startTime") as HTMLInputElement,
    endTime: form.elements.namedItem("endTime") as HTMLInputElement,
    location: form.elements.namedItem("location") as HTMLInputElement,
    repeatsWeekly: form.elements.namedItem("repeatsWeekly") as HTMLInputElement,
    reminderMinutes: form.elements.namedItem(
      "reminderMinutes",
    ) as HTMLSelectElement,
  };

  let defaultAction: (() => void) | null = null;

  const showError = (message: string | null) => {
    errorMessage.textContent = message ?? "";
    errorMessage.hidden = !message;
  };

  /** "Repeats every Saturday" reads clearer than "every week" once a date is picked. */
  const updateRepeatLabel = () => {
    repeatLabel.textContent = isValidDateKey(fields.date.value)
      ? `Repeats every ${formatWeekdayLong(fields.date.value)}`
      : "Repeats every week";
  };

  /** The list's choices, plus a saved time that isn't one of them, so it isn't lost. */
  const setReminderChoices = (current: number | null) => {
    const choices = REMINDER_CHOICES.includes(current)
      ? REMINDER_CHOICES
      : [...REMINDER_CHOICES, current].sort((a, b) => (a ?? -1) - (b ?? -1));
    fields.reminderMinutes.replaceChildren(
      ...choices.map((minutes) => {
        const option = el("option", undefined, reminderLabel(minutes));
        option.value = minutes === null ? "" : String(minutes);
        return option;
      }),
    );
    fields.reminderMinutes.value = current === null ? "" : String(current);
  };

  const readReminder = (): number | null => {
    const value = fields.reminderMinutes.value;
    return value === "" ? null : Number(value);
  };

  /** Says so when a reminder is picked that this device won't show. */
  const updateReminderHint = () => {
    const hint = readReminder() === null ? null : handlers.reminderHint();
    reminderHint.textContent = hint ?? "";
    reminderHint.hidden = !hint;
  };

  /** Shows which clock the times are on, or nothing when it's the phone's. */
  const setZone = (zone: ZoneField | null) => {
    zoneField.hidden = zone === null;
    if (!zone) {
      zonePicker.replaceChildren();
    } else if ("fixed" in zone) {
      zonePicker.replaceChildren(
        el("span", "zone-fixed", timeZoneName(zone.fixed)),
      );
    } else {
      zonePicker.replaceChildren(
        ...zone.choices.map(({ timeZone, label }, index) => {
          const option = el("label", "zone-option");
          const radio = el("input");
          radio.type = "radio";
          radio.name = "timeZone";
          radio.value = timeZone;
          radio.checked = index === 0;
          option.append(radio, el("span", undefined, label));
          return option;
        }),
      );
    }
  };

  /** The clock picked for a new event, or null when there was no choice. */
  const readZone = (): string | null => {
    const picked = new FormData(form).get("timeZone");
    return !zoneField.hidden && typeof picked === "string" ? picked : null;
  };

  /** Away from home, a new event can be on the clock here or at home. */
  const newEventZones = (): ZoneField | null => {
    const { here, home } = handlers.clock();
    if (!isTimeZone(home.timeZone) || home.timeZone === here) {
      return null;
    }
    return {
      choices: [
        { timeZone: here, label: `${timeZoneName(here)} (here)` },
        {
          timeZone: home.timeZone,
          label: `${timeZoneName(home.timeZone)} (home)`,
        },
      ],
    };
  };

  /** An event on another clock than the phone's keeps its own in the form. */
  const ownZone = (event: ScheduleEvent): ZoneField | null => {
    const { here, home } = handlers.clock();
    const timeZone = eventTimeZone(event, home, here);
    return timeZone === here ? null : { fixed: timeZone };
  };

  const setCategories = (categories: readonly Category[]) => {
    picker.replaceChildren(
      ...categories.map((category) => {
        const option = el("label", `category-option cat-${category}`);
        const radio = el("input");
        radio.type = "radio";
        radio.name = "category";
        radio.value = category;
        option.append(
          radio,
          el("span", "category-dot"),
          el("span", undefined, CATEGORY_LABELS[category]),
        );
        return option;
      }),
    );
  };

  const setActions = (actions: DialogAction[]) => {
    const start = el("div", "actions-start");
    const end = el("div", "actions-end");
    defaultAction = null;
    for (const action of actions) {
      const button = el("button", `button ${action.style}`, action.label);
      button.type = action.isDefault ? "submit" : "button";
      if (action.isDefault) {
        defaultAction = action.run;
      } else {
        button.addEventListener("click", action.run);
      }
      (action.side === "start" ? start : end).append(button);
    }
    actionBar.replaceChildren(start, end);
  };

  /** Sets up the dialog for one mode and opens it. */
  const open = (options: {
    heading: string;
    noteText?: string;
    details?: HTMLElement;
    input?: ManualEventInput;
    showDate?: boolean;
    /** The form asks only for a task's name and when it's due. */
    isTask?: boolean;
    /** Which clock the times are on, when it isn't the phone's. */
    zone?: ZoneField | null;
    actions: DialogAction[];
  }) => {
    const isTask = options.isTask === true;
    form.classList.toggle("is-task-form", isTask);
    dateLabel.textContent = isTask ? "Due date" : "Date";
    endLabel.textContent = isTask ? "Due time" : "Ends";
    fields.title.placeholder = isTask
      ? "e.g. Study for ECON midterm"
      : "e.g. Retail work";
    title.textContent = options.heading;
    note.textContent = options.noteText ?? "";
    note.hidden = !options.noteText;
    detailsArea.replaceChildren(...(options.details ? [options.details] : []));
    detailsArea.hidden = !options.details;
    formFields.hidden = !options.input;
    if (options.input) {
      setCategories(MANUAL_CATEGORIES);
      fill(options.input);
    }
    dateField.hidden = !options.showDate;
    repeatField.hidden = !options.showDate;
    setZone(options.zone ?? null);
    setActions(options.actions);
    showError(null);
    // The details view switches to the edit form inside an already open dialog.
    if (!dialog.open) {
      dialog.showModal();
    }
    // Otherwise the browser focuses the × button and draws a ring around it.
    title.focus();
  };

  const fill = (input: ManualEventInput) => {
    fields.title.value = input.title;
    fields.date.value = input.date;
    fields.startTime.value = input.startTime;
    fields.endTime.value = input.endTime;
    fields.location.value = input.location;
    fields.repeatsWeekly.checked = input.repeatsWeekly;
    setReminderChoices(input.reminderMinutes ?? null);
    updateReminderHint();
    const radio = form.querySelector<HTMLInputElement>(
      `input[name="category"][value="${input.category}"]`,
    );
    if (radio) {
      radio.checked = true;
    }
    updateRepeatLabel();
  };

  const readInput = (): EventFormInput => ({
    title: fields.title.value,
    category:
      (new FormData(form).get("category") as Category | null) ?? "personal",
    date: fields.date.value,
    startTime: fields.startTime.value,
    endTime: fields.endTime.value,
    location: fields.location.value,
    repeatsWeekly: fields.repeatsWeekly.checked,
    reminderMinutes: readReminder(),
  });

  /** Runs `save` with the form's input if it is valid; otherwise shows what to fix. */
  const whenValid = (save: (input: EventFormInput) => void) => () => {
    const input = readInput();
    const problem = validateManualEvent(input);
    if (problem) {
      showError(problem);
      return;
    }
    save(input);
    dialog.close();
  };

  /** The same, for the shorter task form. */
  const whenValidTask = (save: (input: TaskInput) => void) => () => {
    const input: TaskInput = {
      title: fields.title.value,
      date: fields.date.value,
      dueTime: fields.endTime.value,
    };
    const problem = validateTask(input);
    if (problem) {
      showError(problem);
      return;
    }
    save(input);
    dialog.close();
  };

  /** The day and minute now, for an exam's countdown and planning from now on. */
  const currentTime = () => {
    const now = new Date();
    return {
      today: toDateKey(now),
      nowMinutes: now.getHours() * 60 + now.getMinutes(),
    };
  };

  /** Runs `change` and closes the dialog. */
  const then = (change: () => void) => () => {
    change();
    dialog.close();
  };

  /** Like `then`, but only if Mark confirms; otherwise the dialog stays open. */
  const ifConfirmed = (question: string, change: () => void) => () => {
    if (window.confirm(question)) {
      change();
      dialog.close();
    }
  };

  // Some date pickers (iOS among them) report a new date only on "change".
  fields.date.addEventListener("input", updateRepeatLabel);
  fields.date.addEventListener("change", updateRepeatLabel);
  fields.reminderMinutes.addEventListener("change", updateReminderHint);
  find(".dialog-close").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", (submitEvent) => {
    submitEvent.preventDefault();
    defaultAction?.();
  });

  const openForOneTimeEvent = (occurrence: Occurrence) => {
    const { event } = occurrence;
    const isOwnEvent = event.source === "manual";
    const actions: DialogAction[] = [
      {
        label: "Save",
        style: "primary",
        isDefault: true,
        run: whenValid((input) =>
          handlers.onReplace(
            isOwnEvent
              ? manualEventFromInput(input, event.id)
              : updateSeries(event, input),
            `Saved "${input.title.trim()}"`,
          ),
        ),
      },
    ];
    if (isOwnEvent) {
      actions.unshift({
        label: "Delete",
        style: "danger",
        side: "start",
        run: ifConfirmed(`Delete "${occurrence.title}"?`, () =>
          handlers.onDelete(
            event,
            `Deleted "${occurrence.title}"`,
            `Brought back "${occurrence.title}"`,
          ),
        ),
      });
    }
    open({
      heading: "Edit event",
      input: { ...occurrence, repeatsWeekly: false },
      // Classes keep UIUC's date; Mark's own events can move to another day.
      showDate: isOwnEvent,
      zone: ownZone(event),
      actions,
    });
  };

  const openForRepeatingEvent = (occurrence: Occurrence) => {
    const { event, date } = occurrence;
    const dayText = `${formatWeekdayLong(date)}, ${formatMonthDay(date)}`;
    const repeatText = `Repeats every ${formatWeekdayList(event.repeat!.weekdays)}`;
    const backText = `${occurrence.name} is back on ${formatMonthDay(date)}`;
    const actions: DialogAction[] = [
      {
        label: "Cancel this day",
        style: "danger",
        side: "start",
        run: then(() =>
          handlers.onReplace(
            skipDay(event, date),
            `Canceled ${occurrence.name} on ${dayText}`,
            backText,
          ),
        ),
      },
      deleteDayAction(occurrence),
    ];
    // A class from UIUC's file can go too, for a dropped course.
    actions.push({
      label: "Delete every week",
      style: "danger",
      side: "start",
      run: ifConfirmed(
        event.source === "import"
          ? `Delete ${occurrence.name} from every week? Importing your schedule again brings it back if it's still in the file.`
          : `Delete "${occurrence.name}" every week?`,
        () =>
          handlers.onDelete(
            event,
            `Deleted ${occurrence.name} from every week`,
            `Brought back ${occurrence.name}`,
          ),
      ),
    });
    actions.push(
      {
        label: "Save for every week",
        style: "secondary",
        run: whenValid((input) =>
          handlers.onReplace(
            updateSeries(event, input),
            `Changed ${occurrence.name} every week`,
          ),
        ),
      },
      {
        label: "Save for this day",
        style: "primary",
        isDefault: true,
        run: whenValid((input) =>
          handlers.onReplace(
            updateDay(event, date, input),
            `Changed ${occurrence.name} on ${dayText} only`,
          ),
        ),
      },
    );
    open({
      heading: event.courseCode ? `Edit ${event.courseCode}` : "Edit event",
      noteText: `${dayText} · ${repeatText}`,
      input: { ...occurrence, repeatsWeekly: true },
      zone: ownZone(event),
      actions,
    });
  };

  /** Opens the short form with a task's name and due time filled in. */
  const openTaskForm = (
    heading: string,
    task: TaskInput,
    actions: DialogAction[],
  ) => {
    open({
      heading,
      input: {
        title: task.title,
        category: "homework",
        date: task.date,
        startTime: "",
        endTime: task.dueTime,
        location: "",
        repeatsWeekly: false,
      },
      showDate: true,
      isTask: true,
      actions,
    });
  };

  const openForTaskEdit = (occurrence: Occurrence) => {
    const { event, date } = occurrence;
    openTaskForm(
      "Edit task",
      { title: occurrence.title, date, dueTime: occurrence.endTime },
      [
        {
          label: "Delete",
          style: "danger",
          side: "start",
          run: ifConfirmed(`Delete "${occurrence.title}"?`, () =>
            handlers.onDelete(
              event,
              `Deleted "${occurrence.title}"`,
              `Brought back "${occurrence.title}"`,
            ),
          ),
        },
        {
          label: "Save",
          style: "primary",
          isDefault: true,
          run: whenValidTask((input) =>
            handlers.onReplace(
              updateTask(event, input),
              `Saved "${input.title.trim()}"`,
            ),
          ),
        },
      ],
    );
  };

  const openHomeworkDetails = (occurrence: Occurrence) => {
    const { event, date } = occurrence;
    const nowDone = !event.done;
    // Canvas owns its homework; only Mark's own tasks can be edited here.
    const editAction: DialogAction[] =
      event.source === "manual"
        ? [
            {
              label: "Edit",
              style: "secondary",
              run: () => openForTaskEdit(occurrence),
            },
          ]
        : [];
    open({
      heading: fullName(occurrence),
      noteText: `Due ${formatWeekdayLong(date)}, ${formatMonthDay(date)} · ${formatClockTime(occurrence.endTime)}`,
      details: renderHomeworkDetails(occurrence),
      actions: [
        ...editAction,
        {
          label: nowDone ? "Mark as done" : "Mark as not done",
          style: nowDone ? "primary" : "secondary",
          isDefault: true,
          run: then(() =>
            handlers.onReplace(
              { ...event, done: nowDone },
              nowDone
                ? `"${occurrence.title}" is done`
                : `"${occurrence.title}" is back on your list`,
            ),
          ),
        },
      ],
    });
  };

  /**
   * Adds the days the event was deleted from, each with Bring back, under its
   * details. A deleted day doesn't show, so this is where it can come back.
   */
  const withDeletedDays = (details: HTMLElement, occurrence: Occurrence) => {
    const { event, name } = occurrence;
    const days = deletedDays(event);
    if (days.length > 0) {
      details.append(
        renderDeletedDays(days, (date) => {
          dialog.close();
          handlers.onReplace(
            restoreDay(event, date),
            `${name} is back on ${formatMonthDay(date)}`,
          );
        }),
      );
    }
    return details;
  };

  /**
   * Under an exam that hasn't ended: how long until it and the study planned
   * for it, with Plan study time while there's a day before it left.
   */
  const withExamStudy = (details: HTMLElement, exam: Occurrence) => {
    const { today, nowMinutes } = currentTime();
    if (exam.category !== "exam" || !isExamAhead(exam, today, nowMinutes)) {
      return details;
    }
    details.append(
      renderExamStudy(
        examCountdown(exam.date, today),
        plannedStudyMinutes(handlers.events(), exam),
        exam.date > today ? () => openStudyPlanner(exam) : null,
      ),
    );
    return details;
  };

  /**
   * Plan study time: suggested sessions to remove or keep, added only with
   * Add (Mark's choice, like Ask AI's Do it). Back returns to the exam.
   */
  const openStudyPlanner = (exam: Occurrence) => {
    const { date } = exam;
    const examText = `${formatWeekdayLong(date)}, ${formatMonthDay(date)} · ${formatClockTime(exam.startTime)}`;
    const back: DialogAction = {
      label: "Back",
      style: "secondary",
      run: () => openDetails(exam),
    };
    const actionsFor = (sessions: StudySession[]): DialogAction[] =>
      sessions.length === 0
        ? [back]
        : [
            back,
            {
              label:
                sessions.length === 1
                  ? "Add 1 session"
                  : `Add ${sessions.length} sessions`,
              style: "primary",
              isDefault: true,
              run: then(() =>
                handlers.onAddMany(
                  studyEvents(exam, sessions),
                  `Added ${sessions.length === 1 ? "a study session" : `${sessions.length} study sessions`} for ${exam.name}`,
                  `Removed the study sessions for ${exam.name}`,
                ),
              ),
            },
          ];
    let firstSessions: StudySession[] = [];
    let isShowing = false;
    const planner = renderStudyPlanner({
      plan: (totalMinutes) => {
        const { today, nowMinutes } = currentTime();
        return planStudySessions(
          handlers.events(),
          date,
          totalMinutes,
          today,
          nowMinutes,
        );
      },
      // The first plan comes before the dialog switches over, so open() sets its buttons.
      onChange: (sessions) => {
        if (isShowing) {
          setActions(actionsFor(sessions));
        } else {
          firstSessions = sessions;
        }
      },
    });
    open({
      heading: "Plan study time",
      noteText: `${exam.name} · ${examText} · ${examCountdown(date, currentTime().today).toLowerCase()}`,
      details: planner,
      actions: actionsFor(firstSessions),
    });
    isShowing = true;
  };

  const openDetails = (occurrence: Occurrence) => {
    const { date } = occurrence;
    const examPrefix = occurrence.category === "exam" ? "Exam · " : "";
    const reminderText =
      occurrence.reminderMinutes === null
        ? ""
        : ` · Reminder ${reminderLabel(occurrence.reminderMinutes).toLowerCase()}`;
    const zone = ownZone(occurrence.event);
    const zoneText =
      zone && "fixed" in zone ? ` ${timeZoneName(zone.fixed)}` : "";
    open({
      heading: fullName(occurrence),
      noteText: `${examPrefix}${formatWeekdayLong(date)}, ${formatMonthDay(date)} · ${formatClockTime(occurrence.startTime)} – ${formatClockTime(occurrence.endTime)}${zoneText}${reminderText}`,
      details: withExamStudy(
        withDeletedDays(
          renderEventDetails(
            occurrence,
            handlers.tripStartFor(occurrence),
            handlers.places(),
            handlers.forecast(),
            () => {
              dialog.close();
              handlers.onSetHome(occurrence);
            },
          ),
          occurrence,
        ),
        occurrence,
      ),
      actions: [
        {
          label: "Edit",
          style: "secondary",
          run: () =>
            occurrence.event.repeat
              ? openForRepeatingEvent(occurrence)
              : openForOneTimeEvent(occurrence),
        },
      ],
    });
  };

  /** "Delete this day": the event disappears from that one day; the other days stay. */
  const deleteDayAction = (occurrence: Occurrence): DialogAction => {
    const { event, date } = occurrence;
    const dayText = `${formatWeekdayLong(date)}, ${formatMonthDay(date)}`;
    return {
      label: "Delete this day",
      style: "danger",
      side: "start",
      run: then(() =>
        handlers.onReplace(
          deleteDay(event, date),
          `Deleted ${occurrence.name} on ${dayText}`,
          `${occurrence.name} is back on ${formatMonthDay(date)}`,
        ),
      ),
    };
  };

  const openForSkippedDay = (occurrence: Occurrence) => {
    const { event, date } = occurrence;
    open({
      heading: occurrence.name,
      noteText: `Canceled on ${formatWeekdayLong(date)}, ${formatMonthDay(date)}. It stays on your calendar, crossed out.`,
      actions: [
        // For a canceled day Mark would rather not see at all.
        deleteDayAction(occurrence),
        {
          label: "Bring it back",
          style: "primary",
          isDefault: true,
          run: then(() =>
            handlers.onReplace(
              restoreDay(event, date),
              `${occurrence.name} is back on ${formatMonthDay(date)}`,
            ),
          ),
        },
      ],
    });
  };

  return {
    openForNew(date, times = { startTime: "09:00", endTime: "10:00" }) {
      open({
        heading: "Add event",
        input: {
          title: "",
          category: "work",
          date,
          ...times,
          location: "",
          repeatsWeekly: false,
        },
        showDate: true,
        zone: newEventZones(),
        actions: [
          {
            label: "Add event",
            style: "primary",
            isDefault: true,
            run: whenValid((input) => {
              const added = manualEventFromInput(input);
              const timeZone = readZone();
              handlers.onAdd(
                timeZone ? { ...added, timeZone } : added,
                `Added "${input.title.trim()}"`,
              );
            }),
          },
        ],
      });
      fields.title.focus();
    },
    openForNewTask(date) {
      // Canvas lists most work as due at 23:59, so tasks start there too.
      openTaskForm("Add task", { title: "", date, dueTime: "23:59" }, [
        {
          label: "Add task",
          style: "primary",
          isDefault: true,
          run: whenValidTask((input) =>
            handlers.onAdd(
              taskFromInput(input),
              `Added "${input.title.trim()}"`,
            ),
          ),
        },
      ]);
      fields.title.focus();
    },
    openForOccurrence(occurrence) {
      if (occurrence.skipped) {
        openForSkippedDay(occurrence);
      } else if (occurrence.event.category === "homework") {
        openHomeworkDetails(occurrence);
      } else {
        openDetails(occurrence);
      }
    },
  };
}
