import { useEffect, useRef } from "react";
import { BookOpenCheck, ShieldCheck, X } from "lucide-react";

const PILLARS = [
  {
    title: "1. Deterministic Ledger Math (FIFO with Reversals)",
    detail:
      "Closed trades and open holdings are always derived from raw execution fills using FIFO lot matching. Intraday position reversals split cleanly into a closing trade and a new opening leg—never hand-edited or drifted from fills.",
    ref: "Module: src/domain/matcher.ts · src/import/dedup.ts",
  },
  {
    title: "2. Grounded AI Summaries (Zero Fabricated Numbers)",
    detail:
      "Every statistic is computed mechanically before any narrative is generated. A strict numeric-claim validator checks every dollar figure, count, and percentage against the ledger's allowlist and rejects ungrounded outputs before display.",
    ref: "Module: src/demo-app/numeric-validator.ts · src/behavioral/engine.ts",
  },
  {
    title: "3. Sample-Size Guardrails & Currency Isolation",
    detail:
      "Behavioral stats explicitly badge small samples (N < 10 low sample, N < 30 caution) and label heuristic scores as non-diagnostic. Cash flows and exposure sleeves are isolated by currency—CAD and USD are never summed together.",
    ref: "Module: src/exposure/compute.ts · src/cash/compute.ts · src/investor/core.ts",
  },
  {
    title: "4. Shared Metrics Truth Across Live & Backtests",
    detail:
      "Simulated strategy fills run through the same FIFO matcher and metrics catalog as live imports. Walk-forward validation enforces explicit purged/embargoed session gaps, and Monte Carlo runs use named PRNG seeds stamped with SHA-256 config hashes.",
    ref: "Module: src/backtest/engine.ts · src/validation/walkforward.ts · src/validation/montecarlo.ts",
  },
] as const;

const FORMULAS = [
  { name: "Win Rate", rule: "Wins / (Wins + Losses) — scratches (net P&L = 0) excluded and counted separately" },
  { name: "Expectancy", rule: "Mean net P&L per closed trade after commissions and exchange fees" },
  { name: "Deduplication", rule: "SHA-256(account | UTC ts | symbol | side | qty | price | fees | occurrence)" },
  { name: "Annualized Volatility (σ)", rule: "Elapsed-calendar-time scaled stdev across event day-buckets (min 8 intervals, 30d span)" },
  { name: "Money-Weighted Return (XIRR)", rule: "Bisection solver over dated deposits, withdrawals, dividends, and terminal mark" },
  { name: "Canadian ACB & Superficial Loss", rule: "Weighted-average ACB per share with 30-day repurchase scan (informational only)" },
] as const;

export function MethodologyModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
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
          <BookOpenCheck className="h-4 w-4 text-primary" />
          <div>
            <h2 className="text-base font-semibold">
              Calculation Methodology &amp; Data Integrity
            </h2>
            <p className="font-mono text-[11px] text-muted-foreground">
              Transparent formulas, sample guardrails, and ledger provenance
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close methodology modal"
          className="cursor-pointer rounded border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-5 p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {PILLARS.map((item) => (
            <div
              key={item.title}
              className="space-y-1.5 rounded border border-border bg-surface-raised p-3.5"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-up" />
                {item.title}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {item.detail}
              </p>
              <div className="font-mono text-[10px] text-primary">{item.ref}</div>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Canonical Metric Definitions
          </div>
          <div className="overflow-x-auto rounded border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-raised text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Metric</th>
                  <th className="px-3 py-2">Definition</th>
                </tr>
              </thead>
              <tbody>
                {FORMULAS.map((f) => (
                  <tr key={f.name} className="border-t border-border">
                    <td className="px-3 py-2 font-mono font-medium text-foreground">
                      {f.name}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{f.rule}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </dialog>
  );
}
