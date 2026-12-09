/**
 * Deterministic backtester engine (v0.3 slice-05, master direction §14):
 * an immutable-config BacktestRun whose simulated FILLS flow through
 * the EXISTING FIFO matcher (src/domain/matcher) so backtest metrics
 * and live journal metrics are the SAME math — the one-metrics-truth
 * law. Outputs are the canonical catalog (src/metrics): trades, fills,
 * metrics, equity curve, drawdown, exposure — all receipt-bearing,
 * and every P&L number is SIMULATED (direction 39/56: labeled
 * simulated wherever it renders; this engine stamps `simulated: true`
 * on its outputs and the receipt echoes it).
 *
 * EXECUTION SEMANTICS (planner ruling 2026-10-02, first pass): single
 * instrument, single position, bar-boundary execution only (no
 * intrabar fills), flat-per-contract commissions, next-bar-open
 * fills. Everything that could be silently assumed lives IN the
 * config and is echoed IN the receipt; unsupported semantics are
 * EXPLICIT ERRORS, never approximated (§47 absolute).
 *
 * A run is a pure function of (bars, entry condition, exit condition,
 * config): the same config produces byte-identical outputs (the
 * determinism proof). There are no stochastic models in this engine
 * version, so there is no random seed to record — the receipt says so
 * explicitly rather than leaving the field silently absent.
 */
import { createHash } from "node:crypto";
import { derivePositions, type MatchResult } from "../domain/matcher.js";
import type { Fill, Instrument } from "../domain/types.js";
import {
  computeStats,
  drawdownStats,
  realizedEquityCurve,
  type DrawdownStats,
  type EquityPoint,
  type StatSet,
} from "../metrics/catalog.js";
import { evaluateCondition, type Bar, type Condition } from "../signals/engine.js";

/** The engine version stamped on receipts — bump when output
 * semantics change so historical runs stay explainable. */
export const BACKTEST_ENGINE_VERSION = "1.0.0";

/** The only supported timeframe in this engine version (the
 * engine-loaded datasets are daily OHLCV; anything else is an
 * explicit error, never a resample). */
export const SUPPORTED_TIMEFRAMES = ["daily"] as const;
export type Timeframe = (typeof SUPPORTED_TIMEFRAMES)[number];

/** First-pass slippage model: none. Fills occur at the bar's open
 * price exactly. Any other model is an explicit error. */
export interface SlippageModel {
  kind: "none";
}

/** First-pass commission model (planner ruling): flat per contract,
 * rate from the run config (the instrument registry carries the
 * contract model — point value, tick size — but no commission
 * field; the rate is a config input, not an assumption). */
export interface CommissionModel {
  kind: "flatPerContract";
  ratePerContract: number;
}

/** First-pass execution assumptions: decisions are made on a bar's
 * close and fill at the NEXT bar's open. Intrabar fills are not
 * supported — requesting them is an explicit error. */
export interface ExecutionAssumptions {
  fillTiming: "nextBarOpen";
  intrabarFills: false;
}

/** The instrument snapshot frozen INTO the config at run creation —
 * futures semantics (point value, tick size) ride this shipped
 * instrument model, exactly as the live matcher's does. */
export interface InstrumentSnapshot {
  symbol: string;
  pointValue: number;
  tickSize: number | null;
  currency: string;
  isStub: boolean;
}

export interface BacktestConfig {
  /** the strategy under test — attribution (ADR 0001) rides the
   * fills exactly like the live journal's */
  strategyVersionId: string;
  entrySignalVersionId: string;
  exitSignalVersionId: string;
  datasetId: string;
  datasetVersionId: string;
  datasetFingerprint: string;
  symbol: string;
  from: string | null;
  to: string | null;
  timeframe: Timeframe;
  direction: "long" | "short";
  contracts: number;
  startingEquity: number;
  slippage: SlippageModel;
  commission: CommissionModel;
  instrument: InstrumentSnapshot;
  executionAssumptions: ExecutionAssumptions;
  /** the simulated account label stamped on fills — deterministic,
   * part of the config, never generated */
  simulatedAccount: string;
}

/** A simulated fill as the engine produces it — the raw decision
 * artifact. The matcher-compatible shape (accountId/instrument/ts)
 * is stamped at matcher time from the config. */
export interface SimulatedFill {
  id: string;
  date: string; // YYYY-MM-DD — the execution bar's date
  side: "buy" | "sell";
  qty: number;
  price: number;
  commission: number;
  fees: number;
  seq: number;
  strategyId: string | null;
  strategyVersionId: string | null;
}

/** A position still open when the data ends — reported explicitly,
 * never silently closed (§47). Unrealized P&L is stated against the
 * last bar's close via the instrument's point value. */
export interface OpenPositionAtEnd {
  entryDate: string;
  entryPrice: number;
  qty: number;
  direction: "long" | "short";
  lastBarDate: string;
  lastClose: number;
  /** unrealized $ at the last close: (lastClose − entry) × point
   * value × qty, signed by direction */
  unrealized: number;
}

export interface ExposureStat {
  barsInPosition: number;
  totalBars: number;
  /** share of bars with a position open, 0..1 */
  fraction: number;
}

export interface BacktestTradeView {
  id: string;
  positionId: string;
  direction: "long" | "short";
  entryTs: string;
  exitTs: string;
  qty: number;
  entryPrice: number;
  exitPrice: number;
  grossPnl: number;
  netPnl: number;
  commission: number;
  fees: number;
  rMultiple: number | null;
  strategyId: string | null;
  strategyVersionId: string | null;
}

export interface BacktestOutputs {
  /** direction 39/56: these numbers are simulated — this flag rides
   * every rendering of them */
  simulated: true;
  fills: SimulatedFill[];
  trades: BacktestTradeView[];
  metrics: StatSet;
  equityCurve: { ts: string; equity: number }[];
  drawdown: DrawdownStats;
  exposure: ExposureStat;
  openAtEnd: OpenPositionAtEnd | null;
}

export interface BacktestReceipt {
  engineVersion: string;
  configHash: string;
  /** the full immutable config, echoed verbatim — a run is
   * reconstructable from receipt + dataset version (proof 3) */
  config: BacktestConfig;
  /** the evaluated conditions AS PARSED — replay needs no other
   * state than these + the dataset version */
  entryCondition: Condition;
  exitCondition: Condition;
  /** plain-words execution semantics, so no reader has to guess */
  executionSemantics: string;
  /** the receipt states the seed situation explicitly rather than
   * leaving it silently absent */
  randomSeed: string;
  stochasticModels: "none";
  simulatedPnl: true;
  /** §47 counting — nothing dropped silently */
  entrySignalsIgnoredWhileInPosition: number;
  exitSignalsIgnoredWhileFlat: number;
  signalsUnexecutableNoNextBar: number;
  entryConditionInsufficientDataBars: number;
  exitConditionInsufficientDataBars: number;
  warnings: string[];
}

export interface BacktestResult {
  outputs: BacktestOutputs;
  receipt: BacktestReceipt;
}

export interface BacktestBar {
  date: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Canonical config hash — the reproducibility key: identical config
 * → identical hash → byte-identical outputs. */
export function backtestConfigHash(config: BacktestConfig): string {
  const canonical = JSON.stringify({
    strategyVersionId: config.strategyVersionId,
    entrySignalVersionId: config.entrySignalVersionId,
    exitSignalVersionId: config.exitSignalVersionId,
    datasetId: config.datasetId,
    datasetVersionId: config.datasetVersionId,
    datasetFingerprint: config.datasetFingerprint,
    symbol: config.symbol,
    from: config.from,
    to: config.to,
    timeframe: config.timeframe,
    direction: config.direction,
    contracts: config.contracts,
    startingEquity: config.startingEquity,
    slippage: config.slippage,
    commission: config.commission,
    instrument: config.instrument,
    executionAssumptions: config.executionAssumptions,
    simulatedAccount: config.simulatedAccount,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

const EXECUTION_SEMANTICS =
  "decisions are evaluated on a bar's close; fills occur at the NEXT bar's open " +
  "(nextBarOpen, no intrabar fills); a single position per instrument; entry " +
  "signals while a position is open and exit signals while flat are ignored " +
  "WITH counts; a signal on the final bar has no next bar to fill on and is " +
  "counted unexecutable; a position open at data end is reported open, never " +
  "silently closed; commissions are flat per contract per fill";

/** Validate the config's semantic models — unsupported semantics
 * are explicit errors, never approximated (§47 absolute). */
export function validateBacktestConfig(config: BacktestConfig): void {
  if (!SUPPORTED_TIMEFRAMES.includes(config.timeframe)) {
    throw new Error(
      `unsupported timeframe "${config.timeframe}" — this engine version supports only ${SUPPORTED_TIMEFRAMES.join(", ")}; resampling would be a silent approximation`,);
  }
  if (config.slippage.kind !== "none") {
    throw new Error(
      `unsupported slippage model "${(config.slippage as { kind: string }).kind}" — this engine version supports only "none"`,);
  }
  if (config.commission.kind !== "flatPerContract") {
    throw new Error(
      `unsupported commission model "${(config.commission as { kind: string }).kind}" — this engine version supports only "flatPerContract"`,);
  }
  if (!Number.isFinite(config.commission.ratePerContract) || config.commission.ratePerContract < 0) {
    throw new Error("flat-per-contract commission rate must be a finite number ≥ 0");
  }
  if (config.executionAssumptions.fillTiming !== "nextBarOpen" || config.executionAssumptions.intrabarFills !== false) {
    throw new Error(
      "unsupported execution assumptions — this engine version supports only { fillTiming: \"nextBarOpen\", intrabarFills: false }; intrabar fills are a later phase",);
  }
  if (config.direction !== "long" && config.direction !== "short") {
    throw new Error(`unsupported direction "${config.direction}" — "long" or "short"`);
  }
  if (!Number.isInteger(config.contracts) || config.contracts < 1) {
    throw new Error("contracts must be a whole number ≥ 1 (single position, fixed size — first pass)");
  }
  if (!Number.isFinite(config.startingEquity) || config.startingEquity <= 0) {
    throw new Error("startingEquity must be a finite positive number");
  }
  if (!Number.isFinite(config.instrument.pointValue) || config.instrument.pointValue <= 0) {
    throw new Error("instrument pointValue must be a finite positive number");
  }
  if (!config.simulatedAccount || config.simulatedAccount.trim() === "") {
    throw new Error("simulatedAccount label is required — fills must carry their simulated provenance");
  }
}

function toEngineBars(bars: BacktestBar[], symbol: string): Bar[] {
  return bars.map((b) => ({
    symbol,
    ts: new Date(`${b.date}T00:00:00Z`),
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
  }));
}

/** Run the deterministic backtest: pure function of (bars, entry
 * condition, exit condition, config). */
export function runBacktest(
  bars: BacktestBar[],
  entryCondition: Condition,
  exitCondition: Condition,
  config: BacktestConfig,): BacktestResult {
  validateBacktestConfig(config);

  if (bars.length === 0) {
    throw new Error("no bars in the configured range — nothing to replay");
  }
  for (let i = 1; i < bars.length; i++) {
    if (bars[i]!.date <= bars[i - 1]!.date) {
      throw new Error(
        `bars are not strictly date-ordered at ${bars[i]!.date} — replay requires the dataset's canonical order`,);
    }
  }

  const engineBars = toEngineBars(bars, config.symbol);
  const warnings: string[] = [];

  let entryIgnoredInPosition = 0;
  let exitIgnoredFlat = 0;
  let unexecutable = 0;
  let entryInsufficient = 0;
  let exitInsufficient = 0;

  type Pending = { kind: "enter" | "exit"; executesAt: number } | null;
  let pending: Pending = null;
  let inPosition = false;
  let entryBar = -1;
  let barsInPosition = 0;
  /** the CURRENT open position's entry fill — kept by reference so
   * the openAtEnd report can never pick an earlier, already-closed
   * position's entry */
  let openEntryFill: SimulatedFill | null = null;

  const fills: SimulatedFill[] = [];
  let fillSeq = 0;
  const entrySide = config.direction === "long" ? "buy" : "sell";
  const exitSide = config.direction === "long" ? "sell" : "buy";

  const lastBar = bars.length - 1;

  for (let i = 0; i < bars.length; i++) {
    // --- bar OPEN: execute the pending decision (decided at the
    // --- previous bar's close, filled at THIS bar's open)
    if (pending !== null && pending.executesAt === i) {
      const bar = bars[i]!;
      if (pending.kind === "enter") {
        fills.push({
          id: `fill-${fillSeq++}`,
          date: bar.date,
          side: entrySide,
          qty: config.contracts,
          price: bar.open,
          commission: config.commission.ratePerContract * config.contracts,
          fees: 0,
          seq: fillSeq - 1,
          strategyId: null,
          strategyVersionId: config.strategyVersionId,
        });
        inPosition = true;
        entryBar = i;
        openEntryFill = fills[fills.length - 1]!;
      } else {
        fills.push({
          id: `fill-${fillSeq++}`,
          date: bar.date,
          side: exitSide,
          qty: config.contracts,
          price: bar.open,
          commission: config.commission.ratePerContract * config.contracts,
          fees: 0,
          seq: fillSeq - 1,
          strategyId: null,
          strategyVersionId: config.strategyVersionId,
        });
        // held bars: entered at bar e's open, exited at bar i's open
        barsInPosition += i - entryBar;
        inPosition = false;
        entryBar = -1;
        openEntryFill = null;
      }
      pending = null;
    }

    // --- bar CLOSE: decide (evaluate the conditions on the window
    // --- through THIS bar's close)
    const window = engineBars.slice(0, i + 1);
    const entryRes = evaluateCondition(entryCondition, window);
    if (entryRes.insufficientData) entryInsufficient++;
    const exitRes = evaluateCondition(exitCondition, window);
    if (exitRes.insufficientData) exitInsufficient++;

    if (!inPosition && pending === null) {
      if (entryRes.fired && !entryRes.insufficientData) {
        if (i === lastBar) {
          unexecutable++;
        } else {
          pending = { kind: "enter", executesAt: i + 1 };
        }
      } else if (exitRes.fired && !exitRes.insufficientData) {
        exitIgnoredFlat++;
      }
    } else if (inPosition) {
      if (exitRes.fired && !exitRes.insufficientData) {
        if (i === lastBar) {
          unexecutable++;
        } else {
          pending = { kind: "exit", executesAt: i + 1 };
        }
      } else if (entryRes.fired && !entryRes.insufficientData) {
        entryIgnoredInPosition++;
      }
    }
  }

  // a position still open at data end — reported, never silently closed
  let openAtEnd: OpenPositionAtEnd | null = null;
  if (inPosition) {
    const entryFill = openEntryFill!;
    const last = bars[lastBar]!;
    const dirSign = config.direction === "long" ? 1 : -1;
    barsInPosition += lastBar - entryBar + 1;
    openAtEnd = {
      entryDate: entryFill.date,
      entryPrice: entryFill.price,
      qty: config.contracts,
      direction: config.direction,
      lastBarDate: last.date,
      lastClose: last.close,
      unrealized: (last.close - entryFill.price) * config.instrument.pointValue * config.contracts * dirSign,
    };
    warnings.push(
      `position open at data end (${entryFill.date} → ${last.date}) — reported open with unrealized P&L at the last close, never silently closed`,);
  }
  if (unexecutable > 0) {
    warnings.push(
      `${unexecutable} signal(s) fired on the final bar with no next bar to fill on — counted unexecutable, never silently dropped`,);
  }
  if (entryIgnoredInPosition > 0) {
    warnings.push(
      `${entryIgnoredInPosition} entry signal(s) ignored while a position was open (single-position first pass) — counted`,);
  }
  if (exitIgnoredFlat > 0) {
    warnings.push(`${exitIgnoredFlat} exit signal(s) ignored while flat — counted`);
  }

  // --- the one-metrics-truth path: the SAME matcher, the SAME catalog
  const match = matcherFromFills(fills, config);
  const trades = match.trades;
  const metrics = computeStats(trades);
  const curve = realizedEquityCurve(trades, [], config.startingEquity);
  const drawdown = drawdownStats(curve);

  if (entryInsufficient > 0) {
    warnings.push(
      `${entryInsufficient} bar(s) where the entry condition had insufficient data to evaluate — warmup, counted in the receipt`,);
  }
  if (exitInsufficient > 0) {
    warnings.push(
      `${exitInsufficient} bar(s) where the exit condition had insufficient data to evaluate — warmup, counted in the receipt`,);
  }
  if (trades.length === 0 && openAtEnd === null && fills.length === 0) {
    warnings.push("the entry condition never fired in the configured range — zero fills, zero trades");
  }

  const exposure: ExposureStat = {
    barsInPosition,
    totalBars: bars.length,
    fraction: bars.length === 0 ? 0 : barsInPosition / bars.length,
  };

  const outputs: BacktestOutputs = {
    simulated: true,
    fills,
    trades: trades.map((t) => ({
      id: t.id,
      positionId: t.positionId,
      direction: t.direction,
      entryTs: t.entryTs.toISOString(),
      exitTs: t.exitTs.toISOString(),
      qty: t.qty,
      entryPrice: t.entryPrice,
      exitPrice: t.exitPrice,
      grossPnl: t.grossPnl,
      netPnl: t.netPnl,
      commission: t.commission,
      fees: t.fees,
      rMultiple: t.rMultiple,
      strategyId: t.strategyId,
      strategyVersionId: t.strategyVersionId,
    })),
    metrics,
    equityCurve: curve.map((p: EquityPoint) => ({ ts: p.ts.toISOString(), equity: p.equity })),
    drawdown,
    exposure,
    openAtEnd,
  };

  const receipt: BacktestReceipt = {
    engineVersion: BACKTEST_ENGINE_VERSION,
    configHash: backtestConfigHash(config),
    config,
    entryCondition,
    exitCondition,
    executionSemantics: EXECUTION_SEMANTICS,
    randomSeed: "n/a",
    stochasticModels: "none",
    simulatedPnl: true,
    entrySignalsIgnoredWhileInPosition: entryIgnoredInPosition,
    exitSignalsIgnoredWhileFlat: exitIgnoredFlat,
    signalsUnexecutableNoNextBar: unexecutable,
    entryConditionInsufficientDataBars: entryInsufficient,
    exitConditionInsufficientDataBars: exitInsufficient,
    warnings,
  };

  return { outputs, receipt };
}

/** Stamp the simulated fills into the matcher's Fill shape — the
 * account label and instrument come from the config (deterministic),
 * never generated. The `source` field is the journal's closed
 * vocabulary; these fills are simulation artifacts stored in the
 * run row, never journal rows. */
export function matcherFromFills(
  fills: SimulatedFill[],
  config: BacktestConfig,): MatchResult {
  const matcherFills: Fill[] = fills.map((f) => ({
    id: f.id,
    accountId: config.simulatedAccount,
    instrument: config.instrument.symbol,
    ts: new Date(`${f.date}T00:00:00Z`),
    side: f.side,
    qty: f.qty,
    price: f.price,
    commission: f.commission,
    fees: f.fees,
    strategyId: f.strategyId,
    strategyVersionId: f.strategyVersionId,
    seq: f.seq,
    source: "api",
  }));
  const instruments = new Map<string, Instrument>([
    [
      config.instrument.symbol,
      {
        symbol: config.instrument.symbol,
        assetClass: "futures",
        pointValue: config.instrument.pointValue,
        ...(config.instrument.tickSize !== null ? { tickSize: config.instrument.tickSize } : {}),
        currency: config.instrument.currency,
        isStub: config.instrument.isStub,
      },
    ],
  ]);
  return derivePositions(matcherFills, { instruments });
}
