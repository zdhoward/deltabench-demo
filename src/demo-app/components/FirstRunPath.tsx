/** The first-run path shown above the dashboard: bring in trades, read
 * the dashboard, then open the habit report. Mirrors the app's empty
 * dashboard steps; the sample account stands in for a real import. */
import type { NavTab } from "../types.js";

export function FirstRunPath({
  onNavigate,
  onDismiss,
}: {
  onNavigate: (tab: NavTab) => void;
  onDismiss: () => void;
}) {
  const stepButton =
    "inline-flex min-h-9 cursor-pointer items-center rounded border border-border bg-background px-3 py-1.5 text-xs font-medium text-primary hover:border-primary";
  return (
    <section
      aria-labelledby="first-run-heading"
      className="mb-4 rounded border border-border bg-card p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="first-run-heading" className="text-sm font-semibold text-foreground">
            Get started in three steps
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            From your first trades to your first habit report.
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex min-h-9 shrink-0 cursor-pointer items-center rounded border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          Dismiss
        </button>
      </div>
      <ol className="mt-3 grid gap-3 md:grid-cols-3">
        <li className="space-y-2">
          <h3 className="text-sm font-medium text-foreground">1. Bring in some trades</h3>
          <p className="text-xs text-muted-foreground">
            The sample account is already loaded. Import a broker CSV to add your own
            fills for this session.
          </p>
          <button type="button" onClick={() => onNavigate("import")} className={stepButton}>
            Open Import
          </button>
        </li>
        <li className="space-y-2">
          <h3 className="text-sm font-medium text-foreground">2. Check the dashboard</h3>
          <p className="text-xs text-muted-foreground">
            This page shows your results at a glance, right below.
          </p>
        </li>
        <li className="space-y-2">
          <h3 className="text-sm font-medium text-foreground">3. See what your habits cost</h3>
          <p className="text-xs text-muted-foreground">
            The habit report ranks your tags and mistakes by what they cost you.
          </p>
          <button type="button" onClick={() => onNavigate("report")} className={stepButton}>
            Open the Habit Report
          </button>
        </li>
      </ol>
    </section>
  );
}
