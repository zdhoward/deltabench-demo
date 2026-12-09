/**
 * Signal tester engine (v0.3 slice-04, master direction §8/§14/§21-22/
 * §47/§54): deterministic historical replay of a shipped SignalVersion's
 * trigger conditions over engine-loaded OHLCV bars — "does this event
 * carry information", the INFORMATION-CONTENT framing. Outputs are
 * forward returns, outcome distributions, hit rates, and excursions —
 * NEVER system profitability; no profit framing exists on this
 * surface (the product law).
 *
 * Everything that could be silently assumed is computed
 * engine-deterministically and recorded IN the receipt: bucket
 * definitions, distribution bins, horizon semantics, and the
 * exclusions law (§47) — events whose forward window falls past the
 * data are EXCLUDED WITH COUNTS, never zero-filled. A run is a pure
 * function of (bars, condition, config): the same config produces
 * byte-identical outputs (the reproducibility proof).
 */
import { createHash } from "node:crypto";
import {
  ConditionSchema,
  atr,
  evaluateCondition,
  type Bar,
  type Condition,
} from "./engine.js";

/** The planner-ruled default horizon set (rulings 2026-10-02). */
export const DEFAULT_HORIZONS = [1, 5, 20, "eod"] as const;
export type Horizon = number | "eod";

/** Deterministic relative-return distribution bins — in the receipt. */
export const DISTRIBUTION_BINS = [
  { label: "< -5%", min: -Infinity, max: -0.05 },
  { label: "-5% to -2%", min: -0.05, max: -0.02 },
  { label: "-2% to 0%", min: -0.02, max: 0 },
  { label: "0% to +2%", min: 0, max: 0.02 },
  { label: "+2% to +5%", min: 0.02, max: 0.05 },
  { label: "> +5%", min: 0.05, max: Infinity },
] as const;

/** The engine version stamped on receipts — bump when output
 * semantics change so historical runs stay explainable. */
export const TESTER_ENGINE_VERSION = "1.0.0";

export interface TesterBar {
  date: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TestConfig {
  definitionId: string;
  versionId: string;
  versionNumber: number;
  datasetId: string;
  datasetVersionId: string;
  datasetFingerprint: string;
  symbol: string;
  from: string | null;
  to: string | null;
  horizons: Horizon[];
}

/** Canonical config hash — the reproducibility key: identical config →
 * identical hash → identical outputs. */
export function configHash(config: TestConfig): string {
  const canonical = JSON.stringify({
    definitionId: config.definitionId,
    versionId: config.versionId,
    datasetId: config.datasetId,
    datasetVersionId: config.datasetVersionId,
    datasetFingerprint: config.datasetFingerprint,
    symbol: config.symbol,
    from: config.from,
    to: config.to,
    horizons: config.horizons,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export interface HorizonStat {
  /** complete observations at this horizon (excluded ones counted in
   * the receipt, never zero-filled) */
  n: number;
  meanForwardReturn: number;
  medianForwardReturn: number;
  stdForwardReturn: number;
  /** share of events with a positive forward return — "hit rate"
   * (information content), never "win rate" (profitability) */
  hitRate: number;
  meanFavorableExcursion: number;
  meanAdverseExcursion: number;
  distribution: { label: string; count: number }[];
}

export interface BucketStat {
  n: number;
  meanForwardReturn: number;
  hitRate: number;
}

export interface TestOutputs {
  eventCount: number;
  byHorizon: Record<string, HorizonStat>;
  atrTerciles: Record<"low" | "mid" | "high", BucketStat> | null;
  trendRange: Record<"trend" | "range", BucketStat> | null;
}

export interface TestReceipt {
  engineVersion: string;
  configHash: string;
  horizons: Horizon[];
  horizonSemantics: Record<string, string>;
  distributionBins: { label: string; min: string; max: string }[];
  bucketDefinitions: {
    atrTerciles: string;
    trendRange: string;
    excursionBasis: string;
  };
  insufficientDataSkipped: number;
  excludedByHorizon: Record<string, number>;
  evaluatedEvents: number;
}

export interface TestResult {
  outputs: TestOutputs;
  receipt: TestReceipt;
}

/** Parse the version's stored trigger conditions against the engine
 * grammar — the placeholder gets semantics HERE or an honest error. */
export function parseTriggerConditions(raw: unknown): Condition {
  const parsed = ConditionSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      "the signal version's triggerConditions do not parse against the evaluation grammar — no replay is possible without guessing",);
  }
  return parsed.data;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function mean(xs: number[]): number {
  return xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
}

function std(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) * (x - m))));
}

function toEngineBars(bars: TesterBar[]): Bar[] {
  return bars.map((b) => ({
    symbol: "",
    ts: new Date(`${b.date}T00:00:00Z`),
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
  }));
}

/** The index of the last bar of the NEXT calendar day after i (the
 * EOD horizon); -1 when the next day has no bars (an exclusion). */
function nextDayCloseIndex(bars: TesterBar[], i: number): number {
  const day = bars[i]!.date;
  for (let j = i + 1; j < bars.length; j++) {
    if (bars[j]!.date > day) {
      // find the last bar of that next present day
      let k = j;
      while (k + 1 < bars.length && bars[k + 1]!.date === bars[j]!.date) k++;
      return k;
    }
    if (bars[j]!.date < day) continue;
  }
  return -1;
}

interface Event {
  index: number;
  atrRatio: number;
  drift: number;
}

/**
 * The replay: pure function of (bars, condition, config) → outputs +
 * receipt. Same inputs → byte-identical outputs.
 */
export function runSignalTest(
  barsIn: TesterBar[],
  conditionRaw: unknown,
  config: TestConfig,): TestResult {
  const condition = parseTriggerConditions(conditionRaw);
  const bars = barsIn.filter((b) => {
    if (config.from !== null && b.date < config.from) return false;
    if (config.to !== null && b.date > config.to) return false;
    return true;
  });
  const engineBars = toEngineBars(bars);

  // replay: evaluate the condition at every bar (prefix window)
  const events: Event[] = [];
  let insufficientDataSkipped = 0;
  for (let i = 0; i < bars.length; i++) {
    const window = engineBars.slice(0, i + 1);
    const res = evaluateCondition(condition, window);
    if (res.insufficientData) {
      insufficientDataSkipped++;
      continue;
    }
    if (res.fired) {
      events.push({
        index: i,
        atrRatio: atrValue(engineBars, i),
        drift: drift200(engineBars, i),
      });
    }
  }

  // bucket inputs computed over EVENTS (deterministic, in receipt)
  const driftAbs = events.map((e) => Math.abs(e.drift)).sort((a, b) => a - b);
  const driftMedian = median(driftAbs);

  const excludedByHorizon: Record<string, number> = {};
  const byHorizon: Record<string, HorizonStat> = {};
  for (const h of config.horizons) {
    const key = String(h);
    const returns: number[] = [];
    const favs: number[] = [];
    const advs: number[] = [];
    let excluded = 0;
    for (const e of events) {
      const hi = horizonIndex(bars, e.index, h);
      if (hi < 0 || hi >= bars.length) {
        excluded++; // data gap / trailing edge — excluded, counted
        continue;
      }
      const base = bars[e.index]!.close;
      returns.push(bars[hi]!.close / base - 1);
      const window = bars.slice(e.index + 1, hi + 1);
      if (window.length > 0) {
        favs.push((Math.max(...window.map((b) => b.high)) - base) / base);
        advs.push((Math.min(...window.map((b) => b.low)) - base) / base);
      } else {
        favs.push(0);
        advs.push(0);
      }
    }
    excludedByHorizon[key] = excluded;
    byHorizon[key] = {
      n: returns.length,
      meanForwardReturn: round(mean(returns)),
      medianForwardReturn: round(median(returns)),
      stdForwardReturn: round(std(returns)),
      hitRate: returns.length === 0 ? 0 : round(returns.filter((r) => r > 0).length / returns.length),
      meanFavorableExcursion: round(mean(favs)),
      meanAdverseExcursion: round(mean(advs)),
      distribution: DISTRIBUTION_BINS.map((bin) => ({
        label: bin.label,
        count: returns.filter((r) => r >= bin.min && r < bin.max).length,
      })),
    };
  }

  // ATR terciles over events (equal-count thirds; null when < 3 events)
  let atrTerciles: TestOutputs["atrTerciles"] = null;
  if (events.length >= 3) {
    const sorted = [...events].sort((a, b) => a.atrRatio - b.atrRatio);
    const third = Math.ceil(sorted.length / 3);
    const groups: Record<"low" | "mid" | "high", Event[]> = {
      low: sorted.slice(0, third),
      mid: sorted.slice(third, sorted.length - third),
      high: sorted.slice(sorted.length - third),
    };
    atrTerciles = bucketStat(bars, groups, config.horizons[0] ?? 1);
  }

  // trend/range at the dataset-wide median |drift| (in receipt)
  let trendRange: TestOutputs["trendRange"] = null;
  if (events.length > 0 && driftMedian > 0) {
    const groups: Record<"trend" | "range", Event[]> = { trend: [], range: [] };
    for (const e of events) {
      (Math.abs(e.drift) > driftMedian ? groups.trend : groups.range).push(e);
    }
    trendRange = bucketStat(bars, groups, config.horizons[0] ?? 1);
  }

  return {
    outputs: {
      eventCount: events.length,
      byHorizon,
      atrTerciles,
      trendRange,
    },
    receipt: {
      engineVersion: TESTER_ENGINE_VERSION,
      configHash: configHash(config),
      horizons: config.horizons,
      horizonSemantics: {
        "1": "forward return to the close 1 bar after the event",
        "5": "forward return to the close 5 bars after the event",
        "20": "forward return to the close 20 bars after the event",
        eod: "forward return to the close of the LAST bar of the NEXT calendar day (equals the 1-bar horizon on end-of-day data — stated, not hidden)",
      },
      distributionBins: DISTRIBUTION_BINS.map((b) => ({
        label: b.label,
        min: b.min === -Infinity ? "-∞" : String(b.min),
        max: b.max === Infinity ? "+∞" : String(b.max),
      })),
      bucketDefinitions: {
        atrTerciles: "events sorted by ATR(14)/close, split into equal-count thirds (low/mid/high)",
        trendRange: "200-bar relative per-bar drift (close[i]−close[i−199])/199/close; |drift| above the dataset-wide median |drift| = trend, else range",
        excursionBasis: "max window high / min window low vs the event close, over the forward window (bars i+1..horizon)",
      },
      insufficientDataSkipped,
      excludedByHorizon,
      evaluatedEvents: events.length,
    },
  };
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------


function horizonIndex(bars: TesterBar[], i: number, h: Horizon): number {
  if (h === "eod") return nextDayCloseIndex(bars, i);
  return i + h;
}

function atrValue(engineBars: Bar[], i: number): number {
  const window = engineBars.slice(Math.max(0, i - 14), i + 1);
  const v = atr(window, 14);
  const close = engineBars[i]!.close;
  return v === null || close === 0 ? 0 : v / close;
}

function drift200(engineBars: Bar[], i: number): number {
  if (i < 199) return 0;
  const now = engineBars[i]!.close;
  const then = engineBars[i - 199]!.close;
  return (now - then) / 199 / now;
}

function bucketStat(
  bars: TesterBar[],
  groups: Record<string, Event[]>,
  h: Horizon,): Record<string, BucketStat> {
  const out: Record<string, BucketStat> = {};
  for (const [name, events] of Object.entries(groups)) {
    const returns: number[] = [];
    for (const e of events) {
      const hi = horizonIndex(bars, e.index, h);
      if (hi < 0 || hi >= bars.length) continue;
      returns.push(bars[hi]!.close / bars[e.index]!.close - 1);
    }
    out[name] = {
      n: returns.length,
      meanForwardReturn: round(mean(returns)),
      hitRate: returns.length === 0 ? 0 : round(returns.filter((r) => r > 0).length / returns.length),
    };
  }
  return out;
}

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
