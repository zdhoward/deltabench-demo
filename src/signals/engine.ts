/**
 * Signal engine — user-defined indicator rules over EOD bar series
 * (PRODUCT_SPEC §3.15).
 *
 * Compliance shape: every evaluation renders as "your rule fired:
 * <condition> on <symbol> as of <EOD timestamp>" — an observation of the
 * user's own criteria, never buy/sell language. The engine has no notion
 * of a recommendation; `describeCondition` produces factual statements.
 *
 * Cadence: evaluated on the daily EOD pull; bars are daily OHLCV. No
 * real-time streaming (honesty charter + data licensing).
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// Bar series
// ---------------------------------------------------------------------------

export const BarSchema = z.object({
  ts: z.date(),
  open: z.number().positive(),
  high: z.number().positive(),
  low: z.number().positive(),
  close: z.number().positive(),
  volume: z.number().nonnegative().default(0),
});
export type Bar = z.infer<typeof BarSchema>;

// ---------------------------------------------------------------------------
// Indicator primitives (pure functions over daily bars; last bar = latest EOD)
// ---------------------------------------------------------------------------

export function sma(bars: Bar[], period: number): number | null {
  if (period <= 0 || bars.length < period) return null;
  let sum = 0;
  for (let i = bars.length - period; i < bars.length; i++) sum += bars[i]!.close;
  return sum / period;
}

export function ema(bars: Bar[], period: number): number | null {
  if (period <= 0 || bars.length < period) return null;
  const k = 2 / (period + 1);
  let prev = bars[0]!.close;
  for (let i = 1; i < bars.length; i++) prev = bars[i]!.close * k + prev * (1 - k);
  return prev;
}

export function rsi(bars: Bar[], period = 14): number | null {
  if (bars.length < period + 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = bars.length - period; i < bars.length; i++) {
    const d = bars[i]!.close - bars[i - 1]!.close;
    if (d >= 0) gains += d;
    else losses -= d;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function atr(bars: Bar[], period = 14): number | null {
  if (bars.length < period + 1) return null;
  let sum = 0;
  for (let i = bars.length - period; i < bars.length; i++) {
    const b = bars[i]!;
    const p = bars[i - 1]!;
    sum += Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close));
  }
  return sum / period;
}

export function volumeZScore(bars: Bar[], period = 20): number | null {
  if (bars.length < period + 1 || period < 2) return null;
  const window = bars.slice(-period - 1, -1).map((b) => b.volume);
  const mean = window.reduce((s, v) => s + v, 0) / period;
  const variance = window.reduce((s, v) => s + (v - mean) ** 2, 0) / period;
  if (variance === 0) return null;
  return (bars[bars.length - 1]!.volume - mean) / Math.sqrt(variance);
}

export function rollingExtreme(
  bars: Bar[],
  lookback: number,): { high: number | null; low: number | null } {
  if (bars.length < 2 || lookback < 1) return { high: null, low: null };
  const window = bars.slice(Math.max(0, bars.length - 1 - lookback), -1);
  if (window.length === 0) return { high: null, low: null };
  return {
    high: Math.max(...window.map((b) => b.high)),
    low: Math.min(...window.map((b) => b.low)),
  };
}

export function gapPct(bars: Bar[]): number | null {
  if (bars.length < 2) return null;
  const prev = bars[bars.length - 2]!.close;
  return ((bars[bars.length - 1]!.open - prev) / prev) * 100;
}

export function changePct(bars: Bar[], period = 1): number | null {
  if (period <= 0 || bars.length < period + 1) return null;
  const prev = bars[bars.length - 1 - period]!.close;
  const last = bars[bars.length - 1]!.close;
  return ((last - prev) / prev) * 100;
}

// ---------------------------------------------------------------------------
// Rule schema — leaf conditions composed with AND/OR
// ---------------------------------------------------------------------------

export const ConditionSchema: z.ZodType<Condition, z.ZodTypeDef, unknown> = z.lazy(() =>
  z.union([
    z.object({ and: z.array(ConditionSchema).min(1) }),
    z.object({ or: z.array(ConditionSchema).min(1) }),
    z.object({
      indicator: IndicatorName,
      params: z.record(z.unknown()).default({}),
    }),
  ]),);

export const IndicatorName = z.enum([
  "close_below_sma",
  "close_above_sma",
  "close_below_ema",
  "close_above_ema",
  "rsi_above",
  "rsi_below",
  "atr_expansion",
  "volume_zscore_above",
  "new_high",
  "new_low",
  "gap_pct_above",
  "gap_pct_below",
  "change_pct_above",
  "change_pct_below",
]);
export type IndicatorName = z.infer<typeof IndicatorName>;

export type Condition =
  | { and: Condition[] }
  | { or: Condition[] }
  | { indicator: IndicatorName; params?: Record<string, unknown> };

export const SignalRuleSchema = z.object({
  id: z.string().min(1),
  symbol: z.string().min(1),
  name: z.string().min(1),
  condition: ConditionSchema,
  delivery: z.enum(["digest", "immediate"]).default("digest"),
  enabled: z.boolean().default(true),
});
export type SignalRule = z.infer<typeof SignalRuleSchema>;

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

export interface LeafResult {
  fired: boolean;
  describe: string;
  insufficientData: boolean;
}

function num(params: Record<string, unknown>, key: string, fallback: number): number {
  const v = params[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function evalLeaf(c: { indicator: IndicatorName; params?: Record<string, unknown> }, bars: Bar[]): LeafResult {
  const p = c.params ?? {};
  const last = bars[bars.length - 1] ?? null;
  if (!last) return { fired: false, describe: "no bars", insufficientData: true };
  const ts = last.ts.toISOString().slice(0, 10);

  switch (c.indicator) {
    case "close_below_sma":
    case "close_above_sma": {
      const period = Math.trunc(num(p, "period", 50));
      const v = sma(bars, period);
      if (v === null) return { fired: false, describe: `SMA(${period}) needs ${period} bars`, insufficientData: true };
      const fired = c.indicator === "close_below_sma" ? last.close < v : last.close > v;
      return {
        fired,
        describe: `close ${last.close.toFixed(2)} ${last.close < v ? "<" : last.close > v ? ">" : "="} ${period}-day SMA ${v.toFixed(2)} as of ${ts}`,
        insufficientData: false,
      };
    }
    case "close_below_ema":
    case "close_above_ema": {
      const period = Math.trunc(num(p, "period", 21));
      const v = ema(bars, period);
      if (v === null) return { fired: false, describe: `EMA(${period}) needs ${period} bars`, insufficientData: true };
      const fired = c.indicator === "close_below_ema" ? last.close < v : last.close > v;
      return {
        fired,
        describe: `close ${last.close.toFixed(2)} ${last.close < v ? "<" : last.close > v ? ">" : "="} ${period}-day EMA ${v.toFixed(2)} as of ${ts}`,
        insufficientData: false,
      };
    }
    case "rsi_above":
    case "rsi_below": {
      const threshold = num(p, "threshold", c.indicator === "rsi_above" ? 70 : 30);
      const period = Math.trunc(num(p, "period", 14));
      const v = rsi(bars, period);
      if (v === null) return { fired: false, describe: `RSI(${period}) needs ${period + 1} bars`, insufficientData: true };
      const fired = c.indicator === "rsi_above" ? v > threshold : v < threshold;
      return {
        fired,
        describe: `RSI(${period}) ${v.toFixed(1)} ${c.indicator === "rsi_above" ? ">" : "<"} ${threshold} as of ${ts}`,
        insufficientData: false,
      };
    }
    case "atr_expansion": {
      const period = Math.trunc(num(p, "period", 14));
      const multiple = num(p, "multiple", 1.5);
      const v = atr(bars, period);
      if (v === null || bars.length < period * 2 + 1) {
        return { fired: false, describe: `ATR(${period}) expansion needs ${period * 2 + 1} bars`, insufficientData: true };
      }
      const window = bars.slice(0, -1);
      const baseline = atr(window, period);
      if (baseline === null || baseline === 0) return { fired: false, describe: "ATR baseline unavailable", insufficientData: true };
      const fired = v / baseline >= multiple;
      return {
        fired,
        describe: `ATR(${period}) ${v.toFixed(2)} is ${(v / baseline).toFixed(2)}× its ${period}-bar average (${baseline.toFixed(2)}) as of ${ts}`,
        insufficientData: false,
      };
    }
    case "volume_zscore_above": {
      const period = Math.trunc(num(p, "period", 20));
      const threshold = num(p, "threshold", 2);
      const v = volumeZScore(bars, period);
      if (v === null) return { fired: false, describe: `volume z-score needs ${period + 1} bars`, insufficientData: true };
      const fired = v > threshold;
      return {
        fired,
        describe: `volume z-score ${v.toFixed(2)} > ${threshold} (vs ${period}-day average) as of ${ts}`,
        insufficientData: false,
      };
    }
    case "new_high":
    case "new_low": {
      const lookback = Math.trunc(num(p, "lookback", 20));
      const { high, low } = rollingExtreme(bars, lookback);
      if (high === null || low === null) return { fired: false, describe: "extreme scan needs prior bars", insufficientData: true };
      const isHigh = c.indicator === "new_high";
      const fired = isHigh ? last.close > high : last.close < low;
      return {
        fired,
        describe: fired
          ? `close ${last.close.toFixed(2)} made a new ${lookback}-day ${isHigh ? "high" : "low"} as of ${ts}`
 : `no new ${lookback}-day ${isHigh ? "high" : "low"} (prior: ${(isHigh ? high : low).toFixed(2)}) as of ${ts}`,
        insufficientData: false,
      };
    }
    case "gap_pct_above":
    case "gap_pct_below": {
      const threshold = num(p, "threshold", 1);
      const v = gapPct(bars);
      if (v === null) return { fired: false, describe: "gap needs a prior close", insufficientData: true };
      const fired = c.indicator === "gap_pct_above" ? v > threshold : v < -threshold;
      return {
        fired,
        describe: `gapped ${v >= 0 ? "up" : "down"} ${v.toFixed(2)}% vs prior close (threshold ${threshold}%) as of ${ts}`,
        insufficientData: false,
      };
    }
    case "change_pct_above":
    case "change_pct_below": {
      const threshold = num(p, "threshold", 1);
      const period = Math.trunc(num(p, "period", 1));
      const v = changePct(bars, period);
      if (v === null) return { fired: false, describe: "change needs a prior close", insufficientData: true };
      const fired = c.indicator === "change_pct_above" ? v > threshold : v < -threshold;
      return {
        fired,
        describe: `${period}-day change ${v >= 0 ? "+" : ""}${v.toFixed(2)}% vs threshold ${threshold}% as of ${ts}`,
        insufficientData: false,
      };
    }
  }
}

export interface ConditionResult {
  fired: boolean;
  describe: string;
  insufficientData: boolean;
}

export function evaluateCondition(c: Condition, bars: Bar[]): ConditionResult {
  if ("and" in c || "or" in c) {
    const results = (("and" in c ? c.and : c.or) as Condition[]).map((sub) =>
      evaluateCondition(sub, bars),);
    const isAnd = "and" in c;
    const fired = isAnd ? results.every((r) => r.fired) : results.some((r) => r.fired);
    const parts = (isAnd ? results : results.filter((r) => r.fired)).map((r) =>
      results.length > 1 ? `(${r.describe})` : r.describe,);
    const describe = parts.join(isAnd ? " and " : " or ");
    return {
      fired,
      describe,
      insufficientData: results.some((r) => r.insufficientData),
    };
  }
  const leaf = evalLeaf(c, bars);
  return leaf;
}

export interface SignalVerdict {
  ruleId: string;
  symbol: string;
  fired: boolean;
  insufficientData: boolean;
  /** Compliant rendering: "your rule fired: ... on <symbol> as of <EOD>". */
  message: string;
  detail: string;
  delivery: "digest" | "immediate";
  asOf: Date | null;
}

export function evaluateSignal(rule: SignalRule, bars: Bar[]): SignalVerdict {
  const result = evaluateCondition(rule.condition, bars);
  const asOf = bars.length > 0 ? bars[bars.length - 1]!.ts : null;
  const fired = rule.enabled && result.fired && !result.insufficientData;
  return {
    ruleId: rule.id,
    symbol: rule.symbol,
    fired,
    insufficientData: result.insufficientData,
    message: fired
      ? `your rule fired: ${result.describe} on ${rule.symbol}`
 : `your rule did not fire on ${rule.symbol} (${result.describe})`,
    detail: result.describe,
    delivery: rule.delivery,
    asOf,
  };
}

export function evaluateSignals(rules: SignalRule[], barsBySymbol: Map<string, Bar[]>): SignalVerdict[] {
  return rules
    .filter((r) => r.enabled)
    .map((r) => {
      const bars = barsBySymbol.get(r.symbol) ?? [];
      return evaluateSignal(r, bars);
    });
}

// ---------------------------------------------------------------------------
// Tier gating (§3.15: VIP unlimited; Pro preview = 1 active rule, no email)
// ---------------------------------------------------------------------------

export const SIGNAL_TIER_LIMITS = {
  free: 0,
  pro: 1,
  vip: Number.POSITIVE_INFINITY,
} as const;
export type SignalTier = keyof typeof SIGNAL_TIER_LIMITS;

export function checkSignalTier(
  tier: SignalTier,
  activeRules: number,): { allowed: boolean; emailDelivery: boolean; reason: string } {
  const limit = SIGNAL_TIER_LIMITS[tier];
  if (activeRules > limit) {
    return {
      allowed: false,
      emailDelivery: false,
      reason:
        tier === "vip"
          ? "unlimited"
 : `${tier} tier allows ${limit} active signal rule${limit === 1 ? "" : "s"} — upgrade to VIP for unlimited rules and email delivery`,
    };
  }
  return {
    allowed: true,
    emailDelivery: tier === "vip",
    reason: tier === "vip" ? "unlimited rules, email delivery enabled" : `${tier} tier: ${limit} rule(s), in-app only`,
  };
}
