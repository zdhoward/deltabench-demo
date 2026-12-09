import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Download,
  ShoppingCart,
  Sparkles,
  Trash2,
} from "lucide-react";
import { csvCell, csvRow, csvText } from "../../lib/csv.js";
import { fmtCurrency } from "../format-money.js";
import {
  autoSelectHarvestCart,
  buildHarvestCandidates,
  type TaxLotInput,
} from "../investor-tools.js";
import type { TaxHarvestDraft } from "../types.js";
import { LearnCallout } from "./LearnCallout.js";

export function TaxLossHarvestCard({
  accountName,
  currency,
  lots,
  isIllustrativeBook,
  learnMode,
  draft,
  onDraftChange,
}: {
  accountName: string;
  currency: string;
  lots: TaxLotInput[];
  isIllustrativeBook: boolean;
  learnMode: boolean;
  draft?: Partial<TaxHarvestDraft> | undefined;
  onDraftChange?: ((patch: Partial<TaxHarvestDraft>) => void) | undefined;
}) {
  const candidates = useMemo(() => buildHarvestCandidates(lots), [lots]);
  const [localTargetWriteOff, setLocalTargetWriteOff] = useState<number>(2500);
  const [localSkipSuperficial, setLocalSkipSuperficial] = useState<boolean>(true);
  const [localMarginalRatePct, setLocalMarginalRatePct] = useState<number>(33);
  const [localCartQty, setLocalCartQty] = useState<Record<string, number>>(() =>
    autoSelectHarvestCart(candidates, 2500, true),
  );

  const targetWriteOff = draft?.targetWriteOff ?? localTargetWriteOff;
  const skipSuperficial = draft?.skipSuperficial ?? localSkipSuperficial;
  const marginalRatePct = draft?.marginalRatePct ?? localMarginalRatePct;
  const cartQty = draft?.cartQty ?? localCartQty;

  const setTargetWriteOff = (v: number) => {
    setLocalTargetWriteOff(v);
    onDraftChange?.({ targetWriteOff: v });
  };
  const setSkipSuperficial = (v: boolean) => {
    setLocalSkipSuperficial(v);
    onDraftChange?.({ skipSuperficial: v });
  };
  const setMarginalRatePct = (v: number) => {
    setLocalMarginalRatePct(v);
    onDraftChange?.({ marginalRatePct: v });
  };
  const setCartQty = (
    updater:
      | Record<string, number>
      | ((prev: Record<string, number>) => Record<string, number>),
  ) => {
    const next = typeof updater === "function" ? updater(cartQty) : updater;
    setLocalCartQty(next);
    onDraftChange?.({ cartQty: next });
  };

  const totalMaxHarvestable = candidates.reduce(
    (s, c) => s + c.maxHarvestableLoss,
    0,
  );

  const selectedTotals = useMemo(() => {
    let harvestedLoss = 0;
    let proceeds = 0;
    let selectedLots = 0;
    let superficialWarnings = 0;

    for (const c of candidates) {
      const qty = Math.min(c.qty, Math.max(0, cartQty[c.id] ?? 0));
      if (qty > 0) {
        selectedLots++;
        harvestedLoss += qty * c.lossPerUnit;
        proceeds += qty * c.currentPrice * c.pointValue;
        if (c.recentBuyWithin30d) superficialWarnings++;
      }
    }
    const coveragePct =
      targetWriteOff > 0
        ? Math.min(100, Math.round((harvestedLoss / targetWriteOff) * 100))
        : 0;
    // Illustrative capital-loss offset preview (50% inclusion typical in Canada; user-adjustable)
    const estTaxOffset = harvestedLoss * 0.5 * (marginalRatePct / 100);
    return {
      harvestedLoss: Math.round(harvestedLoss * 100) / 100,
      proceeds: Math.round(proceeds * 100) / 100,
      selectedLots,
      superficialWarnings,
      coveragePct,
      estTaxOffset: Math.round(estTaxOffset * 100) / 100,
    };
  }, [candidates, cartQty, targetWriteOff, marginalRatePct]);

  function handleAutoFill() {
    setCartQty(autoSelectHarvestCart(candidates, targetWriteOff, skipSuperficial));
  }

  function handleExportCsv() {
    const lines: string[] = [
      csvRow([
        "Symbol",
        "Name",
        "UnitsToRotate",
        "AvgCost",
        "CurrentPrice",
        "EstRealizedLoss",
        "EstProceeds",
        "SuperficialLossCheck",
        "ReplacementCategory",
      ]),
    ];
    for (const c of candidates) {
      const qty = Math.min(c.qty, Math.max(0, cartQty[c.id] ?? 0));
      if (qty <= 0) continue;
      lines.push(
        csvRow([
          csvText(c.symbol),
          csvText(c.name),
          csvCell(qty),
          csvCell(c.avgCost.toFixed(2)),
          csvCell(c.currentPrice.toFixed(2)),
          csvCell((-(qty * c.lossPerUnit)).toFixed(2)),
          csvCell((qty * c.currentPrice * c.pointValue).toFixed(2)),
          csvText(c.recentBuyWithin30d ? "30d-SUPERFICIAL-RISK" : "CLEAR"),
          csvText(c.replacementCategory),
        ]),
      );
    }
    if (lines.length <= 1) return;
    const blob = new Blob([lines.join("")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `deltabench-tax-harvest-plan.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4 rounded border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">
              Year-End Tax-Loss Harvest Cart ({accountName})
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Enter your target capital-loss write-off cap and build a rotation
            cart from your largest unrealized losers — with 30-day superficial
            loss / wash-sale checks.
          </p>
        </div>
        {isIllustrativeBook ? (
          <span className="rounded border border-border bg-surface-raised px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
            Sample unrealized tax-lot book
          </span>
        ) : null}
      </div>

      <LearnCallout
        show={learnMode}
        title="How year-end tax-loss harvesting works"
        body="If you realized capital gains earlier in the year, rotating out of underwater lots before year-end realizes a capital loss that can offset those gains — while reinvesting the proceeds into a non-identical index ETF keeps you invested in the market. Always watch the 30-day superficial-loss / wash-sale window before and after selling. Verify with your tax advisor."
      />

      {/* Target Cap Controls + Cart Summary */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto] lg:items-end">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-xs text-muted-foreground">
            <span className="block">Target Write-Off Cap ({currency})</span>
            <input
              type="number"
              min={100}
              step={250}
              value={targetWriteOff}
              onChange={(e) =>
                setTargetWriteOff(Math.max(0, Number(e.target.value) || 0))
              }
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
            />
          </label>

          <label className="space-y-1 text-xs text-muted-foreground">
            <span className="block">Marginal Tax Rate (est. %)</span>
            <input
              type="number"
              min={10}
              max={55}
              value={marginalRatePct}
              onChange={(e) =>
                setMarginalRatePct(
                  Math.max(10, Math.min(55, Number(e.target.value) || 33)),
                )
              }
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
            />
          </label>

          <label className="flex cursor-pointer items-center gap-2 rounded border border-border bg-surface-raised px-3 py-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={skipSuperficial}
              onChange={(e) => setSkipSuperficial(e.target.checked)}
              className="accent-primary"
            />
            <span>Skip 30d superficial-loss risk lots</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAutoFill}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Auto-Fill to Target
          </button>
          <button
            type="button"
            onClick={() => setCartQty({})}
            className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-surface-raised px-2.5 py-1.5 font-mono text-xs text-muted-foreground hover:text-foreground"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={selectedTotals.selectedLots === 0}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-border bg-surface-raised px-2.5 py-1.5 font-mono text-xs text-foreground hover:border-primary disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export Cart CSV
          </button>
        </div>
      </div>

      {/* Progress & Harvest Summary Bar */}
      <div className="space-y-2 rounded border border-border bg-surface-raised p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
          <div className="flex flex-wrap items-center gap-3 tnum">
            <span>
              Cart Loss:{" "}
              <strong className="text-down">
                -{fmtCurrency(selectedTotals.harvestedLoss, currency)}
              </strong>{" "}
              / {fmtCurrency(targetWriteOff, currency)} cap ({selectedTotals.coveragePct}%)
            </span>
            <span className="text-muted-foreground">
              Proceeds to Reinvest:{" "}
              <strong className="text-foreground">
                {fmtCurrency(selectedTotals.proceeds, currency)}
              </strong>
            </span>
            <span className="text-up">
              Est. Tax Offset*: ~{fmtCurrency(selectedTotals.estTaxOffset, currency)}
            </span>
          </div>
          <span className="text-[10px] text-muted-foreground">
            Max available losers: {fmtCurrency(totalMaxHarvestable, currency)}
          </span>
        </div>

        <div className="h-2 overflow-hidden rounded-full bg-background">
          <div
            className={`h-full transition-all ${
              selectedTotals.harvestedLoss > targetWriteOff * 1.15
                ? "bg-warning"
                : "bg-primary"
            }`}
            style={{ width: `${selectedTotals.coveragePct}%` }}
          />
        </div>

        {selectedTotals.superficialWarnings > 0 ? (
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-warning">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {selectedTotals.superficialWarnings} selected lot(s) had a purchase
            within 30 days — superficial-loss / wash-sale rules may defer the
            write-off.
          </div>
        ) : null}
      </div>

      {/* Losing Lots Shopping Cart Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3">In Cart</th>
              <th className="py-1.5 pr-3">Unrealized Loser</th>
              <th className="py-1.5 pr-3 text-right">Avg Cost → Now</th>
              <th className="py-1.5 pr-3 text-right">Max Loss</th>
              <th className="py-1.5 pr-3 text-right">Units to Rotate</th>
              <th className="py-1.5 pr-3 text-right">Cart Loss</th>
              <th className="py-1.5">30d Check &amp; Category</th>
            </tr>
          </thead>
          <tbody>
            {candidates.map((c) => {
              const selected = Math.min(c.qty, Math.max(0, cartQty[c.id] ?? 0));
              const checked = selected > 0;
              const rowLoss = selected * c.lossPerUnit;
              return (
                <tr
                  key={c.id}
                  className={`border-t border-border font-mono ${
                    checked ? "bg-primary/5" : ""
                  }`}
                >
                  <td className="py-2 pr-3">
                    <input
                      aria-label={`Include ${c.symbol} in tax harvest cart`}
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setCartQty((prev) => ({
                          ...prev,
                          [c.id]: e.target.checked ? c.qty : 0,
                        }))
                      }
                      className="cursor-pointer accent-primary"
                    />
                  </td>
                  <td className="py-2 pr-3 font-sans">
                    <div className="font-mono text-xs font-semibold text-foreground">
                      {c.symbol}
                    </div>
                    <div className="text-[11px] text-muted-foreground">{c.name}</div>
                  </td>
                  <td className="py-2 pr-3 text-right text-muted-foreground tnum">
                    {c.avgCost.toFixed(2)} → {c.currentPrice.toFixed(2)}{" "}
                    <span className="text-down">({c.drawdownPct.toFixed(1)}%)</span>
                  </td>
                  <td className="py-2 pr-3 text-right text-down tnum">
                    -{fmtCurrency(c.maxHarvestableLoss, c.currency)}
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <input
                        aria-label={`Units to rotate for ${c.symbol}`}
                        type="number"
                        min={0}
                        max={c.qty}
                        value={selected}
                        onChange={(e) =>
                          setCartQty((prev) => ({
                            ...prev,
                            [c.id]: Math.max(
                              0,
                              Math.min(c.qty, Math.trunc(Number(e.target.value) || 0)),
                            ),
                          }))
                        }
                        className="w-16 rounded border border-input bg-background px-1.5 py-0.5 text-right font-mono text-xs"
                      />
                      <span className="text-[10px] text-muted-foreground">
                        /{c.qty}
                      </span>
                    </div>
                  </td>
                  <td className="py-2 pr-3 text-right font-semibold text-down tnum">
                    {rowLoss > 0
                      ? `-${fmtCurrency(rowLoss, c.currency)}`
                      : "—"}
                  </td>
                  <td className="py-2 font-sans text-[11px]">
                    {c.recentBuyWithin30d ? (
                      <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-0.5 font-mono text-[10px] text-warning">
                        <AlertTriangle className="h-3 w-3" />
                        30d buy risk
                      </span>
                    ) : (
                      <span className="rounded bg-up/15 px-1.5 py-0.5 font-mono text-[10px] text-up">
                        30d clear
                      </span>
                    )}
                    <div className="mt-0.5 text-[10px] text-muted-foreground">
                      Category: {c.replacementCategory}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="font-mono text-[10px] text-muted-foreground">
        *Illustrative capital-loss estimate assuming 50% capital-gains inclusion
        rate. Informational planning tool only — consult a qualified tax
        professional before executing tax-motivated trades.
      </p>
    </div>
  );
}
