import { useEffect, useMemo, useRef, useState } from "react";
import { Calculator, History, X } from "lucide-react";
import {
  computePositionSize,
  type SizeMode,
} from "../../metrics/position-size.js";
import { preTradeStats } from "../../metrics/pre-trade-stats.js";
import { pipSizeForPair } from "../../forex/pips.js";
import { fmtCurrency } from "../format-money.js";
import type { ComputedPersonaState } from "../types.js";

function modeForAsset(assetClass: string): SizeMode {
  if (assetClass === "futures" || assetClass === "option") return "contracts";
  if (assetClass === "forex") return "lots";
  return "shares";
}

export function PositionSizerModal({
  open,
  persona,
  onClose,
}: {
  open: boolean;
  persona: ComputedPersonaState;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const instruments = persona.meta.instruments;
  const currency = persona.meta.account.currency;

  const [symbol, setSymbol] = useState<string>(instruments[0]?.symbol ?? "ES@CME");
  const currentEquity = Math.max(
    1000,
    Math.round(persona.meta.account.startingBalance + persona.stats.netPnl),
  );
  const [accountBase, setAccountBase] = useState<number>(currentEquity);
  const [riskPct, setRiskPct] = useState<number>(1.0);

  const selectedInst =
    instruments.find((i) => i.symbol === symbol) ?? instruments[0];

  const defaultEntry = useMemo(() => {
    const lastFill = [...persona.fills]
      .reverse()
      .find((f) => f.instrument === (selectedInst?.symbol ?? symbol));
    if (lastFill) return lastFill.price;
    return 100;
  }, [persona.fills, selectedInst, symbol]);

  const [entryPrice, setEntryPrice] = useState<number>(defaultEntry);
  const [stopPrice, setStopPrice] = useState<number>(() =>
    Number((defaultEntry * 0.992).toFixed(selectedInst?.assetClass === "forex" ? 4 : 2)),
  );

  // Sync defaults when switching persona or symbol
  useEffect(() => {
    setAccountBase(currentEquity);
  }, [currentEquity]);

  useEffect(() => {
    const dec = selectedInst?.assetClass === "forex" ? 4 : 2;
    const stopMult =
      selectedInst?.assetClass === "forex"
        ? 0.9965
        : selectedInst?.assetClass === "futures"
          ? 0.9985
          : 0.975;
    setEntryPrice(Number(defaultEntry.toFixed(dec)));
    setStopPrice(Number((defaultEntry * stopMult).toFixed(dec)));
  }, [defaultEntry, selectedInst]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const mode = modeForAsset(selectedInst?.assetClass ?? "stock");
  const pair = (selectedInst?.symbol ?? symbol).replace("@FX", "");
  const pipSize = mode === "lots" ? (pipSizeForPair(pair) ?? 0.0001) : undefined;

  const sizeResult = useMemo(() => {
    return computePositionSize({
      mode,
      entry: entryPrice,
      stop: stopPrice,
      riskPercent: riskPct,
      base: accountBase,
      ...(mode === "contracts"
        ? { pointValue: selectedInst?.pointValue ?? 1 }
        : {}),
      ...(mode === "lots"
        ? { pipSize: pipSize ?? 0.0001, pipValue: 10 }
        : {}),
    });
  }, [mode, entryPrice, stopPrice, riskPct, accountBase, selectedInst, pipSize]);

  const symbolHistory = useMemo(() => {
    const sym = selectedInst?.symbol ?? symbol;
    const matched = persona.trades.filter((t) => t.instrument === sym);
    return preTradeStats(matched);
  }, [persona.trades, selectedInst, symbol]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[90vh] w-[min(740px,calc(100vw-2rem))] overflow-y-auto rounded border border-border bg-card p-0 text-foreground shadow-2xl"
    >
      <div className="sticky top-0 flex items-center justify-between border-b border-border bg-surface-raised px-5 py-4">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-primary" />
          <div>
            <h2 className="text-base font-semibold">
              Position Sizer &amp; Pre-Trade History
            </h2>
            <p className="font-mono text-[11px] text-muted-foreground">
              Floors down to whole units so actual risk never exceeds your budget
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close position sizer"
          className="cursor-pointer rounded border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4 p-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="ps-symbol" className="block text-xs text-muted-foreground">
              Instrument
            </label>
            <select
              id="ps-symbol"
              name="ps-symbol"
              value={selectedInst?.symbol ?? symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
            >
              {instruments.map((inst) => (
                <option key={inst.symbol} value={inst.symbol}>
                  {inst.symbol} ({inst.assetClass})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="ps-base" className="block text-xs text-muted-foreground">
              Account Equity ({currency})
            </label>
            <input
              id="ps-base"
              name="ps-base"
              type="number"
              min={100}
              step={500}
              value={accountBase}
              onChange={(e) => setAccountBase(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="ps-risk" className="block text-xs text-muted-foreground">
              Risk Budget (%)
            </label>
            <input
              id="ps-risk"
              name="ps-risk"
              type="number"
              min={0.1}
              max={10}
              step={0.25}
              value={riskPct}
              onChange={(e) => setRiskPct(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="ps-entry" className="block text-xs text-muted-foreground">
              Planned Entry Price
            </label>
            <input
              id="ps-entry"
              name="ps-entry"
              type="number"
              step={selectedInst?.tickSize ?? 0.01}
              value={entryPrice}
              onChange={(e) => setEntryPrice(Number(e.target.value) || 0)}
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="ps-stop" className="block text-xs text-muted-foreground">
              Invalidation / Stop Price
            </label>
            <input
              id="ps-stop"
              name="ps-stop"
              type="number"
              step={selectedInst?.tickSize ?? 0.01}
              value={stopPrice}
              onChange={(e) => setStopPrice(Number(e.target.value) || 0)}
              className="w-full rounded border border-input bg-background px-2.5 py-1.5 font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <div className="text-xs text-muted-foreground">Contract Multiplier</div>
            <div className="rounded border border-border bg-surface-raised px-2.5 py-1.5 font-mono text-xs text-muted-foreground">
              {mode === "lots"
                ? `pip ${pipSize ?? 0.0001} · $10/pip/lot`
                : `${selectedInst?.pointValue ?? 1}× (${mode})`}
            </div>
          </div>
        </div>

        {/* Size Output */}
        {sizeResult.error ? (
          <div className="rounded border border-warning/40 bg-warning/10 p-3 font-mono text-xs text-warning">
            Enter a valid non-zero risk budget and stop distance ({sizeResult.error}).
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded border border-primary/50 bg-primary/10 p-3">
              <div className="text-[11px] text-primary">Max Position Size</div>
              <div className="mt-1 font-mono text-xl font-semibold tnum">
                {sizeResult.size} {sizeResult.sizeLabel}
              </div>
              {sizeResult.noneFit ? (
                <div className="font-mono text-[10px] text-warning">
                  Budget &lt; 1 unit
                </div>
              ) : null}
            </div>

            <div className="rounded border border-border bg-surface-raised p-3">
              <div className="text-[11px] text-muted-foreground">Risk Budget</div>
              <div className="mt-1 font-mono text-base font-semibold tnum">
                {fmtCurrency(sizeResult.riskAmount, currency)}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {riskPct}% of equity
              </div>
            </div>

            <div className="rounded border border-border bg-surface-raised p-3">
              <div className="text-[11px] text-muted-foreground">
                Risk / {sizeResult.sizeLabel.replace(/s$/, "")}
              </div>
              <div className="mt-1 font-mono text-base font-semibold tnum">
                {fmtCurrency(sizeResult.riskPerUnit, currency)}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                stop Δ {Math.abs(entryPrice - stopPrice).toFixed(selectedInst?.assetClass === "forex" ? 4 : 2)}
              </div>
            </div>

            <div className="rounded border border-border bg-surface-raised p-3">
              <div className="text-[11px] text-muted-foreground">Notional Exposure</div>
              <div className="mt-1 font-mono text-base font-semibold tnum">
                {fmtCurrency(sizeResult.notional, currency)}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                floored downward
              </div>
            </div>
          </div>
        )}

        {/* Own-History Pre-Trade Card */}
        <div className="rounded border border-border bg-surface-raised p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <History className="h-3.5 w-3.5 text-primary" />
              Your Past Record on {selectedInst?.symbol ?? symbol}
            </div>
            <span className="font-mono text-[10px] text-muted-foreground">
              Historical record only — not a forecast
            </span>
          </div>

          {symbolHistory.sampleSize === 0 ? (
            <p className="font-mono text-xs text-muted-foreground">
              No closed trades recorded on {selectedInst?.symbol ?? symbol} in this
              account yet.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4 tnum">
              <div>
                <div className="text-[10px] text-muted-foreground">Closed Trades</div>
                <div className="mt-0.5 font-semibold">
                  {symbolHistory.sampleSize}
                  {symbolHistory.sampleSize < 10 ? (
                    <span className="ml-1.5 rounded bg-warning/15 px-1 py-0.5 text-[9px] text-warning">
                      low N
                    </span>
                  ) : null}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">Win Rate</div>
                <div className="mt-0.5 font-semibold">
                  {symbolHistory.winRate !== null
                    ? `${(symbolHistory.winRate * 100).toFixed(1)}%`
                    : "—"}{" "}
                  <span className="text-[10px] text-muted-foreground">
                    ({symbolHistory.wins}W/{symbolHistory.losses}L)
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">Avg P&amp;L / Trade</div>
                <div
                  className={`mt-0.5 font-semibold ${
                    (symbolHistory.avgPnl ?? 0) >= 0 ? "text-up" : "text-down"
                  }`}
                >
                  {symbolHistory.avgPnl !== null
                    ? fmtCurrency(symbolHistory.avgPnl, currency, { signed: true })
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">Median R</div>
                <div className="mt-0.5 font-semibold">
                  {symbolHistory.medianR !== null
                    ? `${symbolHistory.medianR > 0 ? "+" : ""}${symbolHistory.medianR.toFixed(2)}R`
                    : "— (no stops)"}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
