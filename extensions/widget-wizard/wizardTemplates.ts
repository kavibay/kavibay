// SPDX-License-Identifier: MIT
/**
 * Ready-made widgets to start from instead of an empty prompt.
 *
 * Each one is a complete runtime package in `templates/<id>/`, so a click
 * opens a working widget straight away, with no model call; the person then
 * changes it in words like any other widget. The look follows docs/DESIGN.md:
 * one tone per card from the palette, the display number as the poster.
 *
 * The preview here is drawn by the gallery itself (a few lines of text on
 * the tone), because nine iframes on a start screen would cost more than
 * the widgets they advertise.
 */

export interface WizardTemplate {
  /** Folder under `templates/`, and the package id the copy starts from. */
  id: string;
  title: string;
  /** One line under the title in the gallery. */
  blurb: string;
  /** The card's tone (WIDGET_PALETTE), so the preview matches the widget. */
  background: string;
  ink: string;
  accent: string;
  /** What the preview shows: a label, the big value, and one line under it. */
  preview: {
    label: string;
    value: string;
    detail: string;
    /** A bar filled to this share (0–1), a row of dots, or a short list. */
    shape: { kind: "bar"; filled: number } | { kind: "dots"; on: number; of: number } | { kind: "list"; items: string[] };
  };
}

const LIGHT_INK = "rgb(250, 249, 246)";

export const WIZARD_TEMPLATES: readonly WizardTemplate[] = [
  {
    id: "countdown",
    title: "Countdown",
    blurb: "Days left until a date",
    background: "#1f3fb8",
    ink: LIGHT_INK,
    accent: "#e8c35a",
    preview: { label: "Holiday", value: "31", detail: "days to go", shape: { kind: "bar", filled: 0.6 } },
  },
  {
    id: "water-tracker",
    title: "Water tracker",
    blurb: "Glasses today, against a goal",
    background: "#d9d0f7",
    ink: "rgb(35, 33, 40)",
    accent: "#3b2bb5",
    preview: { label: "Water today", value: "5", detail: "of 8 glasses", shape: { kind: "dots", on: 5, of: 8 } },
  },
  {
    id: "habit-tracker",
    title: "Habits",
    blurb: "Tick off habits, keep streaks",
    background: "#1f5c3a",
    ink: LIGHT_INK,
    accent: "#b6e3a0",
    preview: { label: "This week", value: "4d", detail: "Reading streak", shape: { kind: "dots", on: 4, of: 7 } },
  },
  {
    id: "checklist",
    title: "List",
    blurb: "A list to tick off",
    background: "#f7e27a",
    ink: "rgb(40, 36, 20)",
    accent: "#2f3fb0",
    preview: {
      label: "To do",
      value: "1 of 3",
      detail: "done",
      shape: { kind: "list", items: ["Water the plants", "Call the dentist"] },
    },
  },
  {
    id: "focus-timer",
    title: "Focus timer",
    blurb: "25 minutes on, 5 off",
    background: "#141a33",
    ink: LIGHT_INK,
    accent: "#f2e3b3",
    preview: { label: "Focus", value: "18:42", detail: "then a 5 min break", shape: { kind: "bar", filled: 0.25 } },
  },
  {
    id: "weekly-goal",
    title: "Weekly goal",
    blurb: "Count towards a number",
    background: "#b3214f",
    ink: LIGHT_INK,
    accent: "#ffd9a0",
    preview: { label: "Reading", value: "64", detail: "of 100 pages", shape: { kind: "bar", filled: 0.64 } },
  },
];
