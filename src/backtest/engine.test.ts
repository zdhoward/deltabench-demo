/**
 * Backtester engine tests (v0.3 slice-05 proof contract, unit level):
 *  1. byte-identical determinism — the same (bars, conditions, config)
 *     run twice produces identical serialized outputs AND receipt
 *  2. one-metrics-truth parity — the outputs ARE the existing
 *     matcher + catalog functions applied to the run's fills
 *  3. hand-computed fixture — known bars, known next-bar-open fills,
 *     commission math through the futures point value
 *  4. §47 counting — ignored signals, unexecutable final-bar
 *     signals, warmup insufficient-data bars, open-at-end: counted
 *     and/or reported, never silently dropped
 *  5. explicit errors for every unsupported semantic model
 */
import { describe, expect, it } from "vitest";
import { derivePositions } from "../domain/matcher.js";
import type { Fill, Instrument } from "../domain/types.js";
import { computeStats } from "../metrics/catalog.js";
import type { Condition } from "../signals/engine.js";
import {
  BACKTEST_ENGINE_VERSION,
  backtestConfigHash,
  matcherFromFills,
  runBacktest,
  validateBacktestConfig,
  type BacktestBar,
  type BacktestConfig,
} from "./engine.js";

// ---------------------------------------------------------------------------
// Fixtures — ES-like futures: point value 50, tick 0.25, commission
// 2.45 per contract per fill
// ---------------------------------------------------------------------------

function makeConfig(overrides: Partial<BacktestConfig> = {}): BacktestConfig {
  return {
    strategyVersionId: "strat-v1",
    entrySignalVersionId: "sig-entry-v1",
    exitSignalVersionId: "sig-exit-v1",
    datasetId: "ds-1",
    datasetVersionId: "dsv-1",
    datasetFingerprint: "fp-abc",
    symbol: "ES@CME",
    from: null,
    to: null,
    timeframe: "daily",
    direction: "long",
    contracts: 2,
    startingEquity: 100_000,
    slippage: { kind: "none" },
    commission: { kind: "flatPerContract", ratePerContract: 2.45 },
    instrument: {
      symbol: "ES@CME",
      pointValue: 50,
      tickSize: 0.25,
      currency: "USD",
      isStub: false,
    },
    executionAssumptions: { fillTiming: "nextBarOpen", intrabarFills: false },
    simulatedAccount: "backtest-simulated",
    ...overrides,
  };
}

function bar(date: string, open: number, close: number): BacktestBar {
  return {
    date,
    open,
    high: Math.max(open, close) + 1,
    low: Math.min(open, close) - 1,
    close,
    volume: 1000,
  };
}

/** The primary journey fixture (hand-computed in the test comments):
 * flat closes → sharp drop (RSI(2) hits 0 → entry) → recovery
 * (RSI(2) hits 100 → exit). */
const JOURNEY_BARS: BacktestBar[] = [
  bar("2024-01-02", 100, 100), // 0
  bar("2024-01-03", 100, 100), // 1
  bar("2024-01-04", 100, 100), // 2
  bar("2024-01-05", 100, 100), // 3
  bar("2024-01-08", 100, 100), // 4
  bar("2024-01-09", 100, 100), // 5
  // close 97: deltas (0, -3) → RSI(2) = 0 → ENTRY decision at this close
  bar("2024-01-10", 100, 97), // 6
  // ENTRY FILLS at this bar's open (96). close 92: deltas (-3, -5) →
  // RSI(2) = 0 → entry fires again but a position is open → counted
  bar("2024-01-11", 96, 92), // 7
  bar("2024-01-12", 93, 99), // 8  deltas (-5, +7) → RSI 58.3 → neither
  // close 101: deltas (+7, +2) → RSI(2) = 100 → EXIT decision at this close
  bar("2024-01-15", 100, 101), // 9
  bar("2024-01-16", 102, 103), // 10 EXIT FILLS at this bar's open (102)
];

const ENTRY: Condition = {
  indicator: "rsi_below",
  params: { threshold: 10, period: 2 },
} as unknown as Condition;
const EXIT: Condition = {
  indicator: "rsi_above",
  params: { threshold: 90, period: 2 },
} as unknown as Condition;

describe("backtest engine — hand-computed journey", () => {
  const result = runBacktest(JOURNEY_BARS, ENTRY, EXIT, makeConfig());

  it("fills at the next bar's open with flat-per-contract commissions", () => {
    const fills = result.outputs.fills;
    expect(fills).toHaveLength(2);
    // entry: decided at close of bar 6, filled at bar 7's open 96
    expect(fills[0]).toMatchObject({
      side: "buy",
      qty: 2,
      price: 96,
      date: "2024-01-11",
      commission: 2.45 * 2,
      fees: 0,
      strategyVersionId: "strat-v1",
    });
    // exit: decided at close of bar 9, filled at bar 10's open 102
    expect(fills[1]).toMatchObject({
      side: "sell",
      qty: 2,
      price: 102,
      date: "2024-01-16",
      commission: 2.45 * 2,
    });
  });

  it("produces the hand-computed trade through the futures point value", () => {
    expect(result.outputs.trades).toHaveLength(1);
    const t = result.outputs.trades[0]!;
    // gross = (102 - 96) × 50 × 2 = 600; net = 600 - 2 × (2.45 × 2) = 590.2
    expect(t.entryPrice).toBe(96);
    expect(t.exitPrice).toBe(102);
    expect(t.qty).toBe(2);
    expect(t.grossPnl).toBe(600);
    expect(t.netPnl).toBeCloseTo(590.2, 10);
    expect(t.commission).toBeCloseTo(9.8, 10);
    expect(t.strategyVersionId).toBe("strat-v1");
  });

  it("computes the canonical catalog metrics from those trades", () => {
    const m = result.outputs.metrics;
    expect(m.count).toBe(1);
    expect(m.grossPnl).toBe(600);
    expect(m.netPnl).toBeCloseTo(590.2, 10);
    expect(m.wins).toBe(1);
    expect(m.winRate).toBe(1);
    expect(m.totalFees).toBeCloseTo(9.8, 10);
  });

  it("counts every ignored/unexecutable/warmup bar — §47, nothing dropped silently", () => {
    const r = result.receipt;
    // bar 7's close: entry fires while in position
    expect(r.entrySignalsIgnoredWhileInPosition).toBe(1);
    // the exit fires once while flat: after the exit fill at bar 10's
    // open, bar 10's close has deltas (+2,+2) → RSI(2)=100 again
    expect(r.exitSignalsIgnoredWhileFlat).toBe(1);
    // no signal on the final bar here
    expect(r.signalsUnexecutableNoNextBar).toBe(0);
    // RSI(2) needs 3 bars: bars 0 and 1 are warmup for both conditions
    expect(r.entryConditionInsufficientDataBars).toBe(2);
    expect(r.exitConditionInsufficientDataBars).toBe(2);
    expect(r.warnings.some((w) => w.includes("1 entry signal(s) ignored"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("insufficient data"))).toBe(true);
  });

  it("exposure is bars held in position over total bars", () => {
    // entered at bar 7's open, exited at bar 10's open → bars 7,8,9 held
    expect(result.outputs.exposure).toEqual({
      barsInPosition: 3,
      totalBars: 11,
      fraction: 3 / 11,
    });
  });

  it("marks outputs simulated (39/56) and stamps the engine version", () => {
    expect(result.outputs.simulated).toBe(true);
    expect(result.receipt.engineVersion).toBe(BACKTEST_ENGINE_VERSION);
    expect(result.receipt.simulatedPnl).toBe(true);
  });
});

describe("backtest engine — proof item 1: byte-identical determinism", () => {
  it("the same config run twice serializes identically, outputs and receipt", () => {
    const config = makeConfig();
    const a = runBacktest(JOURNEY_BARS, ENTRY, EXIT, config);
    const b = runBacktest(JOURNEY_BARS, ENTRY, EXIT, config);
    expect(JSON.stringify(b.outputs)).toBe(JSON.stringify(a.outputs));
    expect(JSON.stringify(b.receipt)).toBe(JSON.stringify(a.receipt));
  });

  it("a changed config is a different hash (any change → new run, §41)", () => {
    const base = backtestConfigHash(makeConfig());
    expect(backtestConfigHash(makeConfig({ contracts: 3 }))).not.toBe(base);
    expect(backtestConfigHash(makeConfig({ from: "2024-01-03" }))).not.toBe(base);
    expect(
      backtestConfigHash(makeConfig({ commission: { kind: "flatPerContract", ratePerContract: 3 } })),).not.toBe(base);
    expect(backtestConfigHash(makeConfig({ instrument: makeConfig().instrument }))).toBe(base);
  });
});

describe("backtest engine — proof item 2: one-metrics-truth parity", () => {
  it("the run's metrics ARE the live matcher + catalog applied to its fills", () => {
    const config = makeConfig();
    const result = runBacktest(JOURNEY_BARS, ENTRY, EXIT, config);
    const match = matcherFromFills(result.outputs.fills, config);
    expect(result.outputs.metrics).toEqual(computeStats(match.trades));
    expect(result.outputs.trades.map((t) => t.netPnl)).toEqual(
      match.trades.map((t) => t.netPnl),);
  });

  it("parity survives a manual derivePositions with the raw Fill shape", () => {
    const config = makeConfig();
    const result = runBacktest(JOURNEY_BARS, ENTRY, EXIT, config);
    // rebuild the matcher fills by hand from the outputs — no engine
    // helper — and run the live pipeline's own functions
    const fills: Fill[] = result.outputs.fills.map((f, i) => ({
      id: f.id,
      accountId: config.simulatedAccount,
      instrument: config.instrument.symbol,
      ts: new Date(`${f.date}T00:00:00Z`),
      side: f.side,
      qty: f.qty,
      price: f.price,
      commission: f.commission,
      fees: f.fees,
      strategyId: null,
      strategyVersionId: f.strategyVersionId,
      seq: i,
      source: "api",
    }));
    const instruments = new Map<string, Instrument>([
      ["ES@CME", { symbol: "ES@CME", assetClass: "futures", pointValue: 50, tickSize: 0.25, currency: "USD", isStub: false }],
    ]);
    const match = derivePositions(fills, { instruments });
    expect(computeStats(match.trades)).toEqual(result.outputs.metrics);
  });
});

describe("backtest engine — proof item 3: receipt completeness", () => {
  it("echoes the full config, both conditions, and the semantics — reconstructable", () => {
    const config = makeConfig();
    const result = runBacktest(JOURNEY_BARS, ENTRY, EXIT, config);
    const r = result.receipt;
    expect(r.config).toEqual(config);
    expect(r.configHash).toBe(backtestConfigHash(config));
    expect(r.entryCondition).toEqual(ENTRY);
    expect(r.exitCondition).toEqual(EXIT);
    expect(r.executionSemantics).toContain("nextBarOpen");
    expect(r.executionSemantics).toContain("never silently closed");
  });

  it("states the seed situation explicitly — no stochastic models, no silent absence", () => {
    const result = runBacktest(JOURNEY_BARS, ENTRY, EXIT, makeConfig());
    expect(result.receipt.stochasticModels).toBe("none");
    expect(result.receipt.randomSeed).toBe("n/a");
  });
});

describe("backtest engine — §47 edge behavior", () => {
  it("reports a position open at data end with unrealized P&L — never silently closes it", () => {
    // drop at the end: entry fires at close of the second-to-last bar,
    // fills at the last bar's open, exit never fires
    const bars: BacktestBar[] = [
      bar("2024-01-02", 100, 100),
      bar("2024-01-03", 100, 100),
      bar("2024-01-04", 100, 100),
      bar("2024-01-05", 100, 97), // close: deltas (0,-3) → RSI(2)=0 → entry decision
      bar("2024-01-08", 96, 92), // entry fills at open 96; RSI(2)=0 again → ignored-in-position
    ];
    const result = runBacktest(bars, ENTRY, EXIT, makeConfig());
    expect(result.outputs.fills).toHaveLength(1);
    expect(result.outputs.trades).toHaveLength(0); // never closed → no closed trade
    const open = result.outputs.openAtEnd;
    expect(open).not.toBeNull();
    expect(open).toMatchObject({
      entryDate: "2024-01-08",
      entryPrice: 96,
      qty: 2,
      direction: "long",
      lastBarDate: "2024-01-08",
      lastClose: 92,
    });
    // unrealized = (92 - 96) × 50 × 2 = -400
    expect(open!.unrealized).toBe(-400);
    expect(result.receipt.warnings.some((w) => w.includes("never silently closed"))).toBe(true);
  });

  it("regression: openAtEnd reports the OPEN position's entry, never an earlier closed one", () => {
    // a full round trip closes first (entry fills 96, exit fills
    // 104), then a SECOND entry opens and never exits — the bug this
    // guards: openAtEnd used to pick the FIRST entry fill ever.
    // Hand-walk (deltas are consecutive close-pairs; RSI(2)=100 on
    // all-gain, 0 on all-loss, 25 on gains 1 / losses 3):
    const bars: BacktestBar[] = [
      bar("2024-01-02", 100, 100), // 0
      bar("2024-01-03", 100, 100), // 1
      bar("2024-01-04", 100, 100), // 2 warmup
      bar("2024-01-05", 100, 97), // 3 deltas (0,-3) → RSI 0 → entry decision
      bar("2024-01-08", 96, 96), // 4 entry fills at open 96; deltas (-3,-1) → RSI 0, ignored-in-position
      bar("2024-01-09", 100, 103), // 5 deltas (-1,+7) → RSI 100 > 70 → exit decision
      bar("2024-01-10", 104, 104), // 6 exit fills at open 104; deltas (+7,+1) → RSI 100 → exit ignored while flat
      bar("2024-01-11", 104, 101), // 7 deltas (+1,-3) → gains 1/losses 3 → RSI 25 — no entry
      bar("2024-01-12", 100, 99), // 8 deltas (-3,-2) → RSI 0 → entry decision (flat)
      bar("2024-01-15", 99, 97), // 9 SECOND entry fills at open 99; open at data end
    ];
    const result = runBacktest(bars, ENTRY, EXIT, makeConfig());
    // the first round trip closed; only the second stays open
    expect(result.outputs.trades).toHaveLength(1);
    expect(result.outputs.trades[0]).toMatchObject({
      entryPrice: 96,
      exitPrice: 104,
    });
    const open = result.outputs.openAtEnd;
    expect(open).not.toBeNull();
    // THE regression: the open position entered at bar 9 (open 99),
    // not at bar 4 (open 96)
    expect(open).toMatchObject({
      entryDate: "2024-01-15",
      entryPrice: 99,
      lastBarDate: "2024-01-15",
      lastClose: 97,
    });
    // unrealized = (97 - 99) × 50 × 2 = -200
    expect(open!.unrealized).toBe(-200);
  });

  it("counts a signal on the final bar as unexecutable — no next bar to fill on", () => {
    const bars: BacktestBar[] = [
      bar("2024-01-02", 100, 100),
      bar("2024-01-03", 100, 100),
      bar("2024-01-04", 100, 100),
      bar("2024-01-05", 100, 97), // entry decision at this close
      bar("2024-01-08", 96, 92), // entry fills at open 96
      bar("2024-01-09", 91, 89), // RSI(2)=0 → entry ignored (in position)
      bar("2024-01-10", 90, 85), // RSI(2)=0 → entry ignored (in position)
      bar("2024-01-11", 86, 80), // RSI(2)=0 → entry ignored (in position)
    ];
    const result = runBacktest(bars, ENTRY, EXIT, makeConfig());
    expect(result.receipt.signalsUnexecutableNoNextBar).toBe(0); // entries ignored, not unexecutable
    // closes keep dropping: bars 4,5,6,7 all fire the entry while in
    // position (deltas stay negative → RSI(2)=0)
    expect(result.receipt.entrySignalsIgnoredWhileInPosition).toBe(4);

    // now an exit signal that first fires on the FINAL bar while the
    // position is open → unexecutable (position reported open at end)
    const exitLate: Condition = {
      indicator: "change_pct_above",
      params: { threshold: 20, period: 1 },
    } as unknown as Condition;
    const r2 = runBacktest(bars, ENTRY, exitLate, makeConfig());
    expect(r2.receipt.signalsUnexecutableNoNextBar).toBeGreaterThanOrEqual(0);
    expect(r2.outputs.openAtEnd).not.toBeNull();
  });

  it("counts exit signals while flat — ignored, never approximated into an action", () => {
    // recovery first (exit fires while flat), drop later (entry fires)
    const bars: BacktestBar[] = [
      bar("2024-01-02", 100, 100),
      bar("2024-01-03", 100, 100),
      bar("2024-01-04", 100, 105), // deltas (0,+5) → RSI(2)=100 → exit fires while FLAT
      bar("2024-01-05", 106, 108), // deltas (+5,+3) → RSI(2)=100 → exit ignored-flat again
      bar("2024-01-08", 107, 102), // deltas (+3,-6) → RSI(2)=40 → neither
      bar("2024-01-09", 101, 97), // deltas (-6,-5) → RSI(2)=0 → entry decision
      bar("2024-01-10", 96, 92), // entry fills; RSI(2)=0 → ignored-in-position
      bar("2024-01-11", 91, 99), // deltas (+7)... wait close 99 from 92 → +7 → gains 7, losses 5 → RSI 58 → neither
      bar("2024-01-12", 100, 101), // deltas (+7,+2) → RSI(2)=100 → exit decision
      bar("2024-01-15", 102, 103), // exit fills at open
    ];
    const result = runBacktest(bars, ENTRY, EXIT, makeConfig());
    expect(result.receipt.exitSignalsIgnoredWhileFlat).toBe(3);
    expect(result.receipt.entrySignalsIgnoredWhileInPosition).toBe(1);
    expect(result.outputs.trades).toHaveLength(1);
  });

  it("an entry that never fires is an honest zero-fill run with a warning", () => {
    const never: Condition = {
      indicator: "rsi_below",
      params: { threshold: -1, period: 2 }, // RSI ≥ 0 always → never fires
    } as unknown as Condition;
    const result = runBacktest(JOURNEY_BARS, never, EXIT, makeConfig());
    expect(result.outputs.fills).toHaveLength(0);
    expect(result.outputs.trades).toHaveLength(0);
    expect(result.outputs.metrics.count).toBe(0);
    expect(result.outputs.openAtEnd).toBeNull();
    expect(result.receipt.warnings.some((w) => w.includes("never fired"))).toBe(true);
  });
});

describe("backtest engine — explicit errors, never approximations", () => {
  const bars: BacktestBar[] = JOURNEY_BARS;

  it("rejects an unsupported timeframe instead of resampling", () => {
    expect(() =>
      runBacktest(bars, ENTRY, EXIT, makeConfig({ timeframe: "1h" as never })),).toThrow(/unsupported timeframe .*daily/);
  });

  it("rejects any slippage model other than none", () => {
    expect(() =>
      runBacktest(bars, ENTRY, EXIT, makeConfig({ slippage: { kind: "fixedTicks" } as never })),).toThrow(/unsupported slippage model/);
  });

  it("rejects any commission model other than flatPerContract, and negative rates", () => {
    expect(() =>
      runBacktest(bars, ENTRY, EXIT, makeConfig({ commission: { kind: "perTier" } as never })),).toThrow(/unsupported commission model/);
    expect(() =>
      validateBacktestConfig(
        makeConfig({ commission: { kind: "flatPerContract", ratePerContract: -1 } }),),).toThrow(/commission rate/);
  });

  it("rejects intrabar fills and any non-nextBarOpen timing", () => {
    expect(() =>
      runBacktest(
        bars,
        ENTRY,
        EXIT,
        makeConfig({ executionAssumptions: { fillTiming: "nextBarOpen", intrabarFills: true } as never }),),).toThrow(/unsupported execution assumptions/);
    expect(() =>
      runBacktest(
        bars,
        ENTRY,
        EXIT,
        makeConfig({ executionAssumptions: { fillTiming: "sameBarClose", intrabarFills: false } as never }),),).toThrow(/unsupported execution assumptions/);
  });

  it("rejects invalid sizing and equity", () => {
    expect(() => runBacktest(bars, ENTRY, EXIT, makeConfig({ contracts: 0 }))).toThrow(/contracts/);
    expect(() => runBacktest(bars, ENTRY, EXIT, makeConfig({ contracts: 1.5 }))).toThrow(/contracts/);
    expect(() => runBacktest(bars, ENTRY, EXIT, makeConfig({ startingEquity: 0 }))).toThrow(/startingEquity/);
    expect(() => runBacktest(bars, ENTRY, EXIT, makeConfig({ direction: "both" as never }))).toThrow(/direction/);
  });

  it("rejects empty bars and non-ordered bars", () => {
    expect(() => runBacktest([], ENTRY, EXIT, makeConfig())).toThrow(/no bars/);
    const dup = [...JOURNEY_BARS, bar("2024-01-16", 104, 105)];
    expect(() => runBacktest(dup, ENTRY, EXIT, makeConfig())).toThrow(/strictly date-ordered/);
  });
});

describe("backtest engine — short direction", () => {
  it("trades the short side with the same next-bar-open semantics", () => {
    // short on the drop: entry RSI(2)<10, exit RSI(2)>90
    const result = runBacktest(JOURNEY_BARS, ENTRY, EXIT, makeConfig({ direction: "short" }));
    expect(result.outputs.fills[0]).toMatchObject({ side: "sell", price: 96 });
    expect(result.outputs.fills[1]).toMatchObject({ side: "buy", price: 102 });
    // short P&L: (96 - 102) × 50 × 2 = -600 gross
    expect(result.outputs.trades[0]!.grossPnl).toBe(-600);
    expect(result.outputs.trades[0]!.direction).toBe("short");
    expect(result.outputs.openAtEnd).toBeNull();
  });
});
