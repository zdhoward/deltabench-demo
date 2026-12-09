import { ArrowLeft, ArrowRight, Compass, X } from "lucide-react";
import type { NavTab } from "../types.js";

export type TourTrack = "trader" | "engineer";

export interface TourStep {
  tab: NavTab;
  title: string;
  badge: string;
  body: string;
  actionHint: string;
  openReceipt?: boolean;
  personaId?: string;
}

export const TOUR_TRACKS: Record<TourTrack, readonly TourStep[]> = {
  trader: [
    {
      tab: "dashboard",
      badge: "Trader Tour · 1 of 4 · Dashboard",
      title: "See What Mistakes Actually Cost Your Equity Curve",
      body: "Alex Mercer passed his $50k prop target (+$4,327) while barely surviving a mid-arc tilt drawdown ($2,087 / $2,500 approaching limit). The dashed cyan overlay shows his exact equity curve without his top mistake tags — plus underwater drawdown, time-of-day edge, and weekly calendar subtotals.",
      actionHint: "Toggle 'Overlay Without Top Mistakes' above the chart or click any day in the calendar.",
      personaId: "alex-futures",
    },
    {
      tab: "portfolio",
      badge: "Trader Tour · 2 of 4 · Portfolio & Benchmark",
      title: "Multi-Asset Benchmarking, Rebalance Drift & DCA Projector",
      body: "DeltaBench isn't futures-only. Switch to Jordan Patel's Canadian TFSA + Margin portfolio to compare normalized Index-100 growth against a synthetic benchmark, adjust target allocation weights for live rebalance deltas, inspect CAD/USD exposure, and project multi-year DCA + MER fee drag.",
      actionHint: "Drag the Monthly DCA or MER Fee sliders, or edit a target % to watch rebalance deltas update live.",
      personaId: "jordan-investor",
    },
    {
      tab: "report",
      badge: "Trader Tour · 3 of 4 · Habit Simulator & Receipts",
      title: "Interactive What-If Mistake Simulator + Trade Receipts",
      body: "Toggle individual mistake tags on or off to recalculate Net P&L, Win Rate, and equity curve live. Every behavioral stat links directly to its source trades and carries explicit min-N guardrails (N<10 low sample).",
      actionHint: "We opened the Receipts Drawer for Alex's top mistake — click any tag row to audit its exact trades.",
      openReceipt: true,
      personaId: "alex-futures",
    },
    {
      tab: "backtest",
      badge: "Trader Tour · 4 of 4 · Backtest & Monte Carlo",
      title: "Test Rules with Walk-Forward & Monte Carlo Fan Charts",
      body: "Run deterministic next-bar-open backtests on synthetic EOD bars using the exact same FIFO matcher as live trades. Inspect the 250-path Monte Carlo percentile fan, adjacent SMA stability bars, and purged/embargoed out-of-sample folds.",
      actionHint: "Click any Strategy Preset or adjust SMA/RSI parameters and watch all validation charts recompute live.",
      personaId: "alex-futures",
    },
  ],
  engineer: [
    {
      tab: "import",
      badge: "Engineer Tour · 1 of 4 · Automation Pipeline",
      title: "Fault-Tolerant CSV Pipeline: DST, SHA-256 Dedup & Quarantine",
      body: "Every import runs through 4 pure client-side stages: header auto-detection, two-pass IANA DST→UTC conversion, SHA-256 content-plus-occurrence deduplication, and FIFO reversal matching. Error rates >10% atomically block commits.",
      actionHint: "Click 'Inject Bad Rows (Test Quarantine)' to trigger the atomic gate, or click Apply twice to test SHA-256 dedup.",
      personaId: "alex-futures",
    },
    {
      tab: "report",
      badge: "Engineer Tour · 2 of 4 · AI Safety Guardrail",
      title: "Invariant #1: Mechanical Hallucination Rejection",
      body: "In financial software, LLMs must never compute or fabricate numbers. DeltaBench feeds a deterministic Context Pack allowlist and runs validateNumericClaims() over the narrative output — rejecting any ungrounded figure before render.",
      actionHint: "Click 'Inject Hallucinated Number (Test Guardrail)' in the AI Guardrail Inspector to watch the validator block it live.",
      personaId: "alex-futures",
    },
    {
      tab: "portfolio",
      badge: "Engineer Tour · 3 of 4 · Financial Math & Currency Laws",
      title: "XIRR, Irregular-Series Volatility, Per-Currency Exposure & ACB",
      body: "Pure TypeScript financial math running in-browser: bisection XIRR, elapsed-time annualized σ (no fabricated daily marks), strict CAD vs. USD currency sleeves, largest-remainder 100.0% allocation rounding, and Canadian ACB + 30-day superficial-loss scanning.",
      actionHint: "Inspect Jordan Patel's separate CAD and USD exposure sleeves and the ACB superficial-loss scanner.",
      personaId: "jordan-investor",
    },
    {
      tab: "backtest",
      badge: "Engineer Tour · 4 of 4 · Deterministic Quant Validation",
      title: "SHA-256 Config Receipts, Purged Folds & Seeded Monte Carlo",
      body: "Every backtest, walk-forward fold, and 4-axis Monte Carlo run is a pure function of its config + synthetic bars with zero wall-clock inputs — emitting deterministic SHA-256 receipts, purged embargo sessions, and seeded PRNG streams.",
      actionHint: "Notice the SHA-256 config hash, purged embargo session count, and verbatim honesty pins.",
      personaId: "alex-futures",
    },
  ],
};

export function GuidedTour({
  track,
  stepIndex,
  onTrackChange,
  onStepChange,
  onClose,
}: {
  track: TourTrack;
  stepIndex: number | null;
  onTrackChange: (nextTrack: TourTrack) => void;
  onStepChange: (nextIndex: number) => void;
  onClose: () => void;
}) {
  if (stepIndex === null) return null;
  const steps = TOUR_TRACKS[track];
  const step = steps[stepIndex];
  if (!step) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  return (
    <aside
      aria-label="Guided demo tour"
      className="fixed bottom-4 right-4 z-40 w-[min(430px,calc(100vw-2rem))] rounded border border-primary/60 bg-popover p-4 shadow-2xl"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onTrackChange("trader")}
            className={`cursor-pointer rounded px-2 py-0.5 font-mono text-[10px] uppercase ${
              track === "trader"
                ? "bg-primary text-primary-foreground"
                : "border border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            Trader View
          </button>
          <button
            type="button"
            onClick={() => onTrackChange("engineer")}
            className={`cursor-pointer rounded px-2 py-0.5 font-mono text-[10px] uppercase ${
              track === "engineer"
                ? "bg-primary text-primary-foreground"
                : "border border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            Engineer / AI View
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close guided tour"
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-1 inline-flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-primary">
        <Compass className="h-3.5 w-3.5" />
        {step.badge}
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
          {steps.map((_, idx) => (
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
