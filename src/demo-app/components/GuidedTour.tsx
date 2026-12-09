import { ArrowLeft, ArrowRight, Compass, X } from "lucide-react";
import type { NavTab } from "../types.js";

export interface TourStep {
  tab: NavTab;
  title: string;
  badge: string;
  body: string;
  actionHint: string;
  openReceipt?: boolean;
  personaId?: string;
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    tab: "dashboard",
    badge: "Step 1 of 5 · Dashboard",
    title: "See What Execution Mistakes Cost Your Equity Curve",
    body: "Compare your actual realized equity curve against the dashed counterfactual curve with your top mistake tags removed. Filter by date window or instrument, monitor prop drawdown guardrails, and inspect local-hour and weekly calendar P&L.",
    actionHint: "Try slicing by instrument or clicking any day cell in the P&L calendar below.",
    personaId: "alex-futures",
  },
  {
    tab: "portfolio",
    badge: "Step 2 of 5 · Portfolio & Benchmark",
    title: "Benchmarking, Rebalance Drift & Canadian ACB Tracking",
    body: "Track long-term portfolios alongside active trading accounts: normalized Index-100 growth vs. benchmark, XIRR, irregular-series volatility, interactive target-weight rebalance deltas, DCA/MER compounding projections, separate CAD/USD exposure, and 30-day superficial-loss scanning.",
    actionHint: "Adjust target weights or drag the Monthly DCA / MER Fee sliders to recalculate live.",
    personaId: "jordan-investor",
  },
  {
    tab: "report",
    badge: "Step 3 of 5 · Habit Report & Receipts",
    title: "What-If Mistake Simulator, Receipts & Verified AI Summary",
    body: "Toggle mistake tags to simulate P&L and win-rate impact immediately. Every behavioral finding links back to its exact source trades, enforces min-N sample guardrails, and verifies coaching summaries against the ledger's allowlist.",
    actionHint: "We opened the Receipts Drawer for Alex's top mistake — click any row to inspect its trades.",
    openReceipt: true,
    personaId: "alex-futures",
  },
  {
    tab: "import",
    badge: "Step 4 of 5 · Broker Import",
    title: "DST-Aware Staging, SHA-256 Dedup & Error Quarantine",
    body: "Load NinjaTrader 8 or generic multi-asset broker CSVs directly in the browser. DeltaBench normalizes IANA timezones across DST boundaries, deduplicates overlapping exports via SHA-256 content hashes, and splits FIFO reversals automatically.",
    actionHint: "Click 'Apply to Active Account' twice to verify dedup, or test the >10% quarantine gate.",
    personaId: "alex-futures",
  },
  {
    tab: "backtest",
    badge: "Step 5 of 5 · Strategy Lab",
    title: "Deterministic Backtesting, Walk-Forward & Monte Carlo",
    body: "Test entry and exit rules on synthetic EOD bars through the exact same FIFO matcher as live trades. Inspect 250-path Monte Carlo percentile fans, adjacent parameter stability bars, and purged/embargoed out-of-sample walk-forward folds.",
    actionHint: "Pick a preset or adjust SMA/RSI parameters and click Run Backtest & Validation.",
    personaId: "alex-futures",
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
      aria-label="Product walkthrough"
      className="fixed bottom-4 right-4 z-40 w-[min(420px,calc(100vw-2rem))] rounded border border-primary/60 bg-popover p-4 shadow-2xl"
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
