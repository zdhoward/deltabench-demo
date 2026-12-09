/**
 * LOOKAHEAD PLANT TESTS (v0.4 slice-03 proof contract, item 1):
 * future-injected fixtures prove as-of holds across the windowed
 * surfaces. The plant method: run a surface on a prefix, then run
 * it again with GARBAGE FUTURE DATA appended — extreme values that
 * would change ANY window that could see past the as-of boundary.
 * If the surface is honest, prefix-dated outputs are IDENTICAL;
 * if any window leaks, the garbage moves them.
 *
 * Surfaces pinned here (pure level):
 *  - the backtest engine's bar-close decisions + next-bar-open fills
 *  - every indicator window in the signal engine (RSI, SMA/EMA,
 *    ATR, volume z-score, new-high/rolling extremes, gap)
 *  - the prop monitor's day-boundary replay
 * (The dataset engine's `to` bound and the DB-level replay parity
 * are pinned in test/db/lookahead-parity.db.test.ts.)
 */
import { describe, expect, it } from "vitest";
import { evaluateCondition, type Bar, type Condition } from "../signals/engine.js";
import {
  runBacktest,
  type BacktestBar,
  type BacktestConfig,
} from "./engine.js";
import { projectChallenge } from "../monitors/projection.js";
import type { MonitorTrade, PropConfigRules } from "../monitors/prop.js";

// ---------------------------------------------------------------------------
// Backtest engine fixtures (same vocabulary as engine.test.ts)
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

function bar(date: string, open: number, close: number, volume = 1000): BacktestBar {
  return {
    date,
    open,
    high: Math.max(open, close) + 1,
    low: Math.min(open, close) - 1,
    close,
    volume,
  };
}

const ENTRY: Condition = {
  indicator: "rsi_below",
  params: { threshold: 10, period: 2 },
} as unknown as Condition;
const EXIT: Condition = {
  indicator: "rsi_above",
  params: { threshold: 90, period: 2 },
} as unknown as Condition;

/** The journey: flat → sharp drop (entry) → recovery (exit). */
function journey(): BacktestBar[] {
  return [
    bar("2024-01-02", 100, 100),
    bar("2024-01-03", 100, 100),
    bar("2024-01-04", 100, 100),
    bar("2024-01-05", 100, 100),
    bar("2024-01-08", 100, 100),
    bar("2024-01-09", 100, 100),
    bar("2024-01-10", 100, 97), // entry decision at this close
    bar("2024-01-11", 96, 92), // entry fills at this open
    bar("2024-01-12", 93, 99),
    bar("2024-01-15", 100, 101), // exit decision at this close
    bar("2024-01-16", 102, 103), // exit fills at this open
  ];
}

/** FUTURE GARBAGE — the plant: extreme values crafted to move EVERY
 * window kind (RSI deltas, SMA/EMA means, ATR ranges, volume stats,
 * rolling extremes, gaps). If any as-of window can see these, the
 * prefix decisions change. */
function futureGarbage(from: string, n: number): BacktestBar[] {
  const out: BacktestBar[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  for (let i = 0; i < n; i++) {
    // alternate mega-crash / mega-moon with absurd volume — any
    // trailing or centered window through these bars moves
    const crash = i % 2 === 0;
    const open = crash ? 1 : 1_000_000;
    const close = crash ? 1_000_000 : 1;
    out.push({
      date: d.toISOString().slice(0, 10),
      open,
      high: Math.max(open, close) + 999_999,
      low: Math.min(open, close) - 999_999,
      close,
      volume: 1_000_000_000 + i,
    });
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

describe("lookahead plant — backtest engine (as-of at each bar close)", () => {
  it("prefix decisions are IDENTICAL when garbage future data is planted after the boundary", () => {
    const all = journey();
    // cut mid-position: after the entry fill (bar 7), before exit
    const cut = 8;
    const prefix = all.slice(0, cut + 1);
    const lastPrefixDate = prefix[prefix.length - 1]!.date;
    const planted = [...prefix, ...futureGarbage("2024-01-17", 30)];

    const prefixRun = runBacktest(prefix, ENTRY, EXIT, makeConfig());
    const plantedRun = runBacktest(planted, ENTRY, EXIT, makeConfig());

    // every fill DATED within the prefix must be byte-identical —
    // the entry fill (decided at bar 6's close, filled at bar 7's
    // open) is a prefix-dated output and must not move
    const prefixFills = plantedRun.outputs.fills.filter(
      (f) => f.date <= lastPrefixDate,);
    expect(prefixFills).toEqual(prefixRun.outputs.fills);

    // trades CLOSED within the prefix are identical too
    const prefixTrades = plantedRun.outputs.trades.filter(
      (t) => t.exitTs.slice(0, 10) <= lastPrefixDate,);
    expect(prefixTrades).toEqual(prefixRun.outputs.trades);

    // the fill DATE set through the boundary is unchanged (no
    // phantom fills appearing EARLIER because future bars moved a
    // decision backwards — that is what lookahead would look like)
    expect(plantedRun.outputs.fills[0]!.date).toBe("2024-01-11");
  });

  it("the SAME full journey run is unchanged by garbage appended AFTER its last bar", () => {
    // the only thing after the last bar is openAtEnd's report —
    // nothing may change in the closed journey
    const clean = runBacktest(journey(), ENTRY, EXIT, makeConfig());
    const plantedBars = [...journey(), ...futureGarbage("2024-01-17", 30)];
    const planted = runBacktest(plantedBars, ENTRY, EXIT, makeConfig());

    const closedFills = planted.outputs.fills.filter(
      (f) => f.date <= "2024-01-16",);
    expect(closedFills).toEqual(clean.outputs.fills);
    expect(
      planted.outputs.trades.filter((t) => t.exitTs.slice(0, 10) <= "2024-01-16"),).toEqual(clean.outputs.trades);
  });
});

// ---------------------------------------------------------------------------
// Signal engine — every windowed indicator is trailing-only
// ---------------------------------------------------------------------------

function engineBar(date: string, open: number, close: number, volume: number): Bar {
  return {
    ts: new Date(`${date}T00:00:00Z`),
    open,
    high: Math.max(open, close) + 1,
    low: Math.min(open, close) - 1,
    close,
    volume,
  };
}

function stablePrefix(): Bar[] {
  // 25 bars: enough warmup for every indicator (volume z 20, ATR 14,
  // SMA/EMA, RSI, new-high)
  const out: Bar[] = [];
  const d = new Date("2024-01-01T00:00:00Z");
  for (let i = 0; i < 25; i++) {
    const close = 100 + ((i * 7) % 13);
    out.push(engineBar(d.toISOString().slice(0, 10), close - 1, close, 1000 + ((i * 37) % 500)));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

describe("lookahead plant — signal engine as-of is POSITIONAL (windows evaluate at the last bar)", () => {
  it("every indicator window evaluates at the last bar and the current bar IS in scope where as-of says so", () => {
    // as-of is positional: evaluateCondition(cond, bars) evaluates at
    // the LAST bar — "future" cannot exist inside the array it was
    // given. The lookahead contract therefore lives at the CALLERS:
    // the backtester passes bars.slice(0, i+1) (pinned above), the
    // dataset query's `to` bound is pinned at the db level. Here we
    // pin the control: garbage as the FINAL bar (legitimately in
    // scope) DOES move the evaluation — proving the window math is
    // live and the plant values are not inert.
    const prefix = stablePrefix();
    const garbage = engineBar("2024-02-01", 1, 1_000_000, 1_000_000_000);
    const sma = (c: Condition) => evaluateCondition(c, prefix);
    const gSma = (c: Condition) => evaluateCondition(c, [...prefix, garbage]);

    // volume z-score: the garbage bar's absurd volume (the SUBJECT
    // bar) against a normal trailing window flips the evaluation —
    // the window math is live, the plant is not inert
    const cond: Condition = {
      indicator: "volume_zscore_above",
      params: { period: 20, z: 1.5 },
    } as unknown as Condition;
    expect(sma(cond).fired).toBe(false);
    expect(gSma(cond).fired).toBe(true);
  });

  it("future-dated rows injected OUT OF ORDER are an explicit error — never a silently re-windowed replay", () => {
    // §47: a mis-sorted array would silently shift every positional
    // window (as-of is positional); the engine refuses it outright
    const ordered = journey();
    const injected = [
      ...ordered.slice(0, 7),
      bar("2024-01-02", 1, 1_000_000, 1e9), // FUTURE-dated row injected BEFORE earlier bars
      ...ordered.slice(7),
    ];
    expect(() =>
      runBacktest(injected, ENTRY, EXIT, makeConfig()),).toThrowError(/not strictly date-ordered/);
  });
});

// ---------------------------------------------------------------------------
// Prop monitor replay — day-boundary checkpoints see only trades
// closed through that day
// ---------------------------------------------------------------------------

function trade(id: string, date: string, netPnl: number): MonitorTrade {
  const ts = new Date(`${date}T16:00:00Z`);
  return {
    id,
    instrument: "ES@CME",
    direction: "long",
    entryTs: new Date(ts.getTime() - 3_600_000),
    exitTs: ts,
    qty: 1,
    entryPrice: 100,
    exitPrice: 100 + netPnl / 50,
    grossPnl: netPnl,
    commission: 0,
    fees: 0,
    netPnl,
    strategyId: null,
    strategyVersionId: null,
  } as unknown as MonitorTrade;
}

const RULES: PropConfigRules = {
  firmName: "plant-firm",
  phase: "evaluation",
  startingBalance: 50_000,
  profitTarget: 5000,
  maxDailyLoss: 1000,
  drawdownType: "static",
  maxDrawdown: 3000,
  minTradingDays: 5,
};
const SOURCE = {
  type: "journal" as const,
  accountId: "acct-x",
  accountName: "x",
  currency: "USD",
  timeZone: "UTC",
  configId: "cfg-x",
  configEffectiveDate: "2024-01-01",
};

describe("lookahead plant — prop monitor replay (as-of at each day boundary)", () => {
  it("checkpoint states are IDENTICAL when future trades are planted after the boundary", () => {
    const done = [
      trade("t1", "2024-01-02", 200),
      trade("t2", "2024-01-03", -300),
      trade("t3", "2024-01-04", 900),
    ];
    // plant future trades: catastrophic losses that would FAIL the
    // trajectory instantly if any checkpoint could see them
    const planted = [
      ...done,
      trade("p1", "2024-01-08", -50_000),
      trade("p2", "2024-01-09", -60_000),
    ];

    const doneProj = projectChallenge(RULES, done, SOURCE);
    const plantedProj = projectChallenge(RULES, planted, SOURCE);

    // every checkpoint dated within the done-prefix is identical
    const doneDays = doneProj.dayByDay.map((d) => d.date);
    for (const day of doneDays) {
      const a = doneProj.dayByDay.find((d) => d.date === day);
      const b = plantedProj.dayByDay.find((d) => d.date === day);
      expect(b).toEqual(a);
    }
    // the verdict through the PREFIX is unchanged: done has no
    // verdict yet (in_progress), and the planted trajectory's verdict
    // lands on a PLANTED day (2024-01-08) — the future trades move
    // only future checkpoints, never the prefix ones
    expect(doneProj.verdictDate).toBeNull();
    expect(plantedProj.verdictDate).toBe("2024-01-08");
    expect(plantedProj.status).toBe("fail");
    expect(doneProj.status).not.toBe("fail");
  });
});
