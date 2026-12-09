/**
 * Monte Carlo / sensitivity (v0.4 slice-02, master direction §663):
 * perturbation over backtest RESULTS to understand robustness and
 * path dependency — the distribution of outcomes under perturbation,
 * framed as INFORMATION CONTENT, never as a promise.
 *
 * The four perturbation axes (§663), each NAMED and COUNTED in the
 * receipt:
 *   1. ORDER — trade-sequence shuffle: per-trade outcomes are
 *                   unchanged; the PATH (equity curve, drawdown) is
 *                   what varies. Path dependency, surfaced as fact.
 *   2. EXECUTION — entry/exit prices perturbed within RECEIPTED
 *                   tick bounds. A perturbation is never a fabricated
 *                   fill: the receipt SAYS prices are perturbed and
 *                   echoes the bound in ticks and dollars.
 *   3. RETURNS — per-trade returns resampled WITH replacement
 *                   (the bootstrap), counted.
 *   4. PARAMETERS — adjacent-parameter sweep through the SHIPPED
 *                   engine (§48: one metrics truth; no parallel
 *                   backtest math exists here). An evidence table,
 *                   never a recommendation (ADR 0004: "the best
 *                   parameters" is not a sentence this surface
 *                   writes).
 *
 * Determinism: a SEEDED PRNG per axis (the stream is derived from
 * the seed + axis name, so adding an axis never shifts another
 * axis's draws). Same seed + config → byte-identical receipt and
 * outputs; there is no wall-clock anywhere (the fleet determinism
 * law). Every money/ratio number is rounded to 6 decimals on the
 * same rule the excursion engine uses, so JSON is byte-stable.
 *
 * Purity: everything here is a pure function of (trades, config,
 * conditions, bars). The repo seam supplies the STORED backtest
 * run's trades and the dataset bars for the sweep re-runs.
 */
import { createHash } from "node:crypto";
import {
  BACKTEST_ENGINE_VERSION,
  runBacktest,
  type BacktestBar,
  type BacktestConfig,
  type BacktestTradeView,
} from "../backtest/engine.js";
import { drawdownStats } from "../metrics/catalog.js";
import type { Condition } from "../signals/engine.js";

export const MONTE_CARLO_ENGINE_VERSION = "0.4.0";

/** ADR 0004: the evidence-sentence law rides the receipt verbatim. */
export const NO_RECOMMENDATION_SENTENCE =
  "no recommendation is made: distribution statistics are facts about the " +
  "perturbed runs, and adjacent-parameter behavior is reported as evidence — " +
  "'the best parameters' is not a sentence this surface writes";

/** The determinism note (the family law string). */
export const DETERMINISM_NOTE =
  "byte-identical on re-run: the receipt and outputs are pure functions of " +
  "the config echo (seed included) and the stored backtest run; they contain " +
  "no timestamps";

/** What the execution axis SAYS, so no reader mistakes a perturbation
 * for a fill. */
export const EXECUTION_PERTURBATION_NOTE = (ticks: number, dollars: number): string =>
  `entry and exit prices are PERTURBED by whole ticks drawn uniformly in ` +
  `[-${ticks}, ${ticks}] (at most $${dollars} per price); they are not fills — ` +
  `commissions and fees are held unchanged and recomputed P&L is labeled simulated`;

export const ORDER_AXIS_DESCRIPTION =
  "trade-sequence shuffle: per-trade outcomes unchanged, the equity path " +
  "re-sequenced — path dependency as a distribution of drawdowns";

export const RETURNS_AXIS_DESCRIPTION =
  "per-trade net P&L resampled WITH replacement (the bootstrap), the same " +
  "trade count per resample — aggregate outcomes as a distribution";

export class MonteCarloValidationError extends Error {}

// ---------------------------------------------------------------------------
// Seeded PRNG — cyrb128-style string hashing into mulberry32 streams.
// ---------------------------------------------------------------------------

function hashSeedToUint32(str: string, salt: number): number {
  // FNV-1a over (salt, str): cheap, deterministic, platform-stable
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export interface PrngStream {
  /** uniform float in [0, 1) */
  next(): number;
  /** uniform int in [0, n) */
  intBelow(n: number): number;
}

function mulberry32(seed: number): PrngStream {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    intBelow: (n: number) => Math.floor(next() * n),
  };
}

/** A fresh stream per (seed, axis) — axis independence: adding or
 * removing an axis never shifts another axis's draws. The USER seed
 * leads the derivation: different seed → different draws. */
function axisStream(seed: string, axis: string): PrngStream {
  return mulberry32(hashSeedToUint32(`${seed}::${axis}`, 0x9e3779b9));
}

// ---------------------------------------------------------------------------
// Config + validation
// ---------------------------------------------------------------------------

export interface OrderAxis {
  shuffles: number;
}
export interface ExecutionAxis {
  runs: number;
  /** whole ticks; the dollar bound = tickBounds × tickSize */
  tickBounds: number;
}
export interface ReturnsAxis {
  runs: number;
}
export interface ParametersAxis {
  /** sweep steps each side of the base value */
  steps: number;
  stepSize: number;
}

export interface MonteCarloAxes {
  // `| undefined` keeps the type exactOptionalPropertyTypes-clean
  // at the zod boundary (an absent axis is an absent KEY, never a
  // silent zero — the outputs mirror this)
  order?: OrderAxis | undefined;
  execution?: ExecutionAxis | undefined;
  returns?: ReturnsAxis | undefined;
  parameters?: ParametersAxis | undefined;
}

export interface MonteCarloConfig {
  /** the STORED backtest run being perturbed */
  backtestRunId: string;
  /** the named seed — determinism's reproducibility key */
  seed: string;
  axes: MonteCarloAxes;
}

const MAX_RUNS = 10_000;

function requirePositiveInt(name: string, n: number): void {
  if (!Number.isInteger(n) || n < 1) {
    throw new MonteCarloValidationError(
      `${name} must be a positive integer (got ${n})`,);
  }
  if (n > MAX_RUNS) {
    throw new MonteCarloValidationError(
      `${name} must be at most ${MAX_RUNS} (got ${n}) — a bounded surface, not a furnace`,);
  }
}

function requireNonNegativeInt(name: string, n: number): void {
  if (!Number.isInteger(n) || n < 0) {
    throw new MonteCarloValidationError(
      `${name} must be a non-negative integer (got ${n})`,);
  }
}

/** Canonical hash — the reproducibility key over EVERY input that
 * shapes the perturbation. */
export function monteCarloConfigHash(config: MonteCarloConfig): string {
  const canonical = JSON.stringify({
    backtestRunId: config.backtestRunId,
    seed: config.seed,
    axes: config.axes,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

// ---------------------------------------------------------------------------
// Per-run facts + distribution summaries
// ---------------------------------------------------------------------------

/** One perturbed run's facts — uniform across the stochastic axes. */
export interface RunFact {
  index: number;
  netPnl: number;
  maxDrawdownAbs: number;
  winRate: number | null;
}

export interface Distribution {
  /** the metric the percentiles summarize, named */
  metric: "maxDrawdownAbs" | "netPnl";
  p05: number;
  p50: number;
  p95: number;
  min: number;
  max: number;
  runs: number;
}

export interface ExecutionRunFact extends RunFact {
  /** the largest tick magnitude actually applied in this run — a
   * fact that proves the bound from the output side */
  maxAbsTickPerturbation: number;
}

/** Nearest-rank percentiles over sorted values — deterministic and
 * explainable (no interpolation the receipt would have to explain). */
function distribution(
  metric: Distribution["metric"],
  values: number[],): Distribution {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const rank = (p: number): number => sorted[Math.ceil(p * n) - 1]!;
  return {
    metric,
    p05: rank(0.05),
    p50: rank(0.5),
    p95: rank(0.95),
    min: sorted[0]!,
    max: sorted[n - 1]!,
    runs: n,
  };
}

/** 6-decimal rounding — byte-stable JSON (the excursion law). */
const r6 = (x: number): number => Math.round(x * 1e6) / 1e6;

/** Path facts over a trade-P&L sequence (order defines the path). */
function pathFacts(
  startingEquity: number,
  sequence: { netPnl: number }[],): { netPnl: number; maxDrawdownAbs: number; winRate: number | null } {
  let equity = startingEquity;
  const points = sequence.map((t, i) => {
    equity += t.netPnl;
    return { ts: new Date(i), equity }; // index-stable ts — no wall-clock
  });
  let netPnl = 0;
  let wins = 0;
  let losses = 0;
  for (const t of sequence) {
    netPnl += t.netPnl;
    if (t.netPnl > 0) wins++;
    else if (t.netPnl < 0) losses++;
  }
  const decided = wins + losses;
  return {
    netPnl: r6(netPnl),
    maxDrawdownAbs: r6(drawdownStats(points).maxDrawdownAbs),
    winRate: decided > 0 ? r6(wins / decided) : null,
  };
}

// ---------------------------------------------------------------------------
// The axes
// ---------------------------------------------------------------------------

function orderAxis(
  seed: string,
  trades: BacktestTradeView[],
  startingEquity: number,
  cfg: OrderAxis,): { runs: RunFact[]; base: ReturnType<typeof pathFacts> } {
  const stream = axisStream(`${seed}::${tradesSeedOf(trades, "order")}`, "order");
  // the base path — the realized sequence, as a fact for comparison
  const base = pathFacts(
    startingEquity,
    trades.map((t) => ({ netPnl: t.netPnl })),);
  const runs: RunFact[] = [];
  for (let i = 0; i < cfg.shuffles; i++) {
    // Fisher–Yates over the realized trades
    const seq = [...trades];
    for (let j = seq.length - 1; j > 0; j--) {
      const k = stream.intBelow(j + 1);
      [seq[j], seq[k]] = [seq[k]!, seq[j]!];
    }
    const facts = pathFacts(startingEquity, seq.map((t) => ({ netPnl: t.netPnl })));
    runs.push({ index: i, ...facts });
  }
  return { runs, base };
}

function executionAxis(
  seed: string,
  trades: BacktestTradeView[],
  baseConfig: BacktestConfig,
  cfg: ExecutionAxis,): { runs: ExecutionRunFact[]; base: ReturnType<typeof pathFacts> } {
  const { pointValue } = baseConfig.instrument;
  // validated non-null at entry (an instrument without a tick has no
  // honest bound — refused before this line)
  const tickSize = baseConfig.instrument.tickSize!;
  const stream = axisStream(`${seed}::${tradesSeedOf(trades, "execution")}`, "execution");
  const base = pathFacts(
    baseConfig.startingEquity,
    trades.map((t) => ({ netPnl: t.netPnl })),);
  const runs: ExecutionRunFact[] = [];
  for (let i = 0; i < cfg.runs; i++) {
    let maxTick = 0;
    const sequence = trades.map((t) => {
      const dEntry = stream.intBelow(2 * cfg.tickBounds + 1) - cfg.tickBounds;
      const dExit = stream.intBelow(2 * cfg.tickBounds + 1) - cfg.tickBounds;
      maxTick = Math.max(maxTick, Math.abs(dEntry), Math.abs(dExit));
      const entryPrice = t.entryPrice + dEntry * tickSize;
      const exitPrice = t.exitPrice + dExit * tickSize;
      const sign = t.direction === "long" ? 1 : -1;
      const grossPnl = r6((exitPrice - entryPrice) * pointValue * t.qty * sign);
      const netPnl = r6(grossPnl - t.commission - t.fees);
      return { netPnl };
    });
    const facts = pathFacts(baseConfig.startingEquity, sequence);
    runs.push({ index: i, ...facts, maxAbsTickPerturbation: maxTick });
  }
  return { runs, base };
}

function returnsAxis(
  seed: string,
  trades: BacktestTradeView[],
  startingEquity: number,
  cfg: ReturnsAxis,): { runs: RunFact[] } {
  const stream = axisStream(`${seed}::${tradesSeedOf(trades, "returns")}`, "returns");
  const runs: RunFact[] = [];
  const n = trades.length;
  for (let i = 0; i < cfg.runs; i++) {
    const sequence: { netPnl: number }[] = [];
    for (let j = 0; j < n; j++) {
      sequence.push({ netPnl: trades[stream.intBelow(n)]!.netPnl });
    }
    const facts = pathFacts(startingEquity, sequence);
    runs.push({ index: i, ...facts });
  }
  return { runs };
}

/** The sweep target: the FIRST numeric leaf parameter of the entry
 * condition (depth-first, deterministic order) — named and receipted.
 * A condition with no numeric leaf param cannot be swept; refusing
 * beats guessing. */
function sweepTarget(condition: Condition): {
  indicator: string;
  param: string;
  baseValue: number;
} | null {
  const stack: Condition[] = [condition];
  while (stack.length > 0) {
    const c = stack.shift()!;
    if ("and" in c) {
      stack.unshift(...c.and);
      continue;
    }
    if ("or" in c) {
      stack.unshift(...c.or);
      continue;
    }
    const params = c.params ?? {};
    // preference order, deterministic and receipted: threshold first
    // (the strategy's sensitivity knob), then period, then the first
    // numeric param in key order
    for (const key of ["threshold", "period"]) {
      const v = params[key];
      if (typeof v === "number" && Number.isFinite(v)) {
        return { indicator: c.indicator, param: key, baseValue: v };
      }
    }
    for (const key of Object.keys(params)) {
      const v = params[key];
      if (typeof v === "number" && Number.isFinite(v)) {
        return { indicator: c.indicator, param: key, baseValue: v };
      }
    }
  }
  return null;
}

export interface SweepCell {
  sweptValue: number;
  /** false + notRunReason when the engine refuses this parameter —
   * an honest per-cell refusal, never a silently missing row */
  ran: boolean;
  notRunReason: string | null;
  isBase: boolean;
  tradeCount: number | null;
  netPnl: number | null;
  maxDrawdownAbs: number | null;
  winRate: number | null;
}

interface SweepInput {
  bars: BacktestBar[];
  entryCondition: Condition;
  exitCondition: Condition;
  baseConfig: BacktestConfig;
}

function parametersAxis(input: SweepInput, cfg: ParametersAxis): { cells: SweepCell[] } {
  const target = sweepTarget(input.entryCondition);
  if (target === null) {
    throw new MonteCarloValidationError(
      "the entry condition has no numeric leaf parameter (threshold, period, " +
        "or similar) to sweep — refusing to guess a perturbation target",);
  }
  const cells: SweepCell[] = [];
  const values: number[] = [];
  for (let i = -cfg.steps; i <= cfg.steps; i++) {
    values.push(r6(target.baseValue + i * cfg.stepSize));
  }
  for (const sweptValue of values) {
    const sweptCondition = rewriteLeafParam(
      input.entryCondition,
      target.param,
      sweptValue,);
    const isBase = sweptValue === r6(target.baseValue);
    try {
      const result = runBacktest(
        input.bars,
        sweptCondition,
        input.exitCondition,
        input.baseConfig,);
      const m = result.outputs.metrics;
      cells.push({
        sweptValue,
        ran: true,
        notRunReason: null,
        isBase,
        tradeCount: m.count,
        netPnl: r6(m.netPnl),
        maxDrawdownAbs: r6(result.outputs.drawdown.maxDrawdownAbs),
        winRate: m.winRate === null ? null : r6(m.winRate),
      });
    } catch (e) {
      cells.push({
        sweptValue,
        ran: false,
        notRunReason:
          e instanceof Error
            ? `the shipped engine refused this parameter: ${e.message}`
 : "the shipped engine refused this parameter",
        isBase,
        tradeCount: null,
        netPnl: null,
        maxDrawdownAbs: null,
        winRate: null,
      });
    }
  }
  return { cells };
}

/** Depth-first rewrite of the FIRST leaf carrying `param` — the same
 * leaf the target named. Pure: returns a new tree. */
function rewriteLeafParam(
  condition: Condition,
  param: string,
  value: number,): Condition {
  if ("and" in condition) {
    return { and: condition.and.map((c) => rewriteLeafParam(c, param, value)) };
  }
  if ("or" in condition) {
    return { or: condition.or.map((c) => rewriteLeafParam(c, param, value)) };
  }
  const params = condition.params ?? {};
  if (!(param in params)) return condition;
  return { ...condition, params: { ...params, [param]: value } };
}

/** Trades feed the stream derivation too (the seed alone does not
 * identify the perturbed population). */
function tradesSeedOf(trades: BacktestTradeView[], axis: string): string {
  return `${axis}:${trades.map((t) => `${t.id}:${t.netPnl}`).join(",")}`;
}

// ---------------------------------------------------------------------------
// Outputs + receipt
// ---------------------------------------------------------------------------

export interface MonteCarloOutputs {
  /** absent axes are absent keys — never a silent zero */
  order?: {
    base: ReturnType<typeof pathFacts>;
    runs: RunFact[];
    distribution: Distribution;
  };
  execution?: {
    base: ReturnType<typeof pathFacts>;
    runs: ExecutionRunFact[];
    distribution: Distribution;
  };
  returns?: {
    runs: RunFact[];
    distribution: Distribution;
  };
  parameters?: {
    cells: SweepCell[];
  };
}

export interface MonteCarloReceipt {
  engineVersion: string;
  backtestEngineVersion: string;
  configHash: string;
  /** the full config echo — byte-identical re-runs need no other state */
  config: MonteCarloConfig;
  seed: string;
  /** each axis NAMED and COUNTED; bounds receipted where they exist */
  axes: {
    order?: { name: "order"; runs: number; description: string };
    execution?: {
      name: "execution";
      runs: number;
      tickBounds: number;
      boundsDollars: number;
      description: string;
    };
    returns?: { name: "returns"; runs: number; description: string };
    parameters?: {
      name: "parameters";
      sweptCondition: "entry";
      sweptIndicator: string;
      sweptParameter: string;
      baseValue: number;
      stepSize: number;
      steps: number;
      cells: number;
    };
  };
  executionPerturbationNote: string | null;
  noRecommendationSentence: string;
  simulated: true;
  determinismNote: string;
}

export function runMonteCarlo(input: {
  /** the stored backtest run's trades, as recorded */
  trades: BacktestTradeView[];
  /** the stored run's config — instrument truth (point value, tick
   * size) and starting equity ride it */
  baseConfig: BacktestConfig;
  entryCondition: Condition;
  exitCondition: Condition;
  /** the run's bars, for the sweep axis's engine re-runs */
  bars: BacktestBar[];
  config: MonteCarloConfig;
}): { outputs: MonteCarloOutputs; receipt: MonteCarloReceipt } {
  const { config } = input;
  if (typeof config.seed !== "string" || config.seed.length === 0) {
    throw new MonteCarloValidationError(
      "seed must be a non-empty string — determinism needs a named seed",);
  }
  if (typeof config.backtestRunId !== "string" || config.backtestRunId.length === 0) {
    throw new MonteCarloValidationError("backtestRunId must be a non-empty string");
  }
  const axes = config.axes ?? {};
  const axisNames = Object.keys(axes) as (keyof MonteCarloAxes)[];
  if (axisNames.length === 0) {
    throw new MonteCarloValidationError(
      "at least one perturbation axis is required — an empty Monte Carlo is not a surface",);
  }
  for (const name of axisNames) {
    if (!["order", "execution", "returns", "parameters"].includes(name)) {
      throw new MonteCarloValidationError(`unknown axis "${String(name)}"`);
    }
  }
  const wantsStochasticTrades =
    axes.order !== undefined || axes.execution !== undefined || axes.returns !== undefined;
  if (wantsStochasticTrades && input.trades.length === 0) {
    throw new MonteCarloValidationError(
      "no trades to perturb — the order/execution/returns axes operate on a backtest run's recorded trades",);
  }
  if (axes.order !== undefined) requirePositiveInt("axes.order.shuffles", axes.order.shuffles);
  if (axes.returns !== undefined) requirePositiveInt("axes.returns.runs", axes.returns.runs);
  if (axes.execution !== undefined) {
    requirePositiveInt("axes.execution.runs", axes.execution.runs);
    requireNonNegativeInt("axes.execution.tickBounds", axes.execution.tickBounds);
    if (input.baseConfig.instrument.tickSize === null) {
      throw new MonteCarloValidationError(
        `instrument ${input.baseConfig.instrument.symbol} has no tick size — ` +
          "execution perturbation needs an honest tick bound, refusing to guess one",);
    }
  }
  if (axes.parameters !== undefined) {
    requirePositiveInt("axes.parameters.steps", axes.parameters.steps);
    requirePositiveInt("axes.parameters.stepSize", axes.parameters.stepSize);
  }

  const outputs: MonteCarloOutputs = {};
  const receiptAxes: MonteCarloReceipt["axes"] = {};

  if (axes.order !== undefined) {
    const { runs, base } = orderAxis(config.seed, input.trades, input.baseConfig.startingEquity, axes.order);
    outputs.order = {
      base,
      runs,
      distribution: distribution("maxDrawdownAbs", runs.map((r) => r.maxDrawdownAbs)),
    };
    receiptAxes.order = {
      name: "order",
      runs: axes.order.shuffles,
      description: ORDER_AXIS_DESCRIPTION,
    };
  }
  if (axes.execution !== undefined) {
    const { runs, base } = executionAxis(config.seed, input.trades, input.baseConfig, axes.execution);
    outputs.execution = {
      base,
      runs,
      distribution: distribution("maxDrawdownAbs", runs.map((r) => r.maxDrawdownAbs)),
    };
    const boundsDollars = r6(
      axes.execution.tickBounds * (input.baseConfig.instrument.tickSize ?? 0),);
    receiptAxes.execution = {
      name: "execution",
      runs: axes.execution.runs,
      tickBounds: axes.execution.tickBounds,
      boundsDollars,
      description:
        "entry/exit prices perturbed by whole ticks within the receipted bound, " +
        "P&L recomputed through the instrument's point value — perturbations, never fills",
    };
  }
  if (axes.returns !== undefined) {
    const { runs } = returnsAxis(config.seed, input.trades, input.baseConfig.startingEquity, axes.returns);
    outputs.returns = {
      runs,
      distribution: distribution("netPnl", runs.map((r) => r.netPnl)),
    };
    receiptAxes.returns = {
      name: "returns",
      runs: axes.returns.runs,
      description: RETURNS_AXIS_DESCRIPTION,
    };
  }
  if (axes.parameters !== undefined) {
    const target = sweepTarget(input.entryCondition);
    if (target === null) {
      throw new MonteCarloValidationError(
        "the entry condition has no numeric leaf parameter (threshold, period, " +
          "or similar) to sweep — refusing to guess a perturbation target",);
    }
    const { cells } = parametersAxis(input, axes.parameters);
    outputs.parameters = { cells };
    receiptAxes.parameters = {
      name: "parameters",
      sweptCondition: "entry",
      sweptIndicator: target.indicator,
      sweptParameter: target.param,
      baseValue: target.baseValue,
      stepSize: axes.parameters.stepSize,
      steps: axes.parameters.steps,
      cells: cells.length,
    };
  }

  const receipt: MonteCarloReceipt = {
    engineVersion: MONTE_CARLO_ENGINE_VERSION,
    backtestEngineVersion: BACKTEST_ENGINE_VERSION,
    configHash: monteCarloConfigHash(config),
    config,
    seed: config.seed,
    axes: receiptAxes,
    executionPerturbationNote:
      axes.execution !== undefined
        ? EXECUTION_PERTURBATION_NOTE(
            axes.execution.tickBounds,
            r6(axes.execution.tickBounds * (input.baseConfig.instrument.tickSize ?? 0)),)
 : null,
    noRecommendationSentence: NO_RECOMMENDATION_SENTENCE,
    simulated: true,
    determinismNote: DETERMINISM_NOTE,
  };
  return { outputs, receipt };
}
