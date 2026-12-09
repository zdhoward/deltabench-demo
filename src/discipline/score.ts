/**
 * Discipline system — ranks + composite Discipline Score (PRODUCT_SPEC §3.11).
 *
 * Mechanical core per spec:
 *  - Discipline points earned for PROCESS, not profits: journaling daily,
 *    debriefs, rule compliance, tagging, streaks. Losing money while following
 *    the plan earns points; winning while breaking rules earns none.
 *  - 8 ranks with point thresholds; rank-up moments feed shareable cards.
 *  - Composite 0–100 Discipline Score with radar breakdown across the 5
 *    committed dimensions.
 *
 * DD9 (discipline & themes) is open; rank names + exact point weights get
 * finalized there. Thresholds below are the mechanical defaults.
 */

export interface DisciplineInputs {
  /** Trading days in the scoring window that have ≥1 journal entry. */
  daysJournaled: number;
  /** Total trading days in the window. */
  totalDays: number;
  /** Completed session debriefs in the window. */
  debriefsCompleted: number;
  /** Closed trades with ≥1 user/journal tag applied. */
  tradesTagged: number;
  /** Total closed trades in the window. */
  totalTrades: number;
  /** Trades that fully complied with enabled rules. */
  rulesCompliantTrades: number;
  /** Trades that broke rules (any violation). */
  rulesBrokenTrades: number;
  /** Consecutive current journaling streak (days). */
  journalingStreak: number;
  /** Daily loss-limit breaches in the window (drawdown behavior input). */
  dailyLossBreaches: number;
  /** Expectancy of trades entered within 60 min after a loss (null = no data). */
  afterLossExpectancy: number | null;
  /** Expectancy of all other trades. */
  restExpectancy: number | null;
  /** Max drawdown fraction observed in window (0–1). */
  maxDrawdownFrac: number;
  /** Position-size coefficient of variation (stddev/mean of qty); null = no data. */
  sizeVariation: number | null;
}

export interface RadarDimension {
  key: string;
  label: string;
  score: number; // 0–100
}

export interface DisciplineScoreResult {
  score: number; // composite 0–100
  radar: RadarDimension[];
  /** Raw discipline points this window (before rank thresholds). */
  points: number;
  rank: RankInfo;
}

// ---------------------------------------------------------------------------
// Discipline points — process, not profits
// ---------------------------------------------------------------------------

export interface PointWeights {
  perDayJournaled: number;
  perDebrief: number;
  perCompliantTrade: number;
  perTaggedTrade: number;
  streakBonusPer7Days: number;
  /** Hard cap so tag-spam can't farm points. */
  perWindowMax: number;
}

export const DEFAULT_POINT_WEIGHTS: PointWeights = {
  perDayJournaled: 10,
  perDebrief: 15,
  perCompliantTrade: 2,
  perTaggedTrade: 2,
  streakBonusPer7Days: 20,
  perWindowMax: 2000,
};

export function disciplinePoints(
  inputs: DisciplineInputs,
  weights: PointWeights = DEFAULT_POINT_WEIGHTS,): number {
  // Process-only: profitable-but-rule-breaking trades earn NOTHING (spec).
  // Losing-while-compliant still earns via perCompliantTrade (it counts
  // compliance, not P&L).
  let points = 0;
  points += inputs.daysJournaled * weights.perDayJournaled;
  points += inputs.debriefsCompleted * weights.perDebrief;
  points += inputs.rulesCompliantTrades * weights.perCompliantTrade;
  points += inputs.tradesTagged * weights.perTaggedTrade;
  // streak bonus: every full 7-day journaling streak adds a bonus
  points += Math.floor(inputs.journalingStreak / 7) * weights.streakBonusPer7Days;
  return Math.min(points, weights.perWindowMax);
}

// ---------------------------------------------------------------------------
// Ranks — 8 tiers, our own names
// ---------------------------------------------------------------------------

export interface RankInfo {
  level: number; // 1–8
  name: string;
  /** Points required to reach this rank. */
  threshold: number;
  nextThreshold: number | null;
  /** Progress 0–1 toward the next rank. */
  progress: number;
}

const RANKS: Array<{ name: string; threshold: number }> = [
  { name: "Spectator", threshold: 0 },
  { name: "Apprentice", threshold: 300 },
  { name: "Practitioner", threshold: 800 },
  { name: "Consistent", threshold: 1600 },
  { name: "Professional", threshold: 2800 },
  { name: "Edge Keeper", threshold: 4400 },
  { name: "Institutional", threshold: 6800 },
  { name: "Market Master", threshold: 10_000 },
];

export function rankFor(points: number): RankInfo {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) {
    if (points >= RANKS[i]!.threshold) idx = i;
  }
  const rank = RANKS[idx]!;
  const next = RANKS[idx + 1] ?? null;
  const progress = next
    ? (points - rank.threshold) / (next.threshold - rank.threshold)
 : 1;
  return {
    level: idx + 1,
    name: rank.name,
    threshold: rank.threshold,
    nextThreshold: next?.threshold ?? null,
    progress: Math.max(0, Math.min(1, progress)),
  };
}

// ---------------------------------------------------------------------------
// Composite Discipline Score with radar breakdown (0–100 each)
// ---------------------------------------------------------------------------

function clamp100(x: number): number {
  return Math.max(0, Math.min(100, Math.round(x)));
}

export function computeDisciplineScore(inputs: DisciplineInputs): DisciplineScoreResult {
  // 1. Rule compliance
  const compliance =
    inputs.rulesCompliantTrades + inputs.rulesBrokenTrades > 0
      ? (inputs.rulesCompliantTrades /
          (inputs.rulesCompliantTrades + inputs.rulesBrokenTrades)) *
        100
 : 100; // no rules configured → neutral 100? No: score data-quality honestly.
  const complianceScore =
    inputs.rulesCompliantTrades + inputs.rulesBrokenTrades > 0 ? clamp100(compliance) : 50;

  // 2. Journaling consistency
  const journaling =
    inputs.totalDays > 0 ? (inputs.daysJournaled / inputs.totalDays) * 100 : 0;
  const journalingScore = clamp100(journaling);

  // 3. Risk consistency (position sizing discipline): lower CV → higher score.
  //    CV 0 → 100; CV ≥ 1.0 → 0. No data → 50 (neutral, disclosed).
  const riskScore =
    inputs.sizeVariation === null
      ? 50
 : clamp100(100 * (1 - Math.min(1, inputs.sizeVariation)));

  // 4. Drawdown behavior: 0 drawdown → 100; each daily-loss breach −25; and
  //    deeper max drawdown scales down linearly (25% DD → 50).
  const ddFracPenalty = inputs.maxDrawdownFrac * 200; // 0.25 → 50
  const drawdownScore = clamp100(
    100 - ddFracPenalty - inputs.dailyLossBreaches * 25,);

  // 5. Recovery-after-loss behavior: after-loss expectancy ≥ rest → 100;
  //    worse → scaled by gap; no data → 50.
  let recoveryScore = 50;
  if (
    inputs.afterLossExpectancy !== null &&
    inputs.restExpectancy !== null) {
    const scale = Math.max(1, Math.abs(inputs.restExpectancy));
    const delta = (inputs.afterLossExpectancy - inputs.restExpectancy) / scale;
    recoveryScore = clamp100(50 + delta * 100);
  }

  // Composite: equal weights across the 5 radar dimensions (DD9 may tune).
  const score = clamp100(
    (complianceScore + journalingScore + riskScore + drawdownScore + recoveryScore) / 5,);

  const points = disciplinePoints(inputs);
  return {
    score,
    radar: [
      { key: "compliance", label: "Rule compliance", score: complianceScore },
      { key: "journaling", label: "Journaling consistency", score: journalingScore },
      { key: "risk", label: "Risk consistency", score: riskScore },
      { key: "drawdown", label: "Drawdown behavior", score: drawdownScore },
      { key: "recovery", label: "Recovery after loss", score: recoveryScore },
    ],
    points,
    rank: rankFor(points),
  };
}
