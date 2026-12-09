/**
 * OOS / walk-forward fold machinery (v0.4 slice-01, PLANNER-RULING
 * 2026-10-03): temporal splits and rolling windows constructed on
 * exchange-calendar truth, with a PURGED/EMBARGOED gap between
 * train and every test window sized in trading sessions and always
 * counted and receipted — never silent (§47 applied to validation
 * itself).
 *
 * HONESTY PIN (ruling 2, the slice's most important): the shipped
 * backtester has no parameter fitting. The fixed strategy version
 * runs over the train window (in-sample evidence) and every test
 * window (out-of-sample evidence); the receipt SAYS no fitting
 * occurred. The deliverable is the FOLD MACHINERY — if fitting is
 * ever authored, these folds are ready for it.
 *
 * Purity: everything here is a pure function of (session dates,
 * bar dates, conditions, config). The calendar is injected as
 * session dates at the repo seam; determinism is byte-identical
 * re-runs of the same inputs (no timestamps in receipts).
 */
import { createHash } from "node:crypto";
import {
  BACKTEST_ENGINE_VERSION,
  runBacktest,
  type BacktestBar,
  type BacktestConfig,
  type BacktestReceipt,
} from "../backtest/engine.js";
import type { DrawdownStats, StatSet } from "../metrics/catalog.js";
import type { Condition } from "../signals/engine.js";

export const WALKFORWARD_ENGINE_VERSION = "0.4.0";

/** The no-fitting pin rides the receipt verbatim (ruling 2). */
export const NO_FITTING_SENTENCE =
  "no parameter fitting occurred — the same fixed strategy version ran over every window; " +
  "train is in-sample evidence and each test window is out-of-sample evidence";

/** The partial-window label (calendar truth, receipted). */
export const PARTIAL_WINDOW_NOTE = (n: number, m: number): string =>
  `partial window: ${n} of the configured ${m} sessions`;

/** Why a bar off the calendar's sessions is excluded from every fold
 * (the exclusions grammar — counted and named, never silent). */
export const NON_SESSION_BAR_REASON =
  "bar dates that are not calendar sessions are excluded from every fold — " +
  "the fold timeline is exchange-calendar truth, and the receipt lists each";

/** Fold parameters (ruling 3: embargo user-supplied, default 1). */
export interface FoldParams {
  /** initial in-sample window length, in calendar sessions */
  trainSessions: number;
  /** each rolling test window's length, in calendar sessions */
  testSessions: number;
  /** purge/embargo gap before EVERY test window, in calendar
   * sessions — the excluded sessions are named in the receipt */
  embargoSessions: number;
}

export const DEFAULT_EMBARGO_SESSIONS = 1;

/** One fold: boundaries on calendar truth, bars attached where
 * present, missing and embargoed sessions named. */
export interface Fold {
  role: "train" | "test";
  /** index among folds of the same role (0-based) */
  index: number;
  /** first session date of the window (inclusive) */
  startSession: string;
  /** last session date of the window (inclusive) */
  endSession: string;
  /** calendar sessions in the window */
  sessionCount: number;
  /** the dataset's bars present inside the window, ascending */
  barDates: string[];
  /** calendar sessions in the window with NO bar — counted and
   * named, never silent (the exclusions grammar) */
  missingSessionDates: string[];
  /** the embargoed sessions immediately before this window (test
   * folds only): excluded from both train and test, named */
  embargoedSessionDates: string[];
  /** the window did not receive its full configured length */
  partial: boolean;
}

export interface Folds {
  train: Fold;
  tests: Fold[];
  /** sessions after the last fold that belonged to no window and
   * no embargo — counted, never silently dropped */
  unusedTailSessionDates: string[];
}

export class FoldValidationError extends Error {}

function requirePositiveInt(name: string, n: number): void {
  if (!Number.isInteger(n) || n < 1) {
    throw new FoldValidationError(`${name} must be a positive integer (got ${n})`);
  }
}

function requireNonNegativeInt(name: string, n: number): void {
  if (!Number.isInteger(n) || n < 0) {
    throw new FoldValidationError(
      `${name} must be a non-negative integer (got ${n})`,);
  }
}

/**
 * Build the folds on the session timeline. Every window boundary
 * is a calendar session (the caller supplies the calendar's
 * truth); every bar must live on a session or the caller's inputs
 * disagree with the calendar (honest error, never a guess).
 */
export function buildFolds(input: {
  sessionDates: string[];
  barDates: string[];
  params: FoldParams;
}): Folds {
  const { sessionDates, barDates, params } = input;
  requirePositiveInt("trainSessions", params.trainSessions);
  requirePositiveInt("testSessions", params.testSessions);
  requireNonNegativeInt("embargoSessions", params.embargoSessions);

  for (let i = 1; i < sessionDates.length; i++) {
    if (sessionDates[i]! <= sessionDates[i - 1]!) {
      throw new FoldValidationError(
        `sessionDates are not strictly ascending at ${sessionDates[i]}`,);
    }
  }
  const sessionSet = new Set(sessionDates);
  const barSet = new Set(barDates);
  for (const d of barDates) {
    if (!sessionSet.has(d)) {
      throw new FoldValidationError(
        `bar date ${d} is not a calendar session in the supplied range — ` +
          "the dataset and the calendar disagree; refusing to fold on a guess",);
    }
  }

  const barsIn = (fromIdx: number, toIdx: number): string[] =>
    sessionDates
      .slice(fromIdx, toIdx)
      .filter((d) => barSet.has(d));

  const missingIn = (fromIdx: number, toIdx: number): string[] =>
    sessionDates.slice(fromIdx, toIdx).filter((d) => !barSet.has(d));

  const n = sessionDates.length;
  if (n < params.trainSessions + params.embargoSessions + params.testSessions) {
    throw new FoldValidationError(
      `not enough sessions for one fold: ${n} available, ` +
        `train (${params.trainSessions}) + embargo (${params.embargoSessions}) + ` +
        `one test window (${params.testSessions}) required`,);
  }

  const makeFold = (
    role: "train" | "test",
    index: number,
    fromIdx: number,
    toIdxExclusive: number,
    embargoFromIdx: number | null,): Fold => ({
    role,
    index,
    startSession: sessionDates[fromIdx]!,
    endSession: sessionDates[toIdxExclusive - 1]!,
    sessionCount: toIdxExclusive - fromIdx,
    barDates: barsIn(fromIdx, toIdxExclusive),
    missingSessionDates: missingIn(fromIdx, toIdxExclusive),
    embargoedSessionDates:
      embargoFromIdx === null
        ? []
 : sessionDates.slice(embargoFromIdx, fromIdx),
    partial:
      toIdxExclusive - fromIdx <
      (role === "train" ? params.trainSessions : params.testSessions),
  });

  const train = makeFold("train", 0, 0, params.trainSessions, null);

  const tests: Fold[] = [];
  let cursor = params.trainSessions;
  for (;;) {
    const embargoEnd = cursor + params.embargoSessions;
    const testEnd = embargoEnd + params.testSessions;
    if (testEnd > n && n - embargoEnd < 1) {
      // no room for even one test bar: the rest is unused tail
      break;
    }
    const clampedEnd = Math.min(testEnd, n);
    tests.push(
      makeFold("test", tests.length, embargoEnd, clampedEnd, cursor),);
    cursor = testEnd;
    if (cursor >= n) {
      cursor = n;
      break;
    }
  }

  const lastEnd =
    tests.length > 0
      ? params.trainSessions +
        tests.length * (params.embargoSessions + params.testSessions)
 : params.trainSessions;
  const unusedTailSessionDates =
    lastEnd < n && n - lastEnd < params.embargoSessions + 1
      ? sessionDates.slice(Math.min(lastEnd, n))
 : [];

  return { train, tests, unusedTailSessionDates };
}

// ---------------------------------------------------------------------------
// Per-window evaluation through the SHIPPED engine — one metrics
// truth (§47/§48); no parallel metrics path exists here.
// ---------------------------------------------------------------------------

export interface WindowResult {
  fold: Fold;
  /** null when the window had no bars to replay — the reason is
   * recorded, never silent */
  ran: boolean;
  notRunReason: string | null;
  /** the shipped engine's own receipt, verbatim (§47 data) */
  engineReceipt: BacktestReceipt | null;
  metrics: StatSet | null;
  drawdown: DrawdownStats | null;
  tradeCount: number;
}

export interface WalkforwardOutputs {
  windows: WindowResult[];
  /** aggregate COUNTS only — no averaged performance theater */
  totals: {
    trainTradeCount: number;
    testTradeCount: number;
    testWindowsRun: number;
    testWindowsNotRun: number;
    missingBarCount: number;
    embargoedSessionCount: number;
  };
}

export interface WalkforwardReceipt {
  engineVersion: string;
  backtestEngineVersion: string;
  configHash: string;
  /** the full walk-forward config, echoed verbatim — a run is
   * reconstructable from this + the dataset version */
  config: Record<string, unknown>;
  foldParams: FoldParams;
  folds: Folds;
  noFitting: true;
  noFittingSentence: string;
  /** calendar provenance: which exchange's truth bounded the folds */
  calendarExchange: string;
  /** session-range the calendar was asked for (provenance) */
  calendarRange: { start: string; end: string };
  /** bar dates that fell on NON-sessions: excluded from every fold,
   * counted and named (the exclusions grammar) */
  nonSessionBarDates: string[];
  nonSessionBarReason: string;
  /** determinism note rides the receipt verbatim */
  determinismNote: string;
}

export const DETERMINISM_NOTE =
  "byte-identical on re-run: the receipt and outputs are pure functions of " +
  "the config echo and the dataset version; they contain no timestamps";

/** The walk-forward config: the shipped backtester's inputs plus
 * the fold parameters. */
export interface WalkforwardConfig extends FoldParams {
  strategyVersionId: string;
  entrySignalVersionId: string;
  exitSignalVersionId: string;
  datasetId: string;
  datasetVersionId: string;
  datasetFingerprint: string;
  symbol: string;
  from: string | null;
  to: string | null;
  direction: "long" | "short";
  contracts: number;
  startingEquity: number;
  commissionRatePerContract: number;
  calendarExchange: string;
}

/** Canonical hash — the reproducibility key over EVERY input that
 * shapes the folds and their evaluation. */
export function walkforwardConfigHash(config: WalkforwardConfig): string {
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
    direction: config.direction,
    contracts: config.contracts,
    startingEquity: config.startingEquity,
    commissionRatePerContract: config.commissionRatePerContract,
    trainSessions: config.trainSessions,
    testSessions: config.testSessions,
    embargoSessions: config.embargoSessions,
    calendarExchange: config.calendarExchange,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/** Evaluate the folds: the SHIPPED engine runs per window. Pure
 * function of (bars, conditions, config). */
export function evaluateWalkforward(input: {
  sessionDates: string[];
  bars: BacktestBar[];
  entryCondition: Condition;
  exitCondition: Condition;
  /** the base backtest config; from/to are OVERWRITTEN per window
   * with the fold's session boundaries (calendar truth) */
  baseConfig: BacktestConfig;
  params: FoldParams;
}): { outputs: WalkforwardOutputs; receiptFolds: Folds } {
  const folds = buildFolds({
    sessionDates: input.sessionDates,
    barDates: input.bars.map((b) => b.date),
    params: input.params,
  });
  const barByDate = new Map(input.bars.map((b) => [b.date, b]));

  const runWindow = (fold: Fold): WindowResult => {
    const windowBars = fold.barDates
      .map((d) => barByDate.get(d)!)
      .filter((b): b is BacktestBar => b !== undefined);
    if (windowBars.length === 0) {
      return {
        fold,
        ran: false,
        notRunReason: `0 bars present in this window (${fold.missingSessionDates.length} of ` +
          `${fold.sessionCount} sessions have no bar) — the receipt lists each`,
        engineReceipt: null,
        metrics: null,
        drawdown: null,
        tradeCount: 0,
      };
    }
    const result = runBacktest(windowBars, input.entryCondition, input.exitCondition, {
      ...input.baseConfig,
      from: fold.startSession,
      to: fold.endSession,
    });
    return {
      fold,
      ran: true,
      notRunReason: null,
      engineReceipt: result.receipt,
      metrics: result.outputs.metrics,
      drawdown: result.outputs.drawdown,
      tradeCount: result.outputs.trades.length,
    };
  };

  const trainResult = runWindow(folds.train);
  const testResults = folds.tests.map(runWindow);
  const windows = [trainResult, ...testResults];

  const missingBarCount = windows.reduce(
    (s, w) => s + w.fold.missingSessionDates.length,
    0,);
  const embargoedSessionCount = testResults.reduce(
    (s, w) => s + w.fold.embargoedSessionDates.length,
    0,);
  const outputs: WalkforwardOutputs = {
    windows,
    totals: {
      trainTradeCount: trainResult.tradeCount,
      testTradeCount: testResults.reduce((s, w) => s + w.tradeCount, 0),
      testWindowsRun: testResults.filter((w) => w.ran).length,
      testWindowsNotRun: testResults.filter((w) => !w.ran).length,
      missingBarCount,
      embargoedSessionCount,
    },
  };
  return { outputs, receiptFolds: folds };
}

/** Assemble the full receipt (no timestamps — the determinism law). */
export function walkforwardReceipt(input: {
  config: WalkforwardConfig;
  folds: Folds;
  /** the session range the calendar was asked for (provenance) */
  calendarRange: { start: string; end: string };
  /** bar dates excluded for falling on non-sessions (repo seam) */
  nonSessionBarDates?: string[];
}): WalkforwardReceipt {
  return {
    engineVersion: WALKFORWARD_ENGINE_VERSION,
    backtestEngineVersion: BACKTEST_ENGINE_VERSION,
    configHash: walkforwardConfigHash(input.config),
    config: input.config as unknown as Record<string, unknown>,
    foldParams: {
      trainSessions: input.config.trainSessions,
      testSessions: input.config.testSessions,
      embargoSessions: input.config.embargoSessions,
    },
    folds: input.folds,
    noFitting: true,
    noFittingSentence: NO_FITTING_SENTENCE,
    calendarExchange: input.config.calendarExchange,
    calendarRange: input.calendarRange,
    nonSessionBarDates: [...(input.nonSessionBarDates ?? [])].sort(),
    nonSessionBarReason: NON_SESSION_BAR_REASON,
    determinismNote: DETERMINISM_NOTE,
  };
}
