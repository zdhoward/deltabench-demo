/**
 * OOS / walk-forward fold machinery (v0.4 slice-01) — the SPEC's
 * proof pins live here:
 *   1. LEAKAGE: no test-window bar enters its train window; the
 *      purge held; boundaries on calendar truth.
 *   2. DETERMINISM: same config + dataset → byte-identical
 *      receipts (no timestamps).
 * Plus the honesty pins: embargo sessions named, missing bars
 * counted, partial windows labeled, no-fitting sentence verbatim.
 */
import { describe, expect, it } from "vitest";
import type { BacktestBar, BacktestConfig } from "../backtest/engine.js";
import {
  DEFAULT_EMBARGO_SESSIONS,
  DETERMINISM_NOTE,
  FoldValidationError,
  NO_FITTING_SENTENCE,
  buildFolds,
  evaluateWalkforward,
  walkforwardConfigHash,
  walkforwardReceipt,
  type WalkforwardConfig,
} from "./walkforward.js";

/** 20 consecutive calendar session dates (synthetic truth for the
 * pure machinery — the calendar itself is injected at the seam). */
const sessions = (n: number, start = "2025-01-02"): string[] => {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  while (out.length < n) {
    // Mon-Fri only — a plausible session calendar
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
};

const bars = (dates: string[], close = 100): BacktestBar[] =>
  dates.map((d, i) => ({
    date: d,
    open: close + i,
    high: close + i + 1,
    low: close + i - 1,
    close: close + i,
    volume: 1000,
  }));

const BASE_CONFIG: BacktestConfig = {
  strategyVersionId: "strategy-v1",
  entrySignalVersionId: "entry-v1",
  exitSignalVersionId: "exit-v1",
  datasetId: "dataset-1",
  datasetVersionId: "dataset-version-1",
  datasetFingerprint: "fp",
  symbol: "ES",
  from: null,
  to: null,
  timeframe: "daily",
  direction: "long",
  contracts: 1,
  startingEquity: 100_000,
  slippage: { kind: "none" },
  commission: { kind: "flatPerContract", ratePerContract: 2.45 },
  instrument: {
    symbol: "ES",
    pointValue: 50,
    tickSize: 0.25,
    currency: "USD",
    isStub: false,
  },
  executionAssumptions: { fillTiming: "nextBarOpen", intrabarFills: false },
  simulatedAccount: "backtest-simulated",
};

const WF_CONFIG: WalkforwardConfig = {
  strategyVersionId: "strategy-v1",
  entrySignalVersionId: "entry-v1",
  exitSignalVersionId: "exit-v1",
  datasetId: "dataset-1",
  datasetVersionId: "dataset-version-1",
  datasetFingerprint: "fp",
  symbol: "ES",
  from: null,
  to: null,
  direction: "long",
  contracts: 1,
  startingEquity: 100_000,
  commissionRatePerContract: 2.45,
  calendarExchange: "CME",
  trainSessions: 4,
  testSessions: 3,
  embargoSessions: DEFAULT_EMBARGO_SESSIONS,
};

/** a condition that fires on rising closes once its indicator has
 * enough bars — exercised through the SHIPPED engine's own
 * indicator grammar (close_above_sma) */
const ALWAYS_FIRE: { indicator: "close_above_sma"; params: { period: number } } = {
  indicator: "close_above_sma",
  params: { period: 2 },
};

describe("buildFolds — boundaries on calendar truth", () => {
  it("splits train, then rolling test windows with embargo before each", () => {
    const S = sessions(15); // 15 sessions: 0..14
    const folds = buildFolds({
      sessionDates: S,
      barDates: S,
      params: { trainSessions: 4, testSessions: 3, embargoSessions: 1 },
    });
    expect(folds.train.startSession).toBe(S[0]);
    expect(folds.train.endSession).toBe(S[3]);
    expect(folds.train.sessionCount).toBe(4);
    // test 1: embargo S[4], window S[5..7]
    expect(folds.tests[0]!.startSession).toBe(S[5]);
    expect(folds.tests[0]!.endSession).toBe(S[7]);
    expect(folds.tests[0]!.embargoedSessionDates).toEqual([S[4]]);
    // test 2: embargo S[8], window S[9..11]
    expect(folds.tests[1]!.startSession).toBe(S[9]);
    expect(folds.tests[1]!.endSession).toBe(S[11]);
    expect(folds.tests[1]!.embargoedSessionDates).toEqual([S[8]]);
    // sessions 12..14: cursor=12, embargo S[12], test S[13..14] —
    // a labeled PARTIAL window (2 of 3 sessions)
    expect(folds.tests).toHaveLength(3);
    expect(folds.tests[2]!.partial).toBe(true);
    expect(folds.tests[2]!.sessionCount).toBe(2);
    expect(folds.tests[2]!.startSession).toBe(S[13]);
    expect(folds.tests[2]!.embargoedSessionDates).toEqual([S[12]]);
    expect(folds.unusedTailSessionDates).toEqual([]);
  });

  it("a partial final test window is labeled, its session count honest", () => {
    const S = sessions(13); // train 4, embargo 1, test 3 → cursor 8; embargo S[8], test S[9..11]; cursor 12: embargo S[12], test needs 1 more → none → tail
    const folds = buildFolds({
      sessionDates: S,
      barDates: S,
      params: { trainSessions: 4, testSessions: 3, embargoSessions: 1 },
    });
    expect(folds.tests).toHaveLength(2);
    expect(folds.tests[1]!.endSession).toBe(S[11]);
    // the last session S[12] is embargo-only tail: counted, not silent
    expect(folds.unusedTailSessionDates).toEqual([S[12]]);
  });

  it("a shorter-than-configured tail runs as a labeled partial window", () => {
    const S = sessions(14); // cursor 12: embargo S[12], test S[13] (1 of 3)
    const folds = buildFolds({
      sessionDates: S,
      barDates: S,
      params: { trainSessions: 4, testSessions: 3, embargoSessions: 1 },
    });
    expect(folds.tests).toHaveLength(3);
    const last = folds.tests[2]!;
    expect(last.partial).toBe(true);
    expect(last.sessionCount).toBe(1);
    expect(last.startSession).toBe(S[13]);
    expect(last.embargoedSessionDates).toEqual([S[12]]);
    expect(folds.unusedTailSessionDates).toEqual([]);
  });

  it("LEAKAGE PIN: no test-window bar is in the train window; the embargo separates them", () => {
    const S = sessions(40);
    const folds = buildFolds({
      sessionDates: S,
      barDates: S,
      params: { trainSessions: 10, testSessions: 5, embargoSessions: 2 },
    });
    const trainBars = new Set(folds.train.barDates);
    // disjoint by construction — and PROVEN, not assumed
    for (const t of folds.tests) {
      for (const b of t.barDates) {
        expect(trainBars.has(b), `test bar ${b} leaked into train`).toBe(false);
        // every test bar is strictly AFTER its embargo block
        for (const e of t.embargoedSessionDates) {
          expect(b > e).toBe(true);
        }
      }
      // the embargo block itself is strictly after the previous fold's end
      const prevEnd =
        t.index === 0
          ? folds.train.endSession
 : folds.tests[t.index - 1]!.endSession;
      for (const e of t.embargoedSessionDates) {
        expect(e > prevEnd).toBe(true);
      }
      void prevEnd;
    }
  });

  it("missing bars are counted and NAMED in their window (exclusions grammar)", () => {
    const S = sessions(12);
    const present = S.filter((d) => d !== S[6] && d !== S[10]); // two gaps
    const folds = buildFolds({
      sessionDates: S,
      barDates: present,
      params: { trainSessions: 4, testSessions: 3, embargoSessions: 1 },
    });
    // S[6] is test window 0's first session (S[5..7]); S[10] is test 1 (S[9..11])
    expect(folds.tests[0]!.missingSessionDates).toEqual([S[6]]);
    expect(folds.tests[1]!.missingSessionDates).toEqual([S[10]]);
    expect(folds.tests[0]!.barDates).toHaveLength(2);
  });

  it("a bar off the calendar is an honest error, never a guessed fold", () => {
    expect(() =>
      buildFolds({
        sessionDates: sessions(12),
        barDates: ["2025-01-01"], // not in the session list
        params: { trainSessions: 4, testSessions: 3, embargoSessions: 1 },
      }),).toThrow(FoldValidationError);
    expect(() =>
      buildFolds({
        sessionDates: sessions(12),
        barDates: sessions(12),
        params: { trainSessions: 0, testSessions: 3, embargoSessions: 1 },
      }),).toThrow(/trainSessions/);
    expect(() =>
      buildFolds({
        sessionDates: sessions(12),
        barDates: sessions(12),
        params: { trainSessions: 4, testSessions: 3, embargoSessions: -1 },
      }),).toThrow(/embargoSessions/);
  });

  it("not enough sessions for one fold is an honest error naming the arithmetic", () => {
    expect(() =>
      buildFolds({
        sessionDates: sessions(7),
        barDates: sessions(7),
        params: { trainSessions: 4, testSessions: 3, embargoSessions: 1 },
      }),).toThrow(/not enough sessions/);
  });
});

describe("evaluateWalkforward — the shipped engine, one metrics truth", () => {
  it("runs every window through the shipped engine and aggregates COUNTS only", () => {
    const S = sessions(15);
    const { outputs, receiptFolds } = evaluateWalkforward({
      sessionDates: S,
      bars: bars(S),
      entryCondition: ALWAYS_FIRE,
      exitCondition: ALWAYS_FIRE,
      baseConfig: BASE_CONFIG,
      params: { trainSessions: 4, testSessions: 3, embargoSessions: 1 },
    });
    // train + 2 full test windows + 1 partial (15 sessions)
    expect(outputs.windows).toHaveLength(4);
    for (const w of outputs.windows) {
      expect(w.ran).toBe(true);
      expect(w.engineReceipt).not.toBeNull();
      // per-window receipt echoes the WINDOW's own boundaries
      expect(w.engineReceipt!.config.from).toBe(w.fold.startSession);
      expect(w.engineReceipt!.config.to).toBe(w.fold.endSession);
    }
    // totals are counts — no averaged performance theater
    expect(Object.keys(outputs.totals).sort()).toEqual(
      [
        "embargoedSessionCount",
        "missingBarCount",
        "testTradeCount",
        "testWindowsNotRun",
        "testWindowsRun",
        "trainTradeCount",
      ].sort(),);
    expect(receiptFolds.tests).toHaveLength(3);
  });

  it("a window with zero bars is recorded as not-run with its reason — never silent", () => {
    const S = sessions(12);
    const present = S.filter((d) => d < S[5]! || d > S[7]!); // test window 0 has no bars
    const { outputs } = evaluateWalkforward({
      sessionDates: S,
      bars: bars(present),
      entryCondition: ALWAYS_FIRE,
      exitCondition: ALWAYS_FIRE,
      baseConfig: BASE_CONFIG,
      params: { trainSessions: 4, testSessions: 3, embargoSessions: 1 },
    });
    const test0 = outputs.windows[1]!;
    expect(test0.ran).toBe(false);
    expect(test0.notRunReason).toMatch(/0 bars present/);
    expect(test0.notRunReason).toMatch(/3 of 3 sessions have no bar/);
    expect(outputs.totals.testWindowsNotRun).toBe(1);
    expect(outputs.totals.testWindowsRun).toBe(1);
  });

  it("DETERMINISM PIN: same inputs → byte-identical outputs and receipt", () => {
    const run = () =>
      evaluateWalkforward({
        sessionDates: sessions(15),
        bars: bars(sessions(15)),
        entryCondition: ALWAYS_FIRE,
        exitCondition: ALWAYS_FIRE,
        baseConfig: BASE_CONFIG,
        params: { trainSessions: 4, testSessions: 3, embargoSessions: 1 },
      });
    const a = run();
    const b = run();
    expect(JSON.stringify(a.outputs)).toBe(JSON.stringify(b.outputs));

    const receiptA = walkforwardReceipt({
      config: WF_CONFIG,
      folds: a.receiptFolds,
      calendarRange: { start: "2025-01-02", end: "2025-01-23" },
    });
    const receiptB = walkforwardReceipt({
      config: WF_CONFIG,
      folds: b.receiptFolds,
      calendarRange: { start: "2025-01-02", end: "2025-01-23" },
    });
    expect(JSON.stringify(receiptA)).toBe(JSON.stringify(receiptB));
    // no wall-clock truth anywhere in the receipt — the determinism law
    // (the determinism NOTE may mention timestamps; none may EXIST)
    const receiptStr = JSON.stringify(receiptA);
    expect(receiptStr).not.toMatch(/createdAt/);
    expect(receiptStr).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
  });

  it("the honesty pins ride the receipt verbatim (ruling 2 + determinism note)", () => {
    const folds = buildFolds({
      sessionDates: sessions(12),
      barDates: sessions(12),
      params: { trainSessions: 4, testSessions: 3, embargoSessions: 1 },
    });
    const receipt = walkforwardReceipt({
      config: WF_CONFIG,
      folds,
      calendarRange: { start: "2025-01-02", end: "2025-01-17" },
    });
    expect(receipt.noFitting).toBe(true);
    expect(receipt.noFittingSentence).toBe(NO_FITTING_SENTENCE);
    expect(NO_FITTING_SENTENCE).toContain("no parameter fitting occurred");
    expect(receipt.determinismNote).toBe(DETERMINISM_NOTE);
    expect(receipt.calendarExchange).toBe("CME");
  });

  it("the config hash is the reproducibility key: identical config → identical hash; any fold param change → different hash", () => {
    expect(walkforwardConfigHash(WF_CONFIG)).toBe(walkforwardConfigHash(WF_CONFIG));
    expect(walkforwardConfigHash({ ...WF_CONFIG, embargoSessions: 2 })).not.toBe(
      walkforwardConfigHash(WF_CONFIG),);
    expect(walkforwardConfigHash({ ...WF_CONFIG, trainSessions: 5 })).not.toBe(
      walkforwardConfigHash(WF_CONFIG),);
  });
});
