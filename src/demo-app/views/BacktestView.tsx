import { useMemo, useState } from "react";
import {
  Activity,
  CandlestickChart,
  CheckCircle2,
  FlaskConical,
  GitCompareArrows,
  Pin,
  PinOff,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  AlertTriangle,
} from "lucide-react";
import { runBacktest, type BacktestConfig } from "../../backtest/engine.js";
import {
  evaluateWalkforward,
  walkforwardReceipt,
} from "../../validation/walkforward.js";
import { runMonteCarlo } from "../../validation/montecarlo.js";
import type { Condition } from "../../signals/engine.js";
import { fmtCurrency } from "../format-money.js";
import { EquityCurveChart } from "../components/EquityCurveChart.js";
import { StrategyPriceChart } from "../components/StrategyPriceChart.js";
import { MonteCarloFanChart } from "../components/MonteCarloFanChart.js";
import { ParamSweepChart } from "../components/ParamSweepChart.js";
import { LearnCallout } from "../components/LearnCallout.js";
import type {
  BacktestBaselineSnapshot,
  BacktestDraft,
  ComputedPersonaState,
  PaletteId,
} from "../types.js";

type EntryRuleKind =
  | "close_above_sma"
  | "close_above_ema"
  | "rsi_below"
  | "new_high"
  | "close_below_sma";

type ExitRuleKind = "rsi_plus_sma" | "sma_trail" | "channel_stop";

type LabTab = "chart" | "walkforward" | "montecarlo";

const PRESETS: readonly {
  id: string;
  label: string;
  tagline: string;
  direction: "long" | "short";
  entryKind: EntryRuleKind;
  entryParam: number;
  exitKind: ExitRuleKind;
  exitParam: number;
}[] = [
  {
    id: "trend",
    label: "Trend Momentum",
    tagline: "Ride trends above 10-day SMA; exit into RSI strength",
    direction: "long",
    entryKind: "close_above_sma",
    entryParam: 10,
    exitKind: "rsi_plus_sma",
    exitParam: 68,
  },
  {
    id: "pullback",
    label: "Oversold Pullback",
    tagline: "Enter when RSI(14) dips below 40; exit on bounce",
    direction: "long",
    entryKind: "rsi_below",
    entryParam: 40,
    exitKind: "rsi_plus_sma",
    exitParam: 65,
  },
  {
    id: "breakout",
    label: "Channel Breakout",
    tagline: "Enter on 10-day rolling highs; trail with channel lows",
    direction: "long",
    entryKind: "new_high",
    entryParam: 10,
    exitKind: "channel_stop",
    exitParam: 7,
  },
  {
    id: "short-fade",
    label: "Downtrend Short",
    tagline: "Short below 12-day SMA; cover on oversold flush",
    direction: "short",
    entryKind: "close_below_sma",
    entryParam: 12,
    exitKind: "rsi_plus_sma",
    exitParam: 65,
  },
];

function entryParamMeta(kind: EntryRuleKind): {
  label: string;
  min: number;
  max: number;
  fallback: number;
  hint: string;
} {
  switch (kind) {
    case "close_above_sma":
      return {
        label: "SMA Period (days)",
        min: 4,
        max: 60,
        fallback: 10,
        hint: "Enters on next open when price closes above its rolling average.",
      };
    case "close_above_ema":
      return {
        label: "EMA Period (days)",
        min: 4,
        max: 60,
        fallback: 12,
        hint: "Exponential average reacts faster to recent price shifts.",
      };
    case "rsi_below":
      return {
        label: "RSI(14) Threshold",
        min: 20,
        max: 55,
        fallback: 40,
        hint: "Mean-reversion trigger when 14-day momentum dips oversold.",
      };
    case "new_high":
      return {
        label: "Breakout Lookback (days)",
        min: 5,
        max: 45,
        fallback: 10,
        hint: "Enters when price breaks above the highest high of the last N sessions.",
      };
    case "close_below_sma":
      return {
        label: "SMA Period (days)",
        min: 4,
        max: 60,
        fallback: 12,
        hint: "Triggers when price closes beneath its rolling average.",
      };
  }
}

function exitParamMeta(kind: ExitRuleKind): {
  label: string;
  min: number;
  max: number;
  fallback: number;
  hint: string;
} {
  switch (kind) {
    case "rsi_plus_sma":
      return {
        label: "RSI Target Threshold",
        min: 55,
        max: 85,
        fallback: 68,
        hint: "Exits on momentum stretch OR if price breaks the protective trend SMA.",
      };
    case "sma_trail":
      return {
        label: "Trailing SMA (days)",
        min: 5,
        max: 60,
        fallback: 16,
        hint: "Holds winners until price closes back across the trailing SMA.",
      };
    case "channel_stop":
      return {
        label: "Trailing Channel (days)",
        min: 3,
        max: 30,
        fallback: 7,
        hint: "Exits when price breaks the N-day opposite extreme (Donchian stop).",
      };
  }
}

export function BacktestView({
  persona,
  palette,
  learnMode,
  baseline,
  onBaselineChange,
  draft,
  onDraftChange,
}: {
  persona: ComputedPersonaState;
  palette: PaletteId;
  learnMode: boolean;
  baseline: BacktestBaselineSnapshot | null;
  onBaselineChange: (next: BacktestBaselineSnapshot | null) => void;
  draft?: Partial<BacktestDraft> | undefined;
  onDraftChange?: ((patch: Partial<BacktestDraft>) => void) | undefined;
}) {
  const def = persona.meta.defaultBacktest;
  const [localSymbol, setLocalSymbol] = useState(def.symbol);
  const [localDirection, setLocalDirection] = useState<"long" | "short">("long");
  const [localEntryKind, setLocalEntryKind] = useState<EntryRuleKind>("close_above_sma");
  const [localEntryParam, setLocalEntryParam] = useState(def.entryFastSma);
  const [localExitKind, setLocalExitKind] = useState<ExitRuleKind>("rsi_plus_sma");
  const [localExitParam, setLocalExitParam] = useState(def.exitRsi);
  const [localContracts, setLocalContracts] = useState(def.contracts);
  const [localCommission, setLocalCommission] = useState(def.commissionPerContract);

  const symbol = draft?.symbol ?? localSymbol;
  const direction = draft?.direction ?? localDirection;
  const entryKind = draft?.entryKind ?? localEntryKind;
  const entryParam = draft?.entryParam ?? localEntryParam;
  const exitKind = draft?.exitKind ?? localExitKind;
  const exitParam = draft?.exitParam ?? localExitParam;
  const contracts = draft?.contracts ?? localContracts;
  const commission = draft?.commission ?? localCommission;

  const setSymbol = (v: string) => {
    setLocalSymbol(v);
    onDraftChange?.({ symbol: v });
  };
  const setDirection = (v: "long" | "short") => {
    setLocalDirection(v);
    onDraftChange?.({ direction: v });
  };
  const setEntryKind = (v: EntryRuleKind) => {
    setLocalEntryKind(v);
    onDraftChange?.({ entryKind: v });
  };
  const setEntryParam = (v: number) => {
    setLocalEntryParam(v);
    onDraftChange?.({ entryParam: v });
  };
  const setExitKind = (v: ExitRuleKind) => {
    setLocalExitKind(v);
    onDraftChange?.({ exitKind: v });
  };
  const setExitParam = (v: number) => {
    setLocalExitParam(v);
    onDraftChange?.({ exitParam: v });
  };
  const setContracts = (v: number) => {
    setLocalContracts(v);
    onDraftChange?.({ contracts: v });
  };
  const setCommission = (v: number) => {
    setLocalCommission(v);
    onDraftChange?.({ commission: v });
  };
  const [trainSessions, setTrainSessions] = useState(120);
  const [testSessions, setTestSessions] = useState(40);
  const [embargoSessions, setEmbargoSessions] = useState(2);
  const [mcRuns, setMcRuns] = useState(250);
  const [mcSeed, setMcSeed] = useState("deltabench-demo-v1");
  const [activeTab, setActiveTab] = useState<LabTab>("chart");
  const [showFillMarkers, setShowFillMarkers] = useState<boolean>(true);

  const backtestMarkets = persona.bars.filter(
    (b) => persona.instruments.get(b.symbol)?.assetClass !== "option",
  );
  const activeSeries =
    persona.bars.find((b) => b.symbol === symbol) ?? persona.bars[0]!;
  const instrument = persona.instruments.get(activeSeries.symbol) ?? {
    symbol: activeSeries.symbol,
    pointValue: 1,
    tickSize: 0.01,
    currency: persona.meta.account.currency,
    isStub: false,
  };

  const entryMeta = entryParamMeta(entryKind);
  const exitMeta = exitParamMeta(exitKind);
  const chartSmaPeriod =
    entryKind === "close_above_sma" ||
    entryKind === "close_above_ema" ||
    entryKind === "close_below_sma"
      ? entryParam
      : exitKind === "sma_trail"
        ? exitParam
        : 20;

  const { entryCondition, exitCondition, plainEnglishRule, variantLabel } =
    useMemo(() => {
      let entry: Condition;
      let entryText: string;

      switch (entryKind) {
        case "close_above_sma":
          entry = { indicator: "close_above_sma", params: { period: entryParam } };
          entryText = `Close > ${entryParam}-day SMA`;
          break;
        case "close_above_ema":
          entry = { indicator: "close_above_ema", params: { period: entryParam } };
          entryText = `Close > ${entryParam}-day EMA`;
          break;
        case "rsi_below":
          entry = {
            indicator: "rsi_below",
            params: { period: 14, threshold: entryParam },
          };
          entryText = `RSI(14) < ${entryParam}`;
          break;
        case "new_high":
          entry = { indicator: "new_high", params: { lookback: entryParam } };
          entryText = `${entryParam}-day New High`;
          break;
        case "close_below_sma":
          entry = { indicator: "close_below_sma", params: { period: entryParam } };
          entryText = `Close < ${entryParam}-day SMA`;
          break;
      }

      const failSafeSma =
        entryKind === "close_above_sma" || entryKind === "close_below_sma"
          ? Math.max(5, Math.round(entryParam * 1.6))
          : 20;

      let exit: Condition;
      let exitText: string;

      if (exitKind === "rsi_plus_sma") {
        if (direction === "long") {
          exit = {
            or: [
              { indicator: "rsi_above", params: { period: 14, threshold: exitParam } },
              { indicator: "close_below_sma", params: { period: failSafeSma } },
            ],
          };
          exitText = `RSI(14) > ${exitParam} OR Close < ${failSafeSma}d SMA`;
        } else {
          exit = {
            or: [
              {
                indicator: "rsi_below",
                params: { period: 14, threshold: 100 - exitParam },
              },
              { indicator: "close_above_sma", params: { period: failSafeSma } },
            ],
          };
          exitText = `RSI(14) < ${100 - exitParam} OR Close > ${failSafeSma}d SMA`;
        }
      } else if (exitKind === "sma_trail") {
        exit =
          direction === "long"
            ? { indicator: "close_below_sma", params: { period: exitParam } }
            : { indicator: "close_above_sma", params: { period: exitParam } };
        exitText =
          direction === "long"
            ? `Close < ${exitParam}-day SMA`
            : `Close > ${exitParam}-day SMA`;
      } else {
        exit =
          direction === "long"
            ? { indicator: "new_low", params: { lookback: exitParam } }
            : { indicator: "new_high", params: { lookback: exitParam } };
        exitText =
          direction === "long"
            ? `${exitParam}-day New Low`
            : `${exitParam}-day New High`;
      }

      const rule = `Enter ${direction.toUpperCase()} on next bar open when ${entryText} · Exit when ${exitText}`;
      const label = `${activeSeries.symbol} ${direction.toUpperCase()} · ${entryText}`;
      return {
        entryCondition: entry,
        exitCondition: exit,
        plainEnglishRule: rule,
        variantLabel: label,
      };
    }, [activeSeries.symbol, direction, entryKind, entryParam, exitKind, exitParam]);

  const results = useMemo(() => {
    const bars = activeSeries.bars;
    const sessionDates = bars.map((b) => b.date);

    const config: BacktestConfig = {
      strategyVersionId: `lab-${entryKind}-${entryParam}-${exitKind}-${exitParam}`,
      entrySignalVersionId: `entry-${direction}-${entryKind}-${entryParam}`,
      exitSignalVersionId: `exit-${direction}-${exitKind}-${exitParam}`,
      datasetId: `synthetic-${activeSeries.symbol}`,
      datasetVersionId: `seed-${activeSeries.seed}`,
      datasetFingerprint: `synthetic-v2-${activeSeries.symbol}-${bars.length}`,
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

      const stepSize =
        entryKind === "rsi_below"
          ? 4
          : Math.max(1, Math.min(3, Math.floor(entryParam / 3)));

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
                  parameters: { steps: 2, stepSize },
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
    entryKind,
    entryParam,
    exitKind,
    exitParam,
    entryCondition,
    exitCondition,
    contracts,
    commission,
    trainSessions,
    testSessions,
    embargoSessions,
    mcRuns,
    mcSeed,
    def.startingEquity,
    instrument.pointValue,
    instrument.tickSize,
    instrument.currency,
    persona.meta.id,
  ]);

  const currency = instrument.currency;

  function applyPreset(preset: (typeof PRESETS)[number]) {
    setDirection(preset.direction);
    setEntryKind(preset.entryKind);
    setEntryParam(preset.entryParam);
    setExitKind(preset.exitKind);
    setExitParam(preset.exitParam);
  }

  function pinCurrentAsBaseline() {
    if (!results.ok) return;
    onBaselineChange({
      label: variantLabel,
      netPnl: results.bt.outputs.metrics.netPnl,
      winRate: results.bt.outputs.metrics.winRate,
      profitFactor: results.bt.outputs.metrics.profitFactor,
      maxDrawdownAbs: results.bt.outputs.drawdown.maxDrawdownAbs,
      tradeCount: results.bt.outputs.trades.length,
    });
  }

  // Mechanical Readiness Checks (pure facts, no advice)
  const readiness = useMemo(() => {
    if (!results.ok) return null;
    const n = results.bt.outputs.trades.length;
    const sampleTone = n >= 30 ? "ok" : n >= 10 ? "warn" : "low";
    const sampleLabel =
      n >= 30 ? `${n} trades (≥30)` : n >= 10 ? `${n} trades (low N)` : `${n} trades (too few)`;

    const testWindows = results.wfEval.outputs.windows.filter(
      (w) => w.fold.role === "test" && w.metrics !== null,
    );
    const posTest = testWindows.filter((w) => (w.metrics?.netPnl ?? 0) > 0).length;
    const wfTone =
      testWindows.length === 0
        ? "low"
        : posTest >= Math.ceil(testWindows.length * 0.6)
          ? "ok"
          : posTest > 0
            ? "warn"
            : "low";
    const wfLabel =
      testWindows.length === 0
        ? "No OOS folds"
        : `${posTest} / ${testWindows.length} OOS folds > 0`;

    const sweepCells = results.mc?.outputs.parameters?.cells.filter((c) => c.ran) ?? [];
    const posCells = sweepCells.filter((c) => (c.netPnl ?? 0) > 0).length;
    const stabTone =
      sweepCells.length === 0
        ? "low"
        : posCells >= Math.ceil(sweepCells.length * 0.7)
          ? "ok"
          : posCells >= Math.ceil(sweepCells.length * 0.4)
            ? "warn"
            : "low";
    const stabLabel =
      sweepCells.length === 0
        ? "No sweep"
        : `${posCells} / ${sweepCells.length} nearby values > 0`;

    const p95Dd = results.mc?.outputs.order?.distribution.p95 ?? null;
    const p95Pct =
      p95Dd !== null && def.startingEquity > 0
        ? (p95Dd / def.startingEquity) * 100
        : null;
    const tailTone =
      p95Pct === null ? "low" : p95Pct <= 10 ? "ok" : p95Pct <= 25 ? "warn" : "low";
    const tailLabel =
      p95Dd === null
        ? "No MC data"
        : `-${fmtCurrency(p95Dd, currency)} (${(p95Pct ?? 0).toFixed(1)}%)`;

    return [
      { title: "Sample Size", value: sampleLabel, tone: sampleTone },
      { title: "Out-of-Sample Folds", value: wfLabel, tone: wfTone },
      { title: "Parameter Stability", value: stabLabel, tone: stabTone },
      { title: "Worst 5% Drawdown (MC)", value: tailLabel, tone: tailTone },
    ] as const;
  }, [results, def.startingEquity, currency]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Strategy Lab
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Build entry and exit rules visually, inspect exact entries on price
            candles, compare variants, and stress-test with walk-forward and
            Monte Carlo.
          </p>
        </div>
        <span className="rounded border border-warning/40 bg-warning/10 px-2.5 py-1 font-mono text-[11px] uppercase text-warning">
          Simulated · Synthetic EOD Bars · Not Investment Advice
        </span>
      </div>

      {/* 2-Pane Interactive Workbench */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        {/* LEFT RAIL: Guided Step-by-Step Rule Builder */}
        <aside className="w-full shrink-0 space-y-3 rounded border border-border bg-card p-4 lg:sticky lg:top-14 lg:w-80">
          {/* Step 1: Market & Presets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
                1. Market &amp; Preset
              </span>
              <Sparkles className="h-3.5 w-3.5 text-primary" />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label htmlFor="bt-symbol" className="block text-[11px] text-muted-foreground">
                  Market
                </label>
                <select
                  id="bt-symbol"
                  name="bt-symbol"
                  value={activeSeries.symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  className="w-full rounded border border-input bg-background px-2 py-1 font-mono text-xs"
                >
                  {backtestMarkets.map((b) => (
                    <option key={b.symbol} value={b.symbol}>
                      {b.symbol} ({b.bars.length}d)
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="bt-dir" className="block text-[11px] text-muted-foreground">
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
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {PRESETS.map((p) => {
                const active =
                  direction === p.direction &&
                  entryKind === p.entryKind &&
                  entryParam === p.entryParam &&
                  exitKind === p.exitKind &&
                  exitParam === p.exitParam;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p)}
                    title={p.tagline}
                    className={`cursor-pointer rounded border px-2 py-1.5 text-left transition-colors ${
                      active
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-surface-raised text-foreground hover:border-muted-foreground"
                    }`}
                  >
                    <div className="font-mono text-[11px] font-semibold">
                      {p.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Entry Condition */}
          <div className="space-y-2 border-t border-border pt-3">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
              2. Entry Trigger
            </div>
            <label htmlFor="bt-entry-kind" className="sr-only">
              Entry condition indicator
            </label>
            <select
              id="bt-entry-kind"
              value={entryKind}
              onChange={(e) => {
                const next = e.target.value as EntryRuleKind;
                setEntryKind(next);
                setEntryParam(entryParamMeta(next).fallback);
                if (next === "close_below_sma") setDirection("short");
                else if (direction === "short") setDirection("long");
              }}
              className="w-full rounded border border-input bg-background px-2 py-1.5 font-mono text-xs"
            >
              <option value="close_above_sma">Close Above SMA (Trend)</option>
              <option value="close_above_ema">Close Above EMA (Fast Trend)</option>
              <option value="rsi_below">RSI(14) Oversold Pullback</option>
              <option value="new_high">N-Day Channel Breakout High</option>
              <option value="close_below_sma">Close Below SMA (Short Trend)</option>
            </select>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <label htmlFor="bt-entry-param" className="text-muted-foreground">
                  {entryMeta.label}
                </label>
                <span className="font-mono font-semibold text-foreground tnum">
                  {entryParam}
                </span>
              </div>
              <input
                id="bt-entry-param"
                type="range"
                min={entryMeta.min}
                max={entryMeta.max}
                value={entryParam}
                onChange={(e) => setEntryParam(Number(e.target.value))}
                className="w-full accent-primary"
              />
              <p className="text-[11px] leading-snug text-muted-foreground">
                {entryMeta.hint}
              </p>
            </div>
          </div>

          {/* Step 3: Exit Condition */}
          <div className="space-y-2 border-t border-border pt-3">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
              3. Exit Rule
            </div>
            <label htmlFor="bt-exit-kind" className="sr-only">
              Exit rule indicator
            </label>
            <select
              id="bt-exit-kind"
              value={exitKind}
              onChange={(e) => {
                const next = e.target.value as ExitRuleKind;
                setExitKind(next);
                setExitParam(exitParamMeta(next).fallback);
              }}
              className="w-full rounded border border-input bg-background px-2 py-1.5 font-mono text-xs"
            >
              <option value="rsi_plus_sma">RSI Target + Trend SMA Stop</option>
              <option value="sma_trail">Pure Trailing SMA Cross</option>
              <option value="channel_stop">N-Day Trailing Channel Stop</option>
            </select>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <label htmlFor="bt-exit-param" className="text-muted-foreground">
                  {exitMeta.label}
                </label>
                <span className="font-mono font-semibold text-foreground tnum">
                  {exitParam}
                </span>
              </div>
              <input
                id="bt-exit-param"
                type="range"
                min={exitMeta.min}
                max={exitMeta.max}
                value={exitParam}
                onChange={(e) => setExitParam(Number(e.target.value))}
                className="w-full accent-primary"
              />
              <p className="text-[11px] leading-snug text-muted-foreground">
                {exitMeta.hint}
              </p>
            </div>
          </div>

          {/* Step 4: Sizing & Validation */}
          <div className="space-y-2 border-t border-border pt-3">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
              4. Sizing &amp; Validation
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label htmlFor="bt-qty" className="block text-[11px] text-muted-foreground">
                  Size (Qty)
                </label>
                <input
                  id="bt-qty"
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
                <label htmlFor="bt-comm" className="block text-[11px] text-muted-foreground">
                  Comm / Unit
                </label>
                <input
                  id="bt-comm"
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

            <details className="rounded border border-border bg-surface-raised p-2 text-xs">
              <summary className="flex cursor-pointer items-center gap-1.5 font-mono text-[11px] text-muted-foreground hover:text-foreground">
                <SlidersHorizontal className="h-3 w-3" />
                Walk-Forward &amp; Monte Carlo Settings
              </summary>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <label htmlFor="wf-train" className="space-y-0.5 text-[10px] text-muted-foreground">
                  <span className="block">WF Train (d)</span>
                  <input
                    id="wf-train"
                    type="number"
                    min={60}
                    max={180}
                    value={trainSessions}
                    onChange={(e) =>
                      setTrainSessions(
                        Math.max(60, Math.min(180, Number(e.target.value) || 120)),
                      )
                    }
                    className="w-full rounded border border-input bg-background px-1.5 py-0.5 font-mono text-xs text-foreground"
                  />
                </label>
                <label htmlFor="wf-test" className="space-y-0.5 text-[10px] text-muted-foreground">
                  <span className="block">WF Test (d)</span>
                  <input
                    id="wf-test"
                    type="number"
                    min={20}
                    max={80}
                    value={testSessions}
                    onChange={(e) =>
                      setTestSessions(
                        Math.max(20, Math.min(80, Number(e.target.value) || 40)),
                      )
                    }
                    className="w-full rounded border border-input bg-background px-1.5 py-0.5 font-mono text-xs text-foreground"
                  />
                </label>
                <label htmlFor="wf-embargo" className="space-y-0.5 text-[10px] text-muted-foreground">
                  <span className="block">Embargo (d)</span>
                  <input
                    id="wf-embargo"
                    type="number"
                    min={0}
                    max={10}
                    value={embargoSessions}
                    onChange={(e) =>
                      setEmbargoSessions(
                        Math.max(0, Math.min(10, Number(e.target.value) || 0)),
                      )
                    }
                    className="w-full rounded border border-input bg-background px-1.5 py-0.5 font-mono text-xs text-foreground"
                  />
                </label>
                <label htmlFor="mc-runs" className="space-y-0.5 text-[10px] text-muted-foreground">
                  <span className="block">MC Paths</span>
                  <input
                    id="mc-runs"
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
                    className="w-full rounded border border-input bg-background px-1.5 py-0.5 font-mono text-xs text-foreground"
                  />
                </label>
                <label htmlFor="mc-seed" className="col-span-2 space-y-0.5 text-[10px] text-muted-foreground">
                  <span className="block">Deterministic Seed</span>
                  <input
                    id="mc-seed"
                    type="text"
                    value={mcSeed}
                    onChange={(e) => setMcSeed(e.target.value)}
                    className="w-full rounded border border-input bg-background px-1.5 py-0.5 font-mono text-xs text-foreground"
                  />
                </label>
              </div>
            </details>
          </div>

          {/* Pin Baseline & Compare Action */}
          <div className="flex gap-2 border-t border-border pt-3">
            <button
              type="button"
              onClick={pinCurrentAsBaseline}
              disabled={!results.ok}
              className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded bg-primary px-3 py-1.5 font-mono text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              <Pin className="h-3.5 w-3.5" />
              {baseline ? "Update Baseline" : "Pin Baseline"}
            </button>
            {baseline ? (
              <button
                type="button"
                onClick={() => onBaselineChange(null)}
                title="Clear pinned baseline"
                aria-label="Clear pinned baseline"
                className="inline-flex cursor-pointer items-center justify-center rounded border border-border bg-surface-raised px-2.5 py-1.5 text-muted-foreground hover:text-foreground"
              >
                <PinOff className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </aside>

        {/* RIGHT CANVAS: Interactive Chart, Diagnostics & Validation Tabs */}
        <div className="min-w-0 flex-1 space-y-4">
          {/* Plain-English Rule Summary */}
          <div className="rounded border border-primary/30 bg-primary/5 px-3.5 py-2.5 font-mono text-xs text-foreground">
            <span className="mr-2 rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
              Active Rule
            </span>
            {plainEnglishRule}
          </div>

          <LearnCallout
            show={learnMode}
            title="How to use Strategy Lab without fooling yourself"
            body="Start with a preset, click 'Pin Baseline', then adjust one rule at a time to see how entries shift on the candlestick chart. Never judge an idea by net profit alone — check the 4 readiness diagnostics below: enough trades (N≥30), out-of-sample consistency, a stable parameter plateau, and tail drawdown you could actually sit through."
          />

          {!results.ok ? (
            <div className="rounded border border-down/50 bg-down/10 p-4 text-sm text-down">
              {results.error}
            </div>
          ) : (
            <>
              {/* Pinned Baseline vs Current Variant Comparison Strip */}
              {baseline ? (
                <div className="rounded border border-primary/40 bg-card p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-primary">
                      <GitCompareArrows className="h-4 w-4" />
                      Comparing vs. Pinned Baseline:{" "}
                      <span className="font-mono text-foreground">
                        {baseline.label}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      Delta = Current − Baseline
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4 font-mono text-xs tnum">
                    {(() => {
                      const pnlDiff =
                        results.bt.outputs.metrics.netPnl - baseline.netPnl;
                      const wrDiff =
                        results.bt.outputs.metrics.winRate !== null &&
                        baseline.winRate !== null
                          ? (results.bt.outputs.metrics.winRate - baseline.winRate) * 100
                          : null;
                      const ddDiff =
                        results.bt.outputs.drawdown.maxDrawdownAbs -
                        baseline.maxDrawdownAbs;
                      const tradeDiff =
                        results.bt.outputs.trades.length - baseline.tradeCount;
                      return (
                        <>
                          <div className="rounded bg-surface-raised px-2.5 py-1.5">
                            <div className="text-[10px] text-muted-foreground">Net P&amp;L Δ</div>
                            <div className={pnlDiff >= 0 ? "text-up font-semibold" : "text-down font-semibold"}>
                              {fmtCurrency(pnlDiff, currency, { signed: true })}
                            </div>
                          </div>
                          <div className="rounded bg-surface-raised px-2.5 py-1.5">
                            <div className="text-[10px] text-muted-foreground">Win Rate Δ</div>
                            <div className={(wrDiff ?? 0) >= 0 ? "text-up font-semibold" : "text-down font-semibold"}>
                              {wrDiff === null ? "—" : `${wrDiff >= 0 ? "+" : ""}${wrDiff.toFixed(1)}pp`}
                            </div>
                          </div>
                          <div className="rounded bg-surface-raised px-2.5 py-1.5">
                            <div className="text-[10px] text-muted-foreground">Max DD Δ</div>
                            <div className={ddDiff <= 0 ? "text-up font-semibold" : "text-down font-semibold"}>
                              {fmtCurrency(ddDiff, currency, { signed: true })}
                            </div>
                          </div>
                          <div className="rounded bg-surface-raised px-2.5 py-1.5">
                            <div className="text-[10px] text-muted-foreground">Trades Δ</div>
                            <div className="font-semibold text-foreground">
                              {tradeDiff >= 0 ? `+${tradeDiff}` : tradeDiff} ({results.bt.outputs.trades.length})
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              ) : null}

              {/* 4-Check Mechanical Readiness Strip */}
              {readiness ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {readiness.map((chk) => (
                    <div
                      key={chk.title}
                      className={`rounded border px-3 py-2 ${
                        chk.tone === "ok"
                          ? "border-up/35 bg-up/5"
                          : chk.tone === "warn"
                            ? "border-warning/35 bg-warning/5"
                            : "border-down/35 bg-down/5"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
                        <span>{chk.title}</span>
                        {chk.tone === "ok" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-up" />
                        ) : (
                          <AlertTriangle
                            className={`h-3.5 w-3.5 ${
                              chk.tone === "warn" ? "text-warning" : "text-down"
                            }`}
                          />
                        )}
                      </div>
                      <div className="mt-1 font-mono text-xs font-semibold text-foreground tnum">
                        {chk.value}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* KPI Strip */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
                <div className="rounded border border-border bg-card p-3">
                  <div className="text-[11px] text-muted-foreground">Simulated Net P&amp;L</div>
                  <div
                    className={`mt-1 truncate font-mono text-sm font-semibold tnum ${
                      results.bt.outputs.metrics.netPnl >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {fmtCurrency(results.bt.outputs.metrics.netPnl, currency, {
                      signed: true,
                    })}
                  </div>
                </div>
                <div className="rounded border border-border bg-card p-3">
                  <div className="text-[11px] text-muted-foreground">Win Rate</div>
                  <div className="mt-1 font-mono text-base font-semibold tnum">
                    {results.bt.outputs.metrics.winRate === null
                      ? "—"
                      : `${(results.bt.outputs.metrics.winRate * 100).toFixed(1)}%`}
                  </div>
                </div>
                <div className="rounded border border-border bg-card p-3">
                  <div className="text-[11px] text-muted-foreground">Profit Factor</div>
                  <div className="mt-1 font-mono text-base font-semibold tnum">
                    {results.bt.outputs.metrics.profitFactor === null
                      ? "—"
                      : results.bt.outputs.metrics.profitFactor === Infinity
                        ? "∞"
                        : results.bt.outputs.metrics.profitFactor.toFixed(2)}
                  </div>
                </div>
                <div className="rounded border border-border bg-card p-3">
                  <div className="text-[11px] text-muted-foreground">Max Drawdown</div>
                  <div className="mt-1 truncate font-mono text-sm font-semibold text-down tnum">
                    -{fmtCurrency(results.bt.outputs.drawdown.maxDrawdownAbs, currency)}
                  </div>
                </div>
                <div className="rounded border border-border bg-card p-3">
                  <div className="text-[11px] text-muted-foreground">Exposure</div>
                  <div className="mt-1 font-mono text-base font-semibold tnum">
                    {(results.bt.outputs.exposure.fraction * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="rounded border border-border bg-card p-3">
                  <div className="text-[11px] text-muted-foreground">Trades / Hash</div>
                  <div className="mt-1 font-mono text-sm font-semibold tnum">
                    {results.bt.outputs.trades.length} trades
                  </div>
                  <div className="font-mono text-[10px] text-primary">
                    {results.bt.receipt.configHash.slice(0, 10)}…
                  </div>
                </div>
              </div>

              {/* Sub-Tab Selector */}
              <div className="flex flex-wrap gap-1.5 border-b border-border pb-2">
                {[
                  {
                    id: "chart" as const,
                    label: "Price Chart & Trades",
                    icon: CandlestickChart,
                  },
                  {
                    id: "walkforward" as const,
                    label: `Walk-Forward OOS (${results.wfEval.outputs.windows.length})`,
                    icon: TrendingUp,
                  },
                  {
                    id: "montecarlo" as const,
                    label: "Monte Carlo & Stability",
                    icon: ShieldCheck,
                  },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs transition-colors ${
                        active
                          ? "bg-primary text-primary-foreground font-medium"
                          : "border border-border bg-card text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: Price Candlesticks + Equity Curve + Simulated Trade Log */}
              {activeTab === "chart" ? (
                <div className="space-y-4">
                  <div className="rounded border border-border bg-card p-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CandlestickChart className="h-4 w-4 text-primary" aria-hidden="true" />
                        <h2 className="text-sm font-semibold">
                          {activeSeries.symbol} Daily Candles + {chartSmaPeriod}d SMA &amp; Signal Fills
                        </h2>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-muted-foreground">
                        <span>
                          <strong className="text-up">▲ Entry</strong> ·{" "}
                          <strong className="text-down">● Exit</strong> ·{" "}
                          <strong className="text-primary">— {chartSmaPeriod}d SMA</strong> ·{" "}
                          {results.bt.outputs.fills.length} fills
                        </span>
                        <label className="inline-flex cursor-pointer items-center gap-1 text-foreground">
                          <input
                            type="checkbox"
                            checked={showFillMarkers}
                            onChange={(e) => setShowFillMarkers(e.target.checked)}
                            className="accent-primary"
                          />
                          <span>Markers</span>
                        </label>
                      </div>
                    </div>
                    <StrategyPriceChart
                      bars={activeSeries.bars}
                      fills={results.bt.outputs.fills}
                      smaPeriod={chartSmaPeriod}
                      direction={direction}
                      palette={palette}
                      showMarkers={showFillMarkers}
                      precision={(instrument.tickSize ?? 0.01) < 0.01 ? 4 : 2}
                      height={275}
                    />
                  </div>

                  <div className="rounded border border-border bg-card p-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FlaskConical className="h-4 w-4 text-primary" />
                        <h2 className="text-sm font-semibold">
                          Simulated Equity Curve vs Buy-and-Hold (Dashed)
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
                      height={200}
                      showUnderwater={true}
                    />
                  </div>

                  {/* Simulated Trade Log */}
                  <div className="rounded border border-border bg-card p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Activity className="h-4 w-4 text-primary" />
                        <h2 className="text-sm font-semibold">
                          Simulated Trade Log ({results.bt.outputs.trades.length})
                        </h2>
                      </div>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        Includes {fmtCurrency(commission, currency)}/unit commission
                      </span>
                    </div>
                    {results.bt.outputs.trades.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No round-trip trades triggered under these rules. Try adjusting the entry trigger or lookback period.
                      </p>
                    ) : (
                      <div
                        tabIndex={0}
                        role="region"
                        aria-label="Simulated trades"
                        className="max-h-64 overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 border-b border-border bg-card text-muted-foreground">
                            <tr>
                              <th className="py-1.5 pr-3">#</th>
                              <th className="py-1.5 pr-3">Entry → Exit</th>
                              <th className="py-1.5 pr-3">Dir</th>
                              <th className="py-1.5 pr-3 text-right">Entry Px</th>
                              <th className="py-1.5 pr-3 text-right">Exit Px</th>
                              <th className="py-1.5 text-right">Sim Net P&amp;L</th>
                            </tr>
                          </thead>
                          <tbody>
                            {results.bt.outputs.trades.map((t, idx) => (
                              <tr
                                key={t.id}
                                className="border-t border-border font-mono text-[11px]"
                              >
                                <td className="py-1.5 pr-3 text-muted-foreground">
                                  {idx + 1}
                                </td>
                                <td className="py-1.5 pr-3 text-muted-foreground">
                                  {t.entryTs.slice(0, 10)} →{" "}
                                  {t.exitTs.slice(0, 10)}
                                </td>
                                <td className="py-1.5 pr-3 uppercase">{t.direction}</td>
                                <td className="py-1.5 pr-3 text-right tnum">
                                  {t.entryPrice.toFixed(2)}
                                </td>
                                <td className="py-1.5 pr-3 text-right tnum">
                                  {t.exitPrice.toFixed(2)}
                                </td>
                                <td
                                  className={`py-1.5 text-right font-semibold tnum ${
                                    t.netPnl >= 0 ? "text-up" : "text-down"
                                  }`}
                                >
                                  {fmtCurrency(t.netPnl, currency, { signed: true })}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              ) : activeTab === "walkforward" ? (
                /* TAB 2: Walk-Forward OOS */
                <div className="space-y-3 rounded border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold">
                      Walk-Forward Folds (Purged / Embargoed OOS)
                    </h2>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {results.wfEval.outputs.totals.embargoedSessionCount} embargoed
                      sessions excluded · receipt{" "}
                      {results.wfReceipt.configHash.slice(0, 12)}…
                    </span>
                  </div>

                  <LearnCallout
                    show={learnMode}
                    title="Why Walk-Forward matters"
                    body="A backtest on one block of history can look great by luck. Walk-forward slices the timeline into rolling Train and unseen Test windows separated by an embargo gap so open trades don't leak across windows."
                  />

                  <p className="rounded bg-surface-raised px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
                    {results.wfReceipt.noFittingSentence}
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
                          <th className="py-1.5 text-right">Simulated Net P&amp;L</th>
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
                              {w.metrics ? w.metrics.count : 0}
                            </td>
                            <td className="py-1.5 pr-3 text-right tnum">
                              {!w.metrics || w.metrics.winRate === null
                                ? "—"
                                : `${(w.metrics.winRate * 100).toFixed(1)}%`}
                            </td>
                            <td
                              className={`py-1.5 text-right font-medium tnum ${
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
              ) : (
                /* TAB 3: Monte Carlo & Parameter Stability */
                <div className="space-y-4 rounded border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      <h2 className="text-base font-semibold">
                        4-Axis Monte Carlo Robustness &amp; Parameter Stability
                      </h2>
                    </div>
                    {results.mc ? (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        seed &quot;{results.mc.receipt.seed}&quot; · receipt{" "}
                        {results.mc.receipt.configHash.slice(0, 12)}…
                      </span>
                    ) : null}
                  </div>

                  <LearnCallout
                    show={learnMode}
                    title="Reading Monte Carlo & Parameter Plateaus"
                    body="Shuffling the order of your trades shows how bad a losing streak could get purely from bad timing (p95 Tail Drawdown). Meanwhile, the parameter sweep checks nearby settings: if changing a setting by ±3 flips profit into a big loss, the original number was fragile."
                  />

                  {!results.mc ? (
                    <p className="text-xs text-muted-foreground">
                      At least 1 simulated trade is required to run Monte Carlo perturbations.
                    </p>
                  ) : (
                    <>
                      <p className="rounded bg-surface-raised px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
                        {results.mc.receipt.noRecommendationSentence}
                      </p>

                      <MonteCarloFanChart
                        trades={results.bt.outputs.trades}
                        startingEquity={def.startingEquity}
                        seed={mcSeed || "deltabench-demo-v1"}
                        runs={mcRuns}
                        currency={currency}
                      />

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
                              Simulated Net P&amp;L resampled with replacement
                            </div>
                            <dl className="mt-2 space-y-1 font-mono text-xs tnum">
                              <div className="flex justify-between">
                                <dt className="text-muted-foreground">p05 Net P&amp;L</dt>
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
                                <dt className="text-muted-foreground">p50 Net P&amp;L</dt>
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
                                <dt className="text-muted-foreground">p95 Net P&amp;L</dt>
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

                      {results.mc.outputs.parameters ? (
                        <ParamSweepChart
                          cells={results.mc.outputs.parameters.cells}
                          currency={currency}
                        />
                      ) : null}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
