import { useMemo, useState } from "react";
import { FlaskConical, Play, ShieldCheck, Sparkles } from "lucide-react";
import { runBacktest, type BacktestConfig } from "../../backtest/engine.js";
import {
  evaluateWalkforward,
  walkforwardReceipt,
} from "../../validation/walkforward.js";
import { runMonteCarlo } from "../../validation/montecarlo.js";
import type { Condition } from "../../signals/engine.js";
import { fmtCurrency } from "../format-money.js";
import { EquityCurveChart } from "../components/EquityCurveChart.js";
import { MonteCarloFanChart } from "../components/MonteCarloFanChart.js";
import { ParamSweepChart } from "../components/ParamSweepChart.js";
import type { ComputedPersonaState, PaletteId } from "../types.js";

const PRESETS = [
  {
    id: "trend",
    label: "Trend Momentum (SMA 10 / RSI 68)",
    direction: "long" as const,
    entrySma: 10,
    exitRsi: 68,
  },
  {
    id: "swing",
    label: "Medium Swing (SMA 20 / RSI 72)",
    direction: "long" as const,
    entrySma: 20,
    exitRsi: 72,
  },
  {
    id: "short-fade",
    label: "Downtrend Short (SMA 12 / RSI 65)",
    direction: "short" as const,
    entrySma: 12,
    exitRsi: 65,
  },
] as const;

export function BacktestView({
  persona,
  palette,
}: {
  persona: ComputedPersonaState;
  palette: PaletteId;
}) {
  const def = persona.meta.defaultBacktest;
  const [symbol, setSymbol] = useState(def.symbol);
  const [direction, setDirection] = useState<"long" | "short">("long");
  const [entrySma, setEntrySma] = useState(def.entryFastSma);
  const [exitRsi, setExitRsi] = useState(def.exitRsi);
  const [contracts, setContracts] = useState(def.contracts);
  const [commission, setCommission] = useState(def.commissionPerContract);
  const [trainSessions, setTrainSessions] = useState(120);
  const [testSessions, setTestSessions] = useState(40);
  const [embargoSessions, setEmbargoSessions] = useState(2);
  const [mcRuns, setMcRuns] = useState(250);
  const [mcSeed, setMcSeed] = useState("deltabench-demo-v1");
  const [runVersion, setRunVersion] = useState(0);

  const activeSeries =
    persona.bars.find((b) => b.symbol === symbol) ?? persona.bars[0]!;
  const instrument = persona.instruments.get(activeSeries.symbol) ?? {
    symbol: activeSeries.symbol,
    pointValue: 1,
    tickSize: 0.01,
    currency: persona.meta.account.currency,
    isStub: false,
  };

  const exitSmaPeriod = Math.max(5, Math.round(entrySma * 1.6));
  const plainEnglishRule =
    direction === "long"
      ? `Enter LONG on next bar open when Close > ${entrySma}-day SMA · Exit when RSI(14) > ${exitRsi} OR Close < ${exitSmaPeriod}-day SMA`
      : `Enter SHORT on next bar open when Close < ${entrySma}-day SMA · Exit when RSI(14) < ${100 - exitRsi} OR Close > ${exitSmaPeriod}-day SMA`;

  const results = useMemo(() => {
    void runVersion;
    const bars = activeSeries.bars;
    const sessionDates = bars.map((b) => b.date);

    const entryCondition: Condition =
      direction === "long"
        ? { indicator: "close_above_sma", params: { period: entrySma } }
        : { indicator: "close_below_sma", params: { period: entrySma } };
    const exitCondition: Condition =
      direction === "long"
        ? {
            or: [
              { indicator: "rsi_above", params: { period: 14, threshold: exitRsi } },
              { indicator: "close_below_sma", params: { period: exitSmaPeriod } },
            ],
          }
        : {
            or: [
              {
                indicator: "rsi_below",
                params: { period: 14, threshold: 100 - exitRsi },
              },
              { indicator: "close_above_sma", params: { period: exitSmaPeriod } },
            ],
          };

    const config: BacktestConfig = {
      strategyVersionId: `demo-sma${entrySma}-rsi${exitRsi}`,
      entrySignalVersionId: `entry-${direction}-sma${entrySma}`,
      exitSignalVersionId: `exit-${direction}-rsi${exitRsi}`,
      datasetId: `synthetic-${activeSeries.symbol}`,
      datasetVersionId: `seed-${activeSeries.seed}`,
      datasetFingerprint: `synthetic-v1-${activeSeries.symbol}-${bars.length}`,
      symbol: activeSeries.symbol,
      from: bars[0]?.date ?? null,
      to: bars[bars.length - 1]?.date ?? null,
      timeframe: "daily",
      direction,
      contracts,
      startingEquity: def.startingEquity,
      slippage: { kind: "none" },
      commission: { kind: "flatPerContract", ratePerContract: commission },
      instrument: {
        symbol: activeSeries.symbol,
        pointValue: instrument.pointValue,
        tickSize: instrument.tickSize ?? 0.01,
        currency: instrument.currency,
        isStub: false,
      },
      executionAssumptions: { fillTiming: "nextBarOpen", intrabarFills: false },
      simulatedAccount: `sim-${persona.meta.id}`,
    };

    try {
      const bt = runBacktest(bars, entryCondition, exitCondition, config);

      const wfEval = evaluateWalkforward({
        sessionDates,
        bars,
        entryCondition,
        exitCondition,
        baseConfig: config,
        params: { trainSessions, testSessions, embargoSessions },
      });
      const wfReceipt = walkforwardReceipt({
        config: {
          strategyVersionId: config.strategyVersionId,
          entrySignalVersionId: config.entrySignalVersionId,
          exitSignalVersionId: config.exitSignalVersionId,
          datasetId: config.datasetId,
          datasetVersionId: config.datasetVersionId,
          datasetFingerprint: config.datasetFingerprint,
          symbol: config.symbol,
          from: config.from,
          to: config.to,
          direction: config.direction,
          contracts: config.contracts,
          startingEquity: config.startingEquity,
          commissionRatePerContract: commission,
          trainSessions,
          testSessions,
          embargoSessions,
          calendarExchange: "SYNTHETIC",
        },
        folds: wfEval.receiptFolds,
        calendarRange: {
          start: sessionDates[0] ?? "",
          end: sessionDates[sessionDates.length - 1] ?? "",
        },
      });

      const mc =
        bt.outputs.trades.length > 0
          ? runMonteCarlo({
              trades: bt.outputs.trades,
              baseConfig: config,
              entryCondition,
              exitCondition,
              bars,
              config: {
                backtestRunId: bt.receipt.configHash.slice(0, 16),
                seed: mcSeed || "deltabench-demo-v1",
                axes: {
                  order: { shuffles: mcRuns },
                  returns: { runs: mcRuns },
                  execution: { runs: Math.min(mcRuns, 150), tickBounds: 2 },
                  parameters: { steps: 2, stepSize: 3 },
                },
              },
            })
          : null;

      const firstOpen = bars[0]?.open ?? 1;
      const benchmark = bars.map((b) => ({
        ts: `${b.date}T00:00:00Z`,
        equity:
          def.startingEquity +
          (b.close - firstOpen) * instrument.pointValue * contracts,
      }));

      return { ok: true as const, bt, wfEval, wfReceipt, mc, benchmark };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Backtest error",
      };
    }
  }, [
    activeSeries,
    direction,
    entrySma,
    exitRsi,
    exitSmaPeriod,
    contracts,
    commission,
    trainSessions,
    testSessions,
    embargoSessions,
    mcRuns,
    mcSeed,
    runVersion,
    def.startingEquity,
    instrument.pointValue,
    instrument.tickSize,
    instrument.currency,
    persona.meta.id,
  ]);

  const currency = instrument.currency;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Backtest & Validation Lab
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Deterministic next-bar-open backtester, purged/embargoed walk-forward
            folds, and 4-axis Monte Carlo perturbation running live in your
            browser on synthetic EOD bars.
          </p>
        </div>
        <span className="rounded border border-warning/40 bg-warning/10 px-2.5 py-1 font-mono text-[11px] uppercase text-warning">
          Simulated · Synthetic Bars · Not Investment Advice
        </span>
      </div>

      {/* Presets + Controls */}
      <div className="space-y-3 rounded border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Presets:
            </span>
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setDirection(p.direction);
                  setEntrySma(p.entrySma);
                  setExitRsi(p.exitRsi);
                }}
                className="cursor-pointer rounded border border-border bg-surface-raised px-2.5 py-1 font-mono text-[11px] text-foreground hover:border-primary"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded border border-primary/30 bg-primary/5 px-3 py-2 font-mono text-xs text-foreground">
          {plainEnglishRule}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="space-y-1">
            <label htmlFor="bt-symbol" className="block text-xs text-muted-foreground">
              Synthetic Series
            </label>
            <select
              id="bt-symbol"
              name="bt-symbol"
              value={activeSeries.symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs"
            >
              {persona.bars.map((b) => (
                <option key={b.symbol} value={b.symbol}>
                  {b.symbol} ({b.bars.length}d)
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="bt-dir" className="block text-xs text-muted-foreground">
              Direction
            </label>
            <select
              id="bt-dir"
              name="bt-dir"
              value={direction}
              onChange={(e) => setDirection(e.target.value as "long" | "short")}
              className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs"
            >
              <option value="long">Long</option>
              <option value="short">Short</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="bt-sma" className="block text-xs text-muted-foreground">
              Entry SMA Period
            </label>
            <input
              id="bt-sma"
              name="bt-sma"
              type="number"
              min={4}
              max={60}
              value={entrySma}
              onChange={(e) =>
                setEntrySma(Math.max(4, Math.min(60, Number(e.target.value) || 10)))
              }
              className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="bt-rsi" className="block text-xs text-muted-foreground">
              Exit RSI Threshold
            </label>
            <input
              id="bt-rsi"
              name="bt-rsi"
              type="number"
              min={52}
              max={88}
              value={exitRsi}
              onChange={(e) =>
                setExitRsi(Math.max(52, Math.min(88, Number(e.target.value) || 68)))
              }
              className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="bt-qty" className="block text-xs text-muted-foreground">
              Size (Qty)
            </label>
            <input
              id="bt-qty"
              name="bt-qty"
              type="number"
              min={1}
              max={1000}
              value={contracts}
              onChange={(e) =>
                setContracts(
                  Math.max(1, Math.min(1000, Math.trunc(Number(e.target.value) || 1))),
                )
              }
              className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="bt-comm" className="block text-xs text-muted-foreground">
              Comm / Unit
            </label>
            <input
              id="bt-comm"
              name="bt-comm"
              type="number"
              min={0}
              step={0.25}
              value={commission}
              onChange={(e) =>
                setCommission(Math.max(0, Number(e.target.value) || 0))
              }
              className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-3">
          <div className="flex flex-wrap gap-3">
            <label htmlFor="wf-train" className="space-y-1 text-xs text-muted-foreground">
              <span className="block">WF Train (days)</span>
              <input
                id="wf-train"
                name="wf-train"
                type="number"
                min={60}
                max={180}
                value={trainSessions}
                onChange={(e) =>
                  setTrainSessions(
                    Math.max(60, Math.min(180, Number(e.target.value) || 120)),
                  )
                }
                className="w-24 rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
              />
            </label>
            <label htmlFor="wf-test" className="space-y-1 text-xs text-muted-foreground">
              <span className="block">WF Test (days)</span>
              <input
                id="wf-test"
                name="wf-test"
                type="number"
                min={20}
                max={80}
                value={testSessions}
                onChange={(e) =>
                  setTestSessions(
                    Math.max(20, Math.min(80, Number(e.target.value) || 40)),
                  )
                }
                className="w-24 rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
              />
            </label>
            <label htmlFor="wf-embargo" className="space-y-1 text-xs text-muted-foreground">
              <span className="block">Embargo Gap</span>
              <input
                id="wf-embargo"
                name="wf-embargo"
                type="number"
                min={0}
                max={10}
                value={embargoSessions}
                onChange={(e) =>
                  setEmbargoSessions(
                    Math.max(0, Math.min(10, Number(e.target.value) || 0)),
                  )
                }
                className="w-20 rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
              />
            </label>
            <label htmlFor="mc-runs" className="space-y-1 text-xs text-muted-foreground">
              <span className="block">MC Iterations</span>
              <input
                id="mc-runs"
                name="mc-runs"
                type="number"
                min={50}
                max={1000}
                step={50}
                value={mcRuns}
                onChange={(e) =>
                  setMcRuns(
                    Math.max(50, Math.min(1000, Number(e.target.value) || 250)),
                  )
                }
                className="w-24 rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
              />
            </label>
            <label htmlFor="mc-seed" className="space-y-1 text-xs text-muted-foreground">
              <span className="block">MC Seed</span>
              <input
                id="mc-seed"
                name="mc-seed"
                type="text"
                value={mcSeed}
                onChange={(e) => setMcSeed(e.target.value)}
                className="w-44 rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => setRunVersion((v) => v + 1)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
          >
            <Play className="h-3.5 w-3.5" />
            Run Backtest & Validation
          </button>
        </div>
      </div>

      {!results.ok ? (
        <div className="rounded border border-down/50 bg-down/10 p-4 text-sm text-down">
          {results.error}
        </div>
      ) : (
        <>
          {/* Simulated KPI Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded border border-border bg-card p-3">
              <div className="text-xs text-muted-foreground">Simulated Net P&L</div>
              <div
                className={`mt-1 font-mono text-base font-semibold tnum ${
                  results.bt.outputs.metrics.netPnl >= 0 ? "text-up" : "text-down"
                }`}
              >
                {fmtCurrency(results.bt.outputs.metrics.netPnl, currency, {
                  signed: true,
                })}
              </div>
            </div>
            <div className="rounded border border-border bg-card p-3">
              <div className="text-xs text-muted-foreground">Win Rate</div>
              <div className="mt-1 font-mono text-base font-semibold tnum">
                {results.bt.outputs.metrics.winRate === null
                  ? "—"
                  : `${(results.bt.outputs.metrics.winRate * 100).toFixed(1)}%`}
              </div>
            </div>
            <div className="rounded border border-border bg-card p-3">
              <div className="text-xs text-muted-foreground">Profit Factor</div>
              <div className="mt-1 font-mono text-base font-semibold tnum">
                {results.bt.outputs.metrics.profitFactor === null
                  ? "—"
                  : results.bt.outputs.metrics.profitFactor === Infinity
                    ? "∞"
                    : results.bt.outputs.metrics.profitFactor.toFixed(2)}
              </div>
            </div>
            <div className="rounded border border-border bg-card p-3">
              <div className="text-xs text-muted-foreground">Max Drawdown</div>
              <div className="mt-1 font-mono text-base font-semibold text-down tnum">
                -{fmtCurrency(results.bt.outputs.drawdown.maxDrawdownAbs, currency)}
              </div>
            </div>
            <div className="rounded border border-border bg-card p-3">
              <div className="text-xs text-muted-foreground">Market Exposure</div>
              <div className="mt-1 font-mono text-base font-semibold tnum">
                {(results.bt.outputs.exposure.fraction * 100).toFixed(1)}%
              </div>
            </div>
            <div className="rounded border border-border bg-card p-3">
              <div className="text-xs text-muted-foreground">Config Hash</div>
              <div className="mt-1 font-mono text-xs text-primary">
                {results.bt.receipt.configHash.slice(0, 14)}…
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {results.bt.outputs.trades.length} sim trades
              </div>
            </div>
          </div>

          {/* Equity Curve vs Buy & Hold + Underwater Drawdown */}
          <div className="rounded border border-border bg-card p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-primary" />
                <h2 className="text-base font-semibold">
                  Simulated Equity Curve vs Synthetic Buy-and-Hold (Dashed)
                </h2>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                nextBarOpen · no intrabar fills · engine v{results.bt.receipt.engineVersion}
              </span>
            </div>
            <EquityCurveChart
              equity={results.bt.outputs.equityCurve.map((pt) => ({
                ts: pt.ts,
                equity: pt.equity,
              }))}
              baseline={def.startingEquity}
              benchmark={results.benchmark}
              palette={palette}
              height={215}
              showUnderwater={true}
            />
          </div>

          {/* Monte Carlo Fan Chart + Parameter Sweep Stability */}
          {results.mc ? (
            <div className="space-y-4 rounded border border-border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  <h2 className="text-base font-semibold">
                    4-Axis Monte Carlo Robustness & Parameter Stability
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  seed &quot;{results.mc.receipt.seed}&quot; · receipt{" "}
                  {results.mc.receipt.configHash.slice(0, 12)}…
                </span>
              </div>

              <p className="rounded bg-surface-raised px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
                Honesty pin: {results.mc.receipt.noRecommendationSentence}
              </p>

              {/* Visual Shaded Fan Chart */}
              <MonteCarloFanChart
                trades={results.bt.outputs.trades}
                startingEquity={def.startingEquity}
                seed={mcSeed || "deltabench-demo-v1"}
                runs={mcRuns}
                currency={currency}
              />

              {/* 3 Distribution Summary Cards */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {results.mc.outputs.order ? (
                  <div className="rounded border border-border bg-surface-raised p-3">
                    <div className="font-mono text-xs font-semibold text-primary">
                      1. Trade-Order Shuffle ({mcRuns} paths)
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      Max drawdown distribution under random sequence
                    </div>
                    <dl className="mt-2 space-y-1 font-mono text-xs tnum">
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">p05 (best DD)</dt>
                        <dd>
                          {fmtCurrency(
                            results.mc.outputs.order.distribution.p05,
                            currency,
                          )}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">p50 (median DD)</dt>
                        <dd>
                          {fmtCurrency(
                            results.mc.outputs.order.distribution.p50,
                            currency,
                          )}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">p95 (tail DD)</dt>
                        <dd className="text-down">
                          {fmtCurrency(
                            results.mc.outputs.order.distribution.p95,
                            currency,
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : null}

                {results.mc.outputs.returns ? (
                  <div className="rounded border border-border bg-surface-raised p-3">
                    <div className="font-mono text-xs font-semibold text-primary">
                      2. Returns Bootstrap ({mcRuns} resamples)
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      Simulated Net P&L resampled with replacement
                    </div>
                    <dl className="mt-2 space-y-1 font-mono text-xs tnum">
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">p05 Net P&L</dt>
                        <dd
                          className={
                            results.mc.outputs.returns.distribution.p05 >= 0
                              ? "text-up"
                              : "text-down"
                          }
                        >
                          {fmtCurrency(
                            results.mc.outputs.returns.distribution.p05,
                            currency,
                            { signed: true },
                          )}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">p50 Net P&L</dt>
                        <dd
                          className={
                            results.mc.outputs.returns.distribution.p50 >= 0
                              ? "text-up"
                              : "text-down"
                          }
                        >
                          {fmtCurrency(
                            results.mc.outputs.returns.distribution.p50,
                            currency,
                            { signed: true },
                          )}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">p95 Net P&L</dt>
                        <dd
                          className={
                            results.mc.outputs.returns.distribution.p95 >= 0
                              ? "text-up"
                              : "text-down"
                          }
                        >
                          {fmtCurrency(
                            results.mc.outputs.returns.distribution.p95,
                            currency,
                            { signed: true },
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : null}

                {results.mc.outputs.execution ? (
                  <div className="rounded border border-border bg-surface-raised p-3">
                    <div className="font-mono text-xs font-semibold text-primary">
                      3. Execution Perturbation (±2 ticks)
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      Max drawdown with perturbed entry/exit fills
                    </div>
                    <dl className="mt-2 space-y-1 font-mono text-xs tnum">
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">p05 DD</dt>
                        <dd>
                          {fmtCurrency(
                            results.mc.outputs.execution.distribution.p05,
                            currency,
                          )}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">p50 DD</dt>
                        <dd>
                          {fmtCurrency(
                            results.mc.outputs.execution.distribution.p50,
                            currency,
                          )}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">p95 DD</dt>
                        <dd className="text-down">
                          {fmtCurrency(
                            results.mc.outputs.execution.distribution.p95,
                            currency,
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : null}
              </div>

              {/* Visual Adjacent Parameter Sweep Chart */}
              {results.mc.outputs.parameters ? (
                <ParamSweepChart
                  cells={results.mc.outputs.parameters.cells}
                  currency={currency}
                />
              ) : null}
            </div>
          ) : null}

          {/* Walk-Forward OOS Table */}
          <div className="rounded border border-border bg-card p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">
                Walk-Forward Folds (Purged / Embargoed OOS)
              </h2>
              <span className="font-mono text-[11px] text-muted-foreground">
                {results.wfEval.outputs.totals.embargoedSessionCount} embargoed sessions
                excluded · receipt {results.wfReceipt.configHash.slice(0, 12)}…
              </span>
            </div>
            <p className="mb-3 rounded bg-surface-raised px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
              Honesty pin: {results.wfReceipt.noFittingSentence}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-1.5 pr-3">Window</th>
                    <th className="py-1.5 pr-3">Date Range</th>
                    <th className="py-1.5 pr-3 text-right">Sessions</th>
                    <th className="py-1.5 pr-3 text-right">Embargoed</th>
                    <th className="py-1.5 pr-3 text-right">Trades</th>
                    <th className="py-1.5 pr-3 text-right">Win Rate</th>
                    <th className="py-1.5 text-right">Simulated Net P&L</th>
                  </tr>
                </thead>
                <tbody>
                  {results.wfEval.outputs.windows.map((w) => (
                    <tr
                      key={`${w.fold.role}-${w.fold.index}`}
                      className="border-t border-border font-mono"
                    >
                      <td className="py-1.5 pr-3 uppercase">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] ${
                            w.fold.role === "train"
                              ? "bg-primary/15 text-primary"
                              : "bg-surface-raised text-foreground"
                          }`}
                        >
                          {w.fold.role} #{w.fold.index + 1}
                        </span>
                      </td>
                      <td className="py-1.5 pr-3 text-muted-foreground">
                        {w.fold.startSession} → {w.fold.endSession}
                      </td>
                      <td className="py-1.5 pr-3 text-right tnum">
                        {w.fold.sessionCount}
                      </td>
                      <td className="py-1.5 pr-3 text-right text-warning tnum">
                        {w.fold.embargoedSessionDates.length}
                      </td>
                      <td className="py-1.5 pr-3 text-right tnum">
                        {w.tradeCount}
                      </td>
                      <td className="py-1.5 pr-3 text-right tnum">
                        {w.metrics?.winRate != null
                          ? `${(w.metrics.winRate * 100).toFixed(1)}%`
                          : "—"}
                      </td>
                      <td
                        className={`py-1.5 text-right font-semibold tnum ${
                          (w.metrics?.netPnl ?? 0) >= 0 ? "text-up" : "text-down"
                        }`}
                      >
                        {w.metrics
                          ? fmtCurrency(w.metrics.netPnl, currency, { signed: true })
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
