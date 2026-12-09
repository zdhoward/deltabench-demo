/**
 * Monte Carlo / sensitivity (v0.4 slice-02, master direction §663):
 * the four perturbation axes over backtest results — trade ORDER,
 * EXECUTION, RETURNS, PARAMETERS — as distributions and evidence
 * tables, never promises (ADR 0004: stats are facts, recommendations
 * are banned).
 *
 * The proof contract this suite pins:
 * 1. DETERMINISM: same seed + config → byte-identical receipt and
 *    outputs (the determinism law; no wall-clock anywhere).
 * 2. PERTURBATION HONESTY: bounds receipted, no fabricated
 *    executions — perturbed prices stay within the receipted tick
 *    bounds (proven per-run), and the receipt SAYS prices are
 *    perturbed.
 * 3. EVIDENCE, NOT THEATER: the sweep is an evidence table over
 *    adjacent parameters with the base echoed — no "best", no
 *    recommendation, anywhere in the output.
 */
import { describe, expect, it } from "vitest";
import {
  MONTE_CARLO_ENGINE_VERSION,
  MonteCarloValidationError,
  monteCarloConfigHash,
  runMonteCarlo,
  type MonteCarloConfig,
} from "./montecarlo.js";
import type { BacktestTradeView } from "../backtest/engine.js";
import type { Condition } from "../signals/engine.js";

/** A deterministic fixture: 6 trades, mixed wins/losses, prices on
 * whole ticks (tickSize 0.25, pointValue 50 — ES-like). */
const trades: BacktestTradeView[] = [
  {
    id: "t1",
    positionId: "p1",
    direction: "long",
    entryTs: "2024-01-03T00:00:00.000Z",
    exitTs: "2024-01-05T00:00:00.000Z",
    qty: 1,
    entryPrice: 4700.0,
    exitPrice: 4710.5,
    grossPnl: 525,
    netPnl: 500,
    commission: 25,
    fees: 0,
    rMultiple: 1.0,
    strategyId: null,
    strategyVersionId: "sv-1",
  },
  {
    id: "t2",
    positionId: "p2",
    direction: "long",
    entryTs: "2024-01-08T00:00:00.000Z",
    exitTs: "2024-01-09T00:00:00.000Z",
    qty: 1,
    entryPrice: 4705.0,
    exitPrice: 4698.25,
    grossPnl: -337.5,
    netPnl: -365,
    commission: 25,
    fees: 2.5,
    rMultiple: -0.7,
    strategyId: null,
    strategyVersionId: "sv-1",
  },
  {
    id: "t3",
    positionId: "p3",
    direction: "long",
    entryTs: "2024-01-10T00:00:00.000Z",
    exitTs: "2024-01-12T00:00:00.000Z",
    qty: 2,
    entryPrice: 4699.0,
    exitPrice: 4712.75,
    grossPnl: 1375,
    netPnl: 1325,
    commission: 50,
    fees: 0,
    rMultiple: 2.1,
    strategyId: null,
    strategyVersionId: "sv-1",
  },
  {
    id: "t4",
    positionId: "p4",
    direction: "long",
    entryTs: "2024-01-15T00:00:00.000Z",
    exitTs: "2024-01-16T00:00:00.000Z",
    qty: 1,
    entryPrice: 4710.0,
    exitPrice: 4709.75,
    grossPnl: -12.5,
    netPnl: -40,
    commission: 25,
    fees: 2.5,
    rMultiple: -0.1,
    strategyId: null,
    strategyVersionId: "sv-1",
  },
  {
    id: "t5",
    positionId: "p5",
    direction: "long",
    entryTs: "2024-01-17T00:00:00.000Z",
    exitTs: "2024-01-19T00:00:00.000Z",
    qty: 1,
    entryPrice: 4700.25,
    exitPrice: 4725.5,
    grossPnl: 1262.5,
    netPnl: 1240,
    commission: 25,
    fees: 0,
    rMultiple: 2.5,
    strategyId: null,
    strategyVersionId: "sv-1",
  },
  {
    id: "t6",
    positionId: "p6",
    direction: "long",
    entryTs: "2024-01-22T00:00:00.000Z",
    exitTs: "2024-01-23T00:00:00.000Z",
    qty: 1,
    entryPrice: 4720.0,
    exitPrice: 4714.0,
    grossPnl: -300,
    netPnl: -330,
    commission: 25,
    fees: 5,
    rMultiple: -0.6,
    strategyId: null,
    strategyVersionId: "sv-1",
  },
];

const entryCondition: Condition = {
  indicator: "rsi_below",
  params: { period: 2, threshold: 10 },
};
const exitCondition: Condition = {
  indicator: "rsi_above",
  params: { period: 2, threshold: 90 },
};

/** Bars enough for the engine to produce at least one trade under
 * the swept entry (RSI-2 must dip) — the sweep axis RE-RUNS the
 * shipped engine, so the fixture must be replayable. */
function sweepBars(): {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}[] {
  const bars: ReturnType<typeof sweepBars> = [];
  // a down-trend into oversold, then a recovery — RSI-2 < 10 fires
  // near the bottom with threshold 10 and the sweep walks ±3
  const closes = [
    4800, 4795, 4790, 4780, 4770, 4755, 4740, 4720, 4700, 4680, 4660,
    4650, 4645, 4648, 4655, 4670, 4690, 4710, 4725, 4740,
  ];
  closes.forEach((close, i) => {
    const date = `2024-01-${String(i + 1).padStart(2, "0")}`;
    bars.push({
      date,
      open: close + 2,
      high: close + 5,
      low: close - 6,
      close,
      volume: 1000 + i * 10,
    });
  });
  return bars;
}

const baseConfig = {
  strategyVersionId: "sv-1",
  entrySignalVersionId: "entry-1",
  exitSignalVersionId: "exit-1",
  datasetId: "ds-1",
  datasetVersionId: "dsv-1",
  datasetFingerprint: "fp-abc",
  symbol: "ES",
  from: null,
  to: null,
  timeframe: "daily" as const,
  direction: "long" as const,
  contracts: 1,
  startingEquity: 100_000,
  slippage: { kind: "none" as const },
  commission: { kind: "flatPerContract" as const, ratePerContract: 25 },
  instrument: {
    symbol: "ES",
    pointValue: 50,
    tickSize: 0.25,
    currency: "USD",
    isStub: false,
  },
  executionAssumptions: {
    fillTiming: "nextBarOpen" as const,
    intrabarFills: false as const,
  },
  simulatedAccount: "backtest-simulated",
};

const fullConfig: MonteCarloConfig = {
  backtestRunId: "bt-1",
  seed: "mc-seed-42",
  axes: {
    order: { shuffles: 40 },
    execution: { runs: 40, tickBounds: 2 },
    returns: { runs: 40 },
    parameters: { steps: 3, stepSize: 2 },
  },
};

function runFull() {
  return runMonteCarlo({
    trades,
    baseConfig,
    entryCondition,
    exitCondition,
    bars: sweepBars(),
    config: fullConfig,
  });
}

describe("monte carlo determinism (proof 1)", () => {
  it("same seed + config → byte-identical receipts and outputs", () => {
    const a = runFull();
    const b = runFull();
    expect(JSON.stringify(a.receipt)).toBe(JSON.stringify(b.receipt));
    expect(JSON.stringify(a.outputs)).toBe(JSON.stringify(b.outputs));
  });

  it("a different seed produces a different distribution (the seed matters)", () => {
    const a = runFull();
    const b = runMonteCarlo({
      trades,
      baseConfig,
      entryCondition,
      exitCondition,
      bars: sweepBars(),
      config: { ...fullConfig, seed: "mc-seed-43" },
    });
    expect(JSON.stringify(a.outputs)).not.toEqual(JSON.stringify(b.outputs));
  });

  it("the config hash separates seeds (canonical hash, reproducibility key)", () => {
    const h1 = monteCarloConfigHash(fullConfig);
    const h2 = monteCarloConfigHash({ ...fullConfig, seed: "mc-seed-43" });
    expect(h1).not.toBe(h2);
    expect(monteCarloConfigHash(fullConfig)).toBe(h1);
  });

  it("no wall-clock anywhere: receipts and outputs carry no timestamp fields", () => {
    const { receipt, outputs } = runFull();
    const text = JSON.stringify({ receipt, outputs });
    expect(text).not.toMatch(/"createdAt"|Date\(|"timestamp"|"now"/i);
  });
});

describe("order shuffle axis — path dependency as a distribution", () => {
  it("counts and receipts the shuffles; the base sequence is reported as fact", () => {
    const { outputs, receipt } = runFull();
    const order = outputs.order!;
    expect(order).toBeDefined();
    expect(receipt.axes.order).toEqual({
      name: "order",
      runs: 40,
      description: expect.stringContaining("shuffle"),
    });
    expect(order.runs).toHaveLength(40);
    // the BASE sequence's facts are echoed for comparison — a fact,
    // not a baseline promise
    expect(order.base.maxDrawdownAbs).toBeTypeOf("number");
    expect(order.base.netPnl).toBe(
      trades.reduce((s, t) => s + t.netPnl, 0),);
    // the shuffle can only reorder: every run's netPnl is the same
    // sum; only the PATH (drawdown) varies
    for (const run of order.runs) {
      expect(run.netPnl).toBe(order.base.netPnl);
    }
    const dds = order.runs.map((r) => r.maxDrawdownAbs);
    expect(Math.max(...dds)).toBeGreaterThanOrEqual(Math.min(...dds));
  });

  it("a shuffle is proven live: at least one shuffled path draws down differently than the base", () => {
    const { outputs } = runFull();
    const order = outputs.order!;
    const base = order.base.maxDrawdownAbs;
    expect(order.runs.some((r) => r.maxDrawdownAbs !== base)).toBe(true);
  });
});

describe("execution perturbation axis (proof 2 — bounds receipted, no fabricated executions)", () => {
  it("keeps every perturbed price within the receipted tick bounds", () => {
    const { outputs, receipt } = runFull();
    expect(receipt.axes.execution).toEqual({
      name: "execution",
      runs: 40,
      tickBounds: 2,
      boundsDollars: 0.5,
      description: expect.stringContaining("perturbed"),
    });
    for (const run of outputs.execution!.runs) {
      expect(run.maxAbsTickPerturbation).toBeLessThanOrEqual(2);
    }
    // the plant is live: bounds > 0 means perturbation actually fires
    expect(
      outputs.execution!.runs.some((r) => r.maxAbsTickPerturbation > 0),).toBe(true);
  });

  it("says prices are perturbed, never claims real fills", () => {
    const { receipt } = runFull();
    expect(receipt.executionPerturbationNote).toMatch(/perturbed/i);
    expect(receipt.executionPerturbationNote).toMatch(/tick/i);
  });

  it("refuses to perturb an instrument with no tick size (no honest bound exists)", () => {
    expect(() =>
      runMonteCarlo({
        trades,
        baseConfig: {
          ...baseConfig,
          instrument: { ...baseConfig.instrument, tickSize: null },
        },
        entryCondition,
        exitCondition,
        bars: sweepBars(),
        config: fullConfig,
      }),).toThrow(MonteCarloValidationError);
  });
});

describe("returns resampling axis — the bootstrap, counted", () => {
  it("resamples WITH replacement and receipts the run count", () => {
    const { outputs, receipt } = runFull();
    expect(receipt.axes.returns).toEqual({
      name: "returns",
      runs: 40,
      description: expect.stringContaining("replacement"),
    });
    expect(outputs.returns!.runs).toHaveLength(40);
    // bootstrap sums: each run's netPnl is a sum of 6 draws from the
    // 6 realized netPnls (with replacement) — bounded by the extremes
    const min = 6 * Math.min(...trades.map((t) => t.netPnl));
    const max = 6 * Math.max(...trades.map((t) => t.netPnl));
    for (const run of outputs.returns!.runs) {
      expect(run.netPnl).toBeGreaterThanOrEqual(min);
      expect(run.netPnl).toBeLessThanOrEqual(max);
    }
  });
});

describe("parameter sweep axis — evidence table, not theater (proof 3)", () => {
  it("walks adjacent parameters around the base and echoes the base cell", () => {
    const { outputs, receipt } = runFull();
    expect(receipt.axes.parameters).toEqual({
      name: "parameters",
      sweptCondition: "entry",
      sweptIndicator: "rsi_below",
      sweptParameter: "threshold",
      baseValue: 10,
      stepSize: 2,
      steps: 3,
      cells: 7,
    });
    expect(outputs.parameters!.cells).toHaveLength(7);
    expect(outputs.parameters!.cells.map((c) => c.sweptValue)).toEqual([
      4, 6, 8, 10, 12, 14, 16,
    ]);
    // the base cell is ECHOED, factual, not privileged as "best"
    const baseCell = outputs.parameters!.cells.find((c) => c.sweptValue === 10)!;
    expect(baseCell.isBase).toBe(true);
  });

  it("writes no best/recommendation sentence anywhere in the outputs", () => {
    const { outputs, receipt } = runFull();
    // the OUTPUTS carry no theater at all
    expect(JSON.stringify(outputs)).not.toMatch(
      /"best"|best |recommend|optimal|prefer/i,);
    // the receipt's ADR 0004 sentence says recommendations are
    // banned — stating the ban is the one legitimate appearance
    expect(receipt.noRecommendationSentence).toMatch(/no recommendation/i);
  });

  it("refuses the sweep when the entry condition has no numeric parameter to walk", () => {
    expect(() =>
      runMonteCarlo({
        trades,
        baseConfig,
        entryCondition: { indicator: "rsi_below", params: {} },
        exitCondition,
        bars: sweepBars(),
        config: {
          backtestRunId: "bt-1",
          seed: "s",
          axes: { parameters: { steps: 2, stepSize: 1 } },
        },
      }),).toThrow(/threshold|period|numeric/i);
    // and a compound condition with no numeric leaf param anywhere
    expect(() =>
      runMonteCarlo({
        trades,
        baseConfig,
        entryCondition: {
          and: [{ indicator: "rsi_below", params: {} }, { indicator: "rsi_above", params: {} }],
        },
        exitCondition,
        bars: sweepBars(),
        config: {
          backtestRunId: "bt-1",
          seed: "s",
          axes: { parameters: { steps: 2, stepSize: 1 } },
        },
      }),).toThrow(/threshold|period|numeric/i);
  });
});

describe("config validation — honest errors, never guesses", () => {
  it("refuses a run with no axes", () => {
    expect(() =>
      runMonteCarlo({
        trades,
        baseConfig,
        entryCondition,
        exitCondition,
        bars: sweepBars(),
        config: { backtestRunId: "bt-1", seed: "s", axes: {} },
      }),).toThrow(MonteCarloValidationError);
  });

  it("refuses zero/negative run counts and non-positive steps", () => {
    const bad = (axes: MonteCarloConfig["axes"]) =>
      runMonteCarlo({
        trades,
        baseConfig,
        entryCondition,
        exitCondition,
        bars: sweepBars(),
        config: { backtestRunId: "bt-1", seed: "s", axes },
      });
    expect(() => bad({ order: { shuffles: 0 } })).toThrow(MonteCarloValidationError);
    expect(() => bad({ execution: { runs: -1, tickBounds: 1 } })).toThrow(
      MonteCarloValidationError,);
    expect(() => bad({ returns: { runs: 0 } })).toThrow(MonteCarloValidationError);
    expect(() => bad({ parameters: { steps: 0, stepSize: 1 } })).toThrow(
      MonteCarloValidationError,);
  });

  it("refuses order/execution/returns axes when the run has no trades to perturb", () => {
    const e = () =>
      runMonteCarlo({
        trades: [],
        baseConfig,
        entryCondition,
        exitCondition,
        bars: sweepBars(),
        config: {
          backtestRunId: "bt-1",
          seed: "s",
          axes: { order: { shuffles: 5 } },
        },
      });
    expect(e).toThrow(/no trades/i);
    // but the sweep axis alone is legitimate with zero trades
    const sweepOnly = runMonteCarlo({
      trades: [],
      baseConfig,
      entryCondition,
      exitCondition,
      bars: sweepBars(),
      config: {
        backtestRunId: "bt-1",
        seed: "s",
        axes: { parameters: { steps: 2, stepSize: 1 } },
      },
    });
    expect(sweepOnly.outputs.order).toBeUndefined();
  });

  it("refuses an empty seed (determinism needs a named seed)", () => {
    expect(() =>
      runMonteCarlo({
        trades,
        baseConfig,
        entryCondition,
        exitCondition,
        bars: sweepBars(),
        config: { ...fullConfig, seed: "" },
      }),).toThrow(MonteCarloValidationError);
  });
});

describe("receipt shape — the family law", () => {
  it("carries config echo, seed, engine versions, and the determinism note", () => {
    const { receipt } = runFull();
    expect(receipt.engineVersion).toBe(MONTE_CARLO_ENGINE_VERSION);
    expect(receipt.seed).toBe("mc-seed-42");
    expect(receipt.config).toEqual(fullConfig as unknown as Record<string, unknown>);
    expect(receipt.backtestEngineVersion).toBe("1.0.0");
    expect(receipt.simulated).toBe(true);
    expect(receipt.determinismNote).toMatch(/byte-identical/i);
  });
});
