import { ArrowLeft, ArrowRight, Compass, X } from "lucide-react";
import type { NavTab } from "../types.js";

export interface TourStep {
  tab: NavTab;
  title: string;
  badge: string;
  body: string;
  actionHint: string;
  openReceipt?: boolean;
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    tab: "dashboard",
    badge: "Step 1 of 4 · Dashboard",
    title: "Check Performance & Today's Next Action",
    body: "Start with your account KPIs and equity curve. Toggle the dashed What-If overlay to see how tagged execution mistakes compare against your realized balance.",
    actionHint: "Filter by date range or symbol, or click any calendar day to inspect its trades.",
  },
  {
    tab: "import",
    badge: "Step 2 of 4 · Broker Import",
    title: "Load a Sample Export & Preview Before Applying",
    body: "Upload a broker CSV or pick a sample export, verify the detected dates and trade count, and apply it to your current account without creating duplicates.",
    actionHint: "Click 'Apply to Account' and follow the handoff button straight to your review queue.",
  },
  {
    tab: "journal",
    badge: "Step 3 of 4 · Journal Debrief",
    title: "Debrief Unjournaled Trades in Seconds",
    body: "Work through the Needs Review queue sorted by largest impact. Pick whether you followed your plan, tag relevant habits, and move directly to the next trade.",
    actionHint: "Select an explicit process verdict on any unjournaled trade and click 'Save & Next Trade'.",
  },
  {
    tab: "report",
    badge: "Step 4 of 4 · Habit Report & Receipts",
    title: "Inspect Source Receipts Behind Every Finding",
    body: "Every mistake cost and tag statistic links directly to the exact underlying trades. Toggle tags in the What-If simulator to see historical associations honestly.",
    actionHint: "We opened the Receipts Drawer for your top mistake tag — click any row to audit its trades.",
    openReceipt: true,
  },
];

export function GuidedTour({
  stepIndex,
  onStepChange,
  onClose,
}: {
  stepIndex: number | null;
  onStepChange: (nextIndex: number) => void;
  onClose: () => void;
}) {
  if (stepIndex === null) return null;
  const step = TOUR_STEPS[stepIndex];
  if (!step) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return (
    <aside
      aria-label="Quick workflow tour"
      className="fixed bottom-4 right-4 z-40 w-[min(400px,calc(100vw-2rem))] rounded border border-primary/60 bg-popover p-4 shadow-2xl"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-primary">
          <Compass className="h-3.5 w-3.5" />
          {step.badge}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close product tour"
          className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <h3 className="text-sm font-semibold text-foreground">{step.title}</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
        {step.body}
      </p>
      <p className="mt-2 rounded border border-border bg-surface-raised px-2.5 py-1.5 font-mono text-[11px] text-foreground/90">
        {step.actionHint}
      </p>

      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex gap-1">
          {TOUR_STEPS.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onStepChange(idx)}
              aria-label={`Go to tour step ${idx + 1}`}
              className={`h-1.5 cursor-pointer rounded-full transition-all ${
                idx === stepIndex
                  ? "w-5 bg-primary"
                  : "w-2 bg-border hover:bg-muted-foreground"
              }`}
            />
          ))}
        </div>

        <div className="flex items-center gap-2">
          {!isFirst ? (
            <button
              type="button"
              onClick={() => onStepChange(stepIndex - 1)}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-border px-2.5 py-1 text-xs text-foreground hover:bg-accent"
            >
              <ArrowLeft className="h-3 w-3" />
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              Skip
            </button>
          )}
          <button
            type="button"
            onClick={() => (isLast ? onClose() : onStepChange(stepIndex + 1))}
            className="inline-flex cursor-pointer items-center gap-1 rounded bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:opacity-90"
          >
            {isLast ? "Finish" : "Next"}
            {!isLast ? <ArrowRight className="h-3 w-3" /> : null}
          </button>
        </div>
      </div>
    </aside>
  );
}
