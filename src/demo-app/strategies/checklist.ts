/**
 * Per-trade grading of a playbook setup's checklist. A trade is on plan
 * when every item is marked met, off plan when any item is marked not
 * met, and ungraded otherwise. A grade is never inferred.
 */
import type { PlaybookSetup } from "../components/PlaybookPanel.js";

export type TradeGrades = Record<string, boolean>;

export type ChecklistStatus = "on" | "off" | "ungraded" | "no-checklist";

export function checklistItemKey(setupId: string, index: number): string {
  return `${setupId}#${index}`;
}

export function checklistStatus(setup: PlaybookSetup | null, grades: TradeGrades): ChecklistStatus {
  if (setup === null || setup.checklist.length === 0) return "no-checklist";
  const marks = setup.checklist.map((_, i) => grades[checklistItemKey(setup.id, i)]);
  if (marks.some((m) => m === false)) return "off";
  if (marks.every((m) => m === true)) return "on";
  return "ungraded";
}
