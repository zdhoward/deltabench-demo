/**
 * The trade review "Checklist" card: the checklist of the playbook setup
 * this trade belongs to, with a met / not met choice and a clear action
 * per item. An item with no choice is ungraded; the card states the
 * trade's plan status in plain words and never infers a grade.
 */
import type { PlaybookSetup } from "./PlaybookPanel.js";
import { checklistItemKey, checklistStatus, type ChecklistStatus, type TradeGrades } from "../strategies/checklist.js";

const STATUS_COPY: Record<ChecklistStatus, string> = {
  on: "On plan: every item on your checklist is marked met.",
  off: "Off plan: at least one item on your checklist is marked not met.",
  ungraded: "Ungraded: not every item is marked yet, so this trade counts as neither on plan nor off plan.",
  "no-checklist": "",
};

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function TradeChecklistCard({
  tradeId,
  setup,
  grades,
  onGrade,
}: {
  tradeId: string;
  setup: PlaybookSetup | null;
  grades: TradeGrades;
  onGrade: (itemKey: string, met: boolean | null) => void;
}) {
  const status = checklistStatus(setup, grades);
  return (
    <section aria-labelledby="checklist-heading" className="space-y-2">
      <h2 id="checklist-heading" className="text-base font-semibold">
        Checklist
      </h2>
      {setup === null ? (
        <p className="text-sm text-muted-foreground">No strategy on this trade.</p>
      ) : setup.checklist.length === 0 ? (
        <p className="text-sm text-muted-foreground">No checklist on this strategy ({setup.name}).</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Your checklist for {setup.name}. {STATUS_COPY[status]}
          </p>
          <ol className="space-y-2">
            {setup.checklist.map((label, i) => {
              const key = checklistItemKey(setup.id, i);
              const met = grades[key];
              const base = `checklist-${tradeId}-${setup.id}-${i}`;
              return (
                <li key={key} className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="min-w-0 flex-1 break-words">
                    {i + 1}. {label}
                  </span>
                  <fieldset className="flex items-center gap-3">
                    <legend className="sr-only">{label}</legend>
                    <label htmlFor={`${base}-met`} className="flex items-center gap-1">
                      <input
                        id={`${base}-met`}
                        name={base}
                        aria-label={`${label}: met`}
                        type="radio"
                        className={FOCUS}
                        checked={met === true}
                        onChange={() => onGrade(key, true)}
                      />
                      Met
                    </label>
                    <label htmlFor={`${base}-not-met`} className="flex items-center gap-1">
                      <input
                        id={`${base}-not-met`}
                        name={base}
                        aria-label={`${label}: not met`}
                        type="radio"
                        className={FOCUS}
                        checked={met === false}
                        onChange={() => onGrade(key, false)}
                      />
                      Not met
                    </label>
                    <button
                      type="button"
                      aria-label={`Clear grade for ${label}`}
                      disabled={met === undefined}
                      onClick={() => onGrade(key, null)}
                      className={`cursor-pointer rounded text-muted-foreground underline disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`}
                    >
                      Clear
                    </button>
                  </fieldset>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}
