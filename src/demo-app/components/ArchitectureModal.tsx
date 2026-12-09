import { useEffect, useRef } from "react";
import { Code2, Cpu, ShieldCheck, X } from "lucide-react";

const INVARIANTS = [
  {
    title: "1. The LLM Never Computes Numbers",
    detail:
      "All statistics are computed deterministically by pure TypeScript/SQL engines into a provenance-tagged Context Pack. A mechanical numeric-claim gate (validateNumericClaims) rejects any AI narrative containing an ungrounded figure before render.",
    surface: "Try it on Habit Report → 'Inject Hallucinated Number'",
  },
  {
    title: "2. Positions Always Derived from Fills",
    detail:
      "No hand-authored positions or drift-prone overrides. Every trade, intraday reversal split, and open holding is idempotently derived from raw fills via FIFO matching (src/domain/matcher.ts) with content-hash SHA-256 deduplication (src/import/dedup.ts).",
    surface: "Try it on Import CSV → 'Inject Bad Rows' or apply twice",
  },
  {
    title: "3. Mechanical Honesty & Per-Currency Discipline",
    detail:
      "Explicit min-N sample badges (<10 low sample, <30 non-narratable), 'heuristic not diagnosis' labels, irregular-interval annualized volatility (never fabricated daily marks), and strict per-currency sleeves (CAD & USD never blended).",
    surface: "Try it on Portfolio & Benchmark → Jordan Patel (CAD / USD)",
  },
  {
    title: "4. One Metrics Truth Across Live & Backtests",
    detail:
      "Backtest simulated fills flow through the exact same FIFO matcher and metrics catalog as live journal trades, paired with purged/embargoed walk-forward folds and 4-axis seeded Monte Carlo perturbation stamped with SHA-256 config hashes.",
    surface: "Try it on Backtest & Val → Monte Carlo Fan & Walk-Forward",
  },
] as const;

const MODULES = [
  { path: "src/domain/matcher.ts", role: "FIFO matching w/ intraday reversal splits" },
  { path: "src/import/dedup.ts", role: "SHA-256 content + occurrence dedup keys" },
  { path: "src/import/zone.ts", role: "Two-pass IANA DST-correct timezone conversion" },
  { path: "src/behavioral/engine.ts", role: "Tag perf, mistake-cost, revenge/tilt heuristics" },
  { path: "src/investor/core.ts", role: "Canadian ACB ledger, 30d superficial loss, drift, DCA" },
  { path: "src/metrics/volatility.ts", role: "Irregular-series annualized σ (elapsed time)" },
  { path: "src/exposure/compute.ts", role: "Per-currency gross/net exposure & ≥50% alerts" },
  { path: "src/backtest/engine.ts", role: "Next-bar-open backtester + lookahead parity" },
  { path: "src/validation/walkforward.ts", role: "Purged / embargoed OOS walk-forward folds" },
  { path: "src/validation/montecarlo.ts", role: "Seeded 4-axis perturbation & parameter sweep" },
] as const;

export function ArchitectureModal({
  open,
  onClose,
  onStartEngineerTour,
}: {
  open: boolean;
  onClose: () => void;
  onStartEngineerTour: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[90vh] w-[min(860px,calc(100vw-2rem))] overflow-y-auto rounded border border-border bg-card p-0 text-foreground shadow-2xl"
    >
      <div className="sticky top-0 flex items-center justify-between border-b border-border bg-surface-raised px-5 py-4">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-primary" />
          <div>
            <h2 className="text-base font-semibold">
              Architecture & Engineering Under the Hood
            </h2>
            <p className="font-mono text-[11px] text-muted-foreground">
              15 pure TypeScript engine modules · 439 unit tests · 0 runtime API calls
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close architecture modal"
          className="rounded border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-5 p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {INVARIANTS.map((inv) => (
            <div
              key={inv.title}
              className="space-y-1.5 rounded border border-border bg-surface-raised p-3.5"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-up" />
                {inv.title}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {inv.detail}
              </p>
              <div className="font-mono text-[10px] text-primary">{inv.surface}</div>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <Code2 className="h-3.5 w-3.5 text-primary" />
            Synced Pure Engines Running Live in Your Browser
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {MODULES.map((m) => (
              <div
                key={m.path}
                className="flex flex-col rounded border border-border bg-background px-3 py-2"
              >
                <span className="font-mono text-xs font-medium text-primary">
                  {m.path}
                </span>
                <span className="text-[11px] text-muted-foreground">{m.role}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-border bg-surface-raised p-3.5 text-xs">
          <p className="max-w-xl text-muted-foreground">
            This public static showcase runs the synced pure calculation engines
            on bundled synthetic datasets. The full production app runs on a
            private Next.js + PostgreSQL stack with multi-tenant per-user
            isolation tests.
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              onStartEngineerTour();
            }}
            className="cursor-pointer rounded bg-primary px-3.5 py-1.5 font-mono text-xs font-medium text-primary-foreground hover:opacity-90"
          >
            Start 4-Step Engineer Tour →
          </button>
        </div>
      </div>
    </dialog>
  );
}
