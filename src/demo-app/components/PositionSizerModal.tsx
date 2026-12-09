import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Calculator, Flame, History, ShieldCheck, X } from "lucide-react";
import {
  computePositionSize,
  type SizeMode,
} from "../../metrics/position-size.js";
import { preTradeStats } from "../../metrics/pre-trade-stats.js";
import { pipSizeForPair } from "../../forex/pips.js";
import { fmtCurrency } from "../format-money.js";
import { simulateRiskOfRuinPaths } from "../investor-tools.js";
import type { SessionRiskPlan } from "./PreMarketCheckInCard.js";
import type { ComputedPersonaState } from "../types.js";

function modeForAsset(assetClass: string): SizeMode {
  if (assetClass === "futures" || assetClass === "option") return "contracts";
  if (assetClass === "forex") return "lots";
  return "shares";
}

function MiniFanSvg({
  paths,
  startingEquity,
  accent,
}: {
  paths: number[][];
  startingEquity: number;
  accent: "up" | "down";
}) {
  const w = 310;
  const h = 110;
  const allVals = paths.flat();
  const minVal = Math.min(startingEquity * 0.4, ...allVals);
  const maxVal = Math.max(startingEquity * 1.4, ...allVals);
  const range = Math.max(1, maxVal - minVal);
  const xFor = (idx: number, len: number) => (idx / Math.max(1, len - 1)) * w;
  const yFor = (val: number) => h - 6 - ((val - minVal) / range) * (h - 12);
  const baseY = yFor(startingEquity);
  const stroke = accent === "up" ? "var(--up)" : "var(--down)";

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-28 w-full rounded bg-background/60">
      <line
        x1={0}
        x2={w}
        y1={baseY}
        y2={baseY}
        stroke="var(--border)"
        strokeDasharray="3 3"
      />
      {paths.map((curve, idx) => {
        const d = curve
          .map(
            (v, i) =>
              `${i === 0 ? "M" : "L"}${xFor(i, curve.length).toFixed(1)},${yFor(v).toFixed(1)}`,
          )
          .join(" ");
        return (
          <path
            key={idx}
            d={d}
            fill="none"
            stroke={stroke}
            strokeOpacity={0.35}
            strokeWidth={1.25}
          />
        );
      })}
    </svg>
  );
}

export function PositionSizerModal({
  open,
  persona,
  sessionPlan,
  onClose,
}: {
  open: boolean;
  persona: ComputedPersonaState;
  sessionPlan?: SessionRiskPlan | undefined;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const instruments = persona.meta.instruments;
  const currency = persona.meta.account.currency;

  const [tab, setTab] = useState<"sizer" | "sandbox">("sizer");
  const [symbol, setSymbol] = useState<string>(instruments[0]?.symbol ?? "ES@CME");
  const currentEquity = Math.max(
    1000,
    Math.round(persona.meta.account.startingBalance + persona.stats.netPnl),
  );
  const [accountBase, setAccountBase] = useState<number>(currentEquity);
  const [riskPct, setRiskPct] = useState<number>(
    sessionPlan?.perTradeRiskPct ?? 1.0,
  );

  // Risk-of-Ruin 100-Trade Sandbox inputs
  const [sandboxWinRate, setSandboxWinRate] = useState(50);
  const [sandboxRR, setSandboxRR] = useState(1.5);
  const [sandboxHighRisk, setSandboxHighRisk] = useState(5.0);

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

  useEffect(() => {
    setAccountBase(currentEquity);
  }, [currentEquity]);

  useEffect(() => {
    if (sessionPlan?.checkedIn) {
      setRiskPct(sessionPlan.perTradeRiskPct);
    }
  }, [sessionPlan?.checkedIn, sessionPlan?.perTradeRiskPct]);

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

  const sandbox = useMemo(() => {
    const safe = simulateRiskOfRuinPaths({
      startingEquity: accountBase,
      riskPct: Math.min(2, Math.max(0.25, riskPct)),
      winRatePct: sandboxWinRate,
      rewardToRisk: sandboxRR,
      seed: 1337,
    });
    const high = simulateRiskOfRuinPaths({
      startingEquity: accountBase,
      riskPct: sandboxHighRisk,
      winRatePct: sandboxWinRate,
      rewardToRisk: sandboxRR,
      seed: 1337,
    });
    return { safe, high };
  }, [accountBase, riskPct, sandboxWinRate, sandboxRR, sandboxHighRisk]);

  if (!open) return null;

  const exceedsDailyCap =
    sessionPlan && !sizeResult.error && sizeResult.riskAmount > sessionPlan.maxDailyLoss;

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[90vh] w-[min(780px,calc(100vw-2rem))] overflow-y-auto rounded border border-border bg-card p-0 text-foreground shadow-2xl"
    >
      <div className="sticky top-0 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-raised px-5 py-4">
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
        <div className="flex items-center gap-2">
          <div className="flex rounded border border-border bg-card p-0.5 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => setTab("sizer")}
              className={`cursor-pointer rounded px-2.5 py-1 ${
                tab === "sizer"
                  ? "bg-primary text-primary-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Position Sizer
            </button>
            <button
              type="button"
              onClick={() => setTab("sandbox")}
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 ${
                tab === "sandbox"
                  ? "bg-primary text-primary-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Flame className="h-3 w-3" />
              100-Trade Risk Sandbox
            </button>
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
      </div>

      {tab === "sizer" ? (
        <div className="space-y-4 p-5">
          {/* Session Budget Guardrail Strip */}
          {sessionPlan ? (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 text-xs ${
                exceedsDailyCap
                  ? "border-down/50 bg-down/10 text-down"
                  : "border-up/40 bg-up/5 text-foreground"
              }`}
            >
              <div className="flex items-center gap-2">
                {exceedsDailyCap ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-down" />
                ) : (
                  <ShieldCheck className="h-4 w-4 shrink-0 text-up" />
                )}
                <span>
                  {exceedsDailyCap
                    ? `Planned trade risk (${fmtCurrency(sizeResult.riskAmount, currency)}) exceeds your session Daily Loss Cap (${fmtCurrency(sessionPlan.maxDailyLoss, currency)})!`
                    : `Session Guardrail active: Daily Loss Cap ${fmtCurrency(sessionPlan.maxDailyLoss, currency)} · Max ${sessionPlan.maxTrades} trades · ${sessionPlan.perTradeRiskPct}% cap`}
                </span>
              </div>
              {exceedsDailyCap ? (
                <button
                  type="button"
                  onClick={() => setRiskPct(sessionPlan.perTradeRiskPct)}
                  className="cursor-pointer rounded bg-down px-2 py-0.5 font-mono text-[10px] font-medium text-white"
                >
                  Snap to {sessionPlan.perTradeRiskPct}%
                </button>
              ) : null}
            </div>
          ) : null}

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
                  stop Δ{" "}
                  {Math.abs(entryPrice - stopPrice).toFixed(
                    selectedInst?.assetClass === "forex" ? 4 : 2,
                  )}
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
      ) : (
        /* TAB 2: 100-Trade Risk-of-Ruin & Compounding Sandbox */
        <div className="space-y-4 p-5">
          <div className="rounded border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">
              Why position sizing beats strategy picking:{" "}
            </span>
            Run the exact same edge ({sandboxWinRate}% win rate, {sandboxRR}:1
            reward-to-risk) across 200 simulated 100-trade sequences and watch
            what happens to drawdowns when risking{" "}
            <span className="font-mono text-up">{sandbox.safe.riskPct}%</span>{" "}
            vs.{" "}
            <span className="font-mono text-down">{sandboxHighRisk}%</span> per
            trade.
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="flex justify-between">
                <span>Win Rate</span>
                <span className="font-mono text-foreground">{sandboxWinRate}%</span>
              </span>
              <input
                type="range"
                min={30}
                max={70}
                value={sandboxWinRate}
                onChange={(e) => setSandboxWinRate(Number(e.target.value))}
                className="w-full accent-primary"
              />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="flex justify-between">
                <span>Reward : Risk (R)</span>
                <span className="font-mono text-foreground">{sandboxRR.toFixed(1)}R</span>
              </span>
              <input
                type="range"
                min={0.8}
                max={3.0}
                step={0.1}
                value={sandboxRR}
                onChange={(e) => setSandboxRR(Number(e.target.value))}
                className="w-full accent-primary"
              />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="flex justify-between">
                <span>Oversized Risk / Trade</span>
                <span className="font-mono text-down">{sandboxHighRisk.toFixed(1)}%</span>
              </span>
              <input
                type="range"
                min={3}
                max={12}
                step={0.5}
                value={sandboxHighRisk}
                onChange={(e) => setSandboxHighRisk(Number(e.target.value))}
                className="w-full accent-primary"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Safe Sizing Column */}
            <div className="space-y-2.5 rounded border border-up/40 bg-surface-raised p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-up">
                  Disciplined ({sandbox.safe.riskPct}% / trade)
                </span>
                <span className="rounded bg-up/15 px-1.5 py-0.5 font-mono text-[10px] text-up">
                  ≥50% DD risk: {sandbox.safe.ruinProbPct.toFixed(0)}%
                </span>
              </div>
              <MiniFanSvg
                paths={sandbox.safe.samplePaths}
                startingEquity={accountBase}
                accent="up"
              />
              <dl className="grid grid-cols-2 gap-2 font-mono text-xs tnum">
                <div>
                  <dt className="text-[10px] text-muted-foreground">Median Final</dt>
                  <dd className="font-semibold text-up">
                    {fmtCurrency(sandbox.safe.medianFinal, currency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] text-muted-foreground">p95 Max Drawdown</dt>
                  <dd className="font-semibold">
                    -{sandbox.safe.maxDdP95Pct.toFixed(1)}%
                  </dd>
                </div>
              </dl>
            </div>

            {/* Oversized Column */}
            <div className="space-y-2.5 rounded border border-down/40 bg-surface-raised p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-down">
                  Oversized ({sandbox.high.riskPct}% / trade)
                </span>
                <span className="rounded bg-down/15 px-1.5 py-0.5 font-mono text-[10px] text-down">
                  ≥50% DD risk: {sandbox.high.ruinProbPct.toFixed(0)}%
                </span>
              </div>
              <MiniFanSvg
                paths={sandbox.high.samplePaths}
                startingEquity={accountBase}
                accent="down"
              />
              <dl className="grid grid-cols-2 gap-2 font-mono text-xs tnum">
                <div>
                  <dt className="text-[10px] text-muted-foreground">Median Final</dt>
                  <dd className="font-semibold">
                    {fmtCurrency(sandbox.high.medianFinal, currency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] text-muted-foreground">p95 Max Drawdown</dt>
                  <dd className="font-semibold text-down">
                    -{sandbox.high.maxDdP95Pct.toFixed(1)}%
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          <p className="font-mono text-[10px] text-muted-foreground">
            Deterministic simulation (200 paths × 100 trades) illustrating
            position-sizing variance — educational modeling only, not a
            guarantee of future returns.
          </p>
        </div>
      )}
    </dialog>
  );
}
