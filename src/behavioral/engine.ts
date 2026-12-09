import type { Trade } from "../domain/types.js";
import { computeStats, type StatSet } from "../metrics/catalog.js";

export type TagSource = "user" | "journal" | "strategy";

export interface TagAssociation {
  tradeId: string;
  tag: string;
  source: TagSource;
}

/** DIVE6 §1: user-applied > journal-linked > strategy — resolve conflicts by priority. */
export function resolveTradeTags(
  associations: TagAssociation[],): Map<string, Map<string, TagSource>> {
  const byTrade = new Map<string, Map<string, TagSource>>();
  for (const a of associations) {
    let tags = byTrade.get(a.tradeId);
    if (!tags) {
      tags = new Map();
      byTrade.set(a.tradeId, tags);
    }
    const existing = tags.get(a.tag);
    if (existing === undefined || priority(a.source) > priority(existing)) {
      tags.set(a.tag, a.source);
    }
  }
  return byTrade;
}

function priority(source: TagSource): number {
  return source === "user" ? 3 : source === "journal" ? 2 : 1;
}

export interface TagCell {
  tag: string;
  n: number;
  stats: StatSet;
  /** N<10 → stats shown but flagged; AI narration requires N≥30 (validator side). */
  lowSampleBadge: boolean;
  narratable: boolean;
  /** Expectancy of trades WITHOUT this tag — elimination only, never re-entry simulation. */
  expectancyWithoutTag: number | null;
  nWithoutTag: number;
  expectancyDelta: number | null;
}

export interface TagPerformanceResult {
  cells: TagCell[];
  /** Tags with N<3 aggregate here instead of individual cells. */
  other: TagCell | null;
}

/**
 * DIVE6 §1 tag↔performance: group closed trades by tag membership, full DIVE3
 * stat set per tag, min-N guardrails per cell, what-if elimination alongside.
 */
export function tagPerformance(
  trades: Trade[],
  associations: TagAssociation[],): TagPerformanceResult {
  const tagsByTrade = resolveTradeTags(associations);
  const allStats = computeStats(trades);
  const globalExpectancy = allStats.expectancyDollars;

  const tags = new Set<string>();
  for (const t of trades) {
    const tradeTags = tagsByTrade.get(t.id);
    if (tradeTags) for (const tag of tradeTags.keys()) tags.add(tag);
  }

  const cells: TagCell[] = [];
  const otherTrades: Trade[] = [];
  const otherTags: string[] = [];

  for (const tag of tags) {
    const withTag = trades.filter((t) => tagsByTrade.get(t.id)?.has(tag));
    const withoutTag = trades.filter((t) => !tagsByTrade.get(t.id)?.has(tag));
    if (withTag.length < 3) {
      for (const t of withTag) if (!otherTrades.includes(t)) otherTrades.push(t);
      otherTags.push(tag);
      continue;
    }
    const withStats = computeStats(withTag);
    const withoutStats = computeStats(withoutTag);
    const expWithout = withoutStats.expectancyDollars;
    cells.push({
      tag,
      n: withTag.length,
      stats: withStats,
      lowSampleBadge: withTag.length < 10,
      narratable: withTag.length >= 30,
      expectancyWithoutTag: expWithout,
      nWithoutTag: withoutTag.length,
      expectancyDelta:
        globalExpectancy !== null &&
        withStats.expectancyDollars !== null &&
        expWithout !== null
          ? withStats.expectancyDollars - expWithout
 : null,
    });
  }

  let other: TagCell | null = null;
  if (otherTrades.length > 0) {
    const otherStats = computeStats(otherTrades);
    const otherIds = new Set(otherTrades.map((t) => t.id));
    const without = trades.filter((t) => !otherIds.has(t.id));
    const expWithout = computeStats(without).expectancyDollars;
    other = {
      tag: `other (${otherTags.sort().join(", ")})`,
      n: otherTrades.length,
      stats: otherStats,
      lowSampleBadge: otherTrades.length < 10,
      narratable: otherTrades.length >= 30,
      expectancyWithoutTag: expWithout,
      nWithoutTag: without.length,
      expectancyDelta:
        otherStats.expectancyDollars !== null && expWithout !== null
          ? otherStats.expectancyDollars - expWithout
 : null,
    };
  }

  cells.sort((a, b) => b.stats.netPnl - a.stats.netPnl);
  return { cells, other };
}

export interface MistakeCostRow {
  tag: string;
  occurrences: number;
  totalCost: number; // Σ net_pnl of trades carrying the mistake (typically negative)
  costPerOccurrence: number;
  /** % of gross losses attributable to mistake-tagged trades. */
  pctOfGrossLosses: number | null;
  /** 4-week rolling cost per occurrence vs all-time. */
  recentCostPerOccurrence: number | null;
  recentOccurrences: number;
}

/** DIVE6 §1 mistake-cost table. */
export function mistakeCostTable(
  trades: Trade[],
  associations: TagAssociation[],
  mistakeTags: readonly string[],
  now: Date,): MistakeCostRow[] {
  const tagsByTrade = resolveTradeTags(associations);
  const grossLosses = trades
    .filter((t) => t.netPnl < 0)
    .reduce((s, t) => s + Math.abs(t.netPnl), 0);
  const fourWeeksAgo = new Date(now.getTime() - 28 * 24 * 60 * 60 * 1000);

  const rows: MistakeCostRow[] = [];
  for (const tag of mistakeTags) {
    const tagged = trades.filter((t) => tagsByTrade.get(t.id)?.has(tag));
    if (tagged.length === 0) continue;
    const totalCost = tagged.reduce((s, t) => s + t.netPnl, 0);
    const recent = tagged.filter((t) => t.exitTs >= fourWeeksAgo);
    rows.push({
      tag,
      occurrences: tagged.length,
      totalCost,
      costPerOccurrence: totalCost / tagged.length,
      pctOfGrossLosses:
        grossLosses > 0
          ? (Math.abs(
              tagged.reduce((s, t) => s + Math.min(0, t.netPnl), 0),) /
              grossLosses) *
            100
 : null,
      recentCostPerOccurrence:
        recent.length > 0 ? recent.reduce((s, t) => s + t.netPnl, 0) / recent.length : null,
      recentOccurrences: recent.length,
    });
  }
  rows.sort((a, b) => a.totalCost - b.totalCost);
  return rows;
}

export interface ConvictionBucket {
  label: string;
  n: number;
  winRate: number | null;
  /** True when the bucket was pooled with other low-N buckets (N<5). */
  merged: boolean;
}

const CONVICTION_BUCKET_RANGES = [
  { label: "1-3", min: 1, max: 3 },
  { label: "4-6", min: 4, max: 6 },
  { label: "7-8", min: 7, max: 8 },
  { label: "9-10", min: 9, max: 10 },
] as const;

/** DIVE6 §1 conviction calibration; buckets with N<5 pool into a "merged" row. */
export function convictionCalibration(
  trades: Trade[],
  convictionByTrade: Map<string, number>,): ConvictionBucket[] {
  const out: ConvictionBucket[] = [];
  let pooled: Trade[] = [];
  for (const range of CONVICTION_BUCKET_RANGES) {
    const bucketTrades = trades.filter((t) => {
      const c = convictionByTrade.get(t.id);
      return c !== undefined && c >= range.min && c <= range.max;
    });
    if (bucketTrades.length < 5) {
      pooled = pooled.concat(bucketTrades);
      out.push({ label: range.label, n: bucketTrades.length, winRate: null, merged: true });
      continue;
    }
    const s = computeStats(bucketTrades);
    out.push({ label: range.label, n: bucketTrades.length, winRate: s.winRate, merged: false });
  }
  if (pooled.length >= 5) {
    const s = computeStats(pooled);
    out.push({ label: "merged (<5 each)", n: pooled.length, winRate: s.winRate, merged: false });
  }
  return out;
}

// ---------------------------------------------------------------------------
// DIVE6 §2 streak/tilt detection
// ---------------------------------------------------------------------------

export interface RevengeFlag {
  tradeId: string;
  afterTradeId: string;
  minutesAfterLoss: number;
  flagged: boolean; // both conditions → flagged; one → watch
  watch: boolean;
}

const REVENGE_WINDOW_MINUTES = 10;
const REVENGE_SIZE_RATIO = 1.25;

/** DIVE6 §2: entry within 10 min after a loss-close AND (size ≥1.25× or mistake tag). */
export function detectRevenge(
  trades: Trade[],
  associations: TagAssociation[],): RevengeFlag[] {
  const tagsByTrade = resolveTradeTags(associations);
  const byEntry = [...trades].sort(
    (a, b) => a.entryTs.getTime() - b.entryTs.getTime(),);
  const flags: RevengeFlag[] = [];
  for (let i = 0; i < byEntry.length; i++) {
    const t = byEntry[i]!;
    // nearest preceding loss-close by exit time
    let loss: Trade | null = null;
    for (let j = 0; j < byEntry.length; j++) {
      const c = byEntry[j]!;
      if (c.exitTs.getTime() <= t.entryTs.getTime() && c.netPnl < 0) {
        if (!loss || c.exitTs.getTime() > loss.exitTs.getTime()) loss = c;
      }
    }
    if (!loss) continue;
    const minutes =
      (t.entryTs.getTime() - loss.exitTs.getTime()) / 60_000;
    if (minutes > REVENGE_WINDOW_MINUTES || minutes < 0) continue;
    const hasMistakeTag = tagsByTrade.get(t.id)?.has("revenge-trade") ?? false;
    const sameInstrument = t.instrument === loss.instrument;
    const sizeUp = sameInstrument && t.qty >= loss.qty * REVENGE_SIZE_RATIO;
    if (!sizeUp && !hasMistakeTag) continue;
    const flagged = sizeUp && hasMistakeTag;
    flags.push({
      tradeId: t.id,
      afterTradeId: loss.id,
      minutesAfterLoss: minutes,
      flagged,
      watch: !flagged,
    });
  }
  return flags;
}

export interface SplitComparison {
  label: string;
  n: number;
  stats: StatSet;
}

/** DIVE6 §2 after-loss behavior: entered within 60 min of a loss vs. all others. */
export function afterLossBehavior(
  trades: Trade[],): { afterLoss: SplitComparison; rest: SplitComparison } {
  const byEntry = [...trades].sort(
    (a, b) => a.entryTs.getTime() - b.entryTs.getTime(),);
  const afterLoss: Trade[] = [];
  const rest: Trade[] = [];
  for (const t of byEntry) {
    const withinWindow = trades.some(
      (c) =>
        c.netPnl < 0 &&
        c.exitTs.getTime() <= t.entryTs.getTime() &&
        t.entryTs.getTime() - c.exitTs.getTime() <= 60 * 60_000,);
    if (withinWindow) afterLoss.push(t);
    else rest.push(t);
  }
  return {
    afterLoss: { label: "entered within 60 min after a loss", n: afterLoss.length, stats: computeStats(afterLoss) },
    rest: { label: "all other trades", n: rest.length, stats: computeStats(rest) },
  };
}

export interface SizeEscalation {
  tradeId: string;
  ratioToMedian: number;
}

/** DIVE6 §2: entry size ≥1.5× rolling 20-trade median (entry-ordered); 3+ in 10 → pattern. */
export function detectSizeEscalations(
  trades: Trade[],): { escalations: SizeEscalation[]; patternAlert: boolean } {
  const byEntry = [...trades].sort(
    (a, b) => a.entryTs.getTime() - b.entryTs.getTime(),);
  const escalations: SizeEscalation[] = [];
  const last10: boolean[] = [];
  // rolling median over the previous 20 same-instrument trades by entry time
  for (let i = 0; i < byEntry.length; i++) {
    const t = byEntry[i]!;
    const prior = byEntry
      .slice(0, i)
      .filter((p) => p.instrument === t.instrument)
      .slice(-20)
      .map((p) => p.qty)
      .sort((a, b) => a - b);
    if (prior.length === 0) {
      last10.push(false);
      if (last10.length > 10) last10.shift();
      continue;
    }
    const median =
      prior.length % 2 === 1
        ? prior[(prior.length - 1) / 2]!
 : (prior[prior.length / 2 - 1]! + prior[prior.length / 2]!) / 2;
    const ratio = t.qty / median;
    const esc = ratio >= 1.5;
    if (esc) escalations.push({ tradeId: t.id, ratioToMedian: ratio });
    last10.push(esc);
    if (last10.length > 10) last10.shift();
  }
  const patternAlert = last10.filter(Boolean).length >= 3;
  return { escalations, patternAlert };
}

export interface TiltScore {
  score: number; // 0-100 heuristic, "not a diagnosis"
  revengeComponent: number;
  escalationComponent: number;
  afterLossComponent: number;
  mistakeComponent: number;
}

/** DIVE6 §2 tilt score: revenge 40% / escalation 25% / after-loss delta 20% / mistake freq 15%. */
export function computeTiltScore(input: {
  trades: Trade[];
  associations: TagAssociation[];
  mistakeTags: readonly string[];
}): TiltScore {
  const { trades, associations, mistakeTags } = input;
  if (trades.length === 0) {
    return { score: 0, revengeComponent: 0, escalationComponent: 0, afterLossComponent: 0, mistakeComponent: 0 };
  }
  const revenge = detectRevenge(trades, associations);
  const revengeComponent = Math.min(100, (revenge.filter((f) => f.flagged).length / 3) * 100);

  const { escalations } = detectSizeEscalations(trades);
  const escalationComponent = Math.min(100, (escalations.length / 3) * 100);

  const behavior = afterLossBehavior(trades);
  const afterLossExp = behavior.afterLoss.stats.expectancyDollars;
  const restExp = behavior.rest.stats.expectancyDollars;
  const afterLossComponent =
    afterLossExp !== null && restExp !== null && afterLossExp < restExp ? 100 : 0;

  const tagsByTrade = resolveTradeTags(associations);
  const mistakeTrades = trades.filter((t) => {
    const tags = tagsByTrade.get(t.id);
    if (!tags) return false;
    for (const m of mistakeTags) if (tags.has(m)) return true;
    return false;
  }).length;
  const mistakeRate = mistakeTrades / trades.length;
  const mistakeComponent = Math.min(100, (mistakeRate / 0.2) * 100);

  const score = Math.round(
    0.4 * revengeComponent +
      0.25 * escalationComponent +
      0.2 * afterLossComponent +
      0.15 * mistakeComponent,);
  return { score, revengeComponent, escalationComponent, afterLossComponent, mistakeComponent };
}

export interface WinStreakRisk {
  streakLength: number;
  nextTradeId: string;
  nextTradePnl: number;
}

/** DIVE6 §2: after 3 consecutive wins, report the next trade's outcome. */
export function winStreakRisk(trades: Trade[]): WinStreakRisk[] {
  const byExit = [...trades].sort(
    (a, b) => a.exitTs.getTime() - b.exitTs.getTime(),);
  const out: WinStreakRisk[] = [];
  let streak = 0;
  for (let i = 0; i < byExit.length; i++) {
    const t = byExit[i]!;
    if (t.netPnl > 0) {
      streak++;
      continue;
    }
    if (t.netPnl < 0) {
      if (streak >= 3) {
        out.push({ streakLength: streak, nextTradeId: t.id, nextTradePnl: t.netPnl });
      }
      streak = 0;
    }
    // scratches break neither streak per DIVE3 scratch semantics — streak persists
  }
  return out;
}

// ---------------------------------------------------------------------------
// DIVE6 §3 decision-support card
// ---------------------------------------------------------------------------

export type SessionStage = "open" | "mid" | "close" | "off_hours";

/**
 * Mechanical session mapping for US RTH (futures/stocks): open = first hour
 * after 9:30, close = last hour before 16:00, off_hours outside RTH.
 */
export function sessionFromHour(hour: number): SessionStage {
  if (hour < 9 || hour >= 16) return "off_hours";
  if (hour === 9) return "open";
  if (hour === 15) return "close";
  return "mid";
}

export interface DecisionSupportCard {
  scope: string;
  n: number;
  winRate: number | null;
  avgPnl: number | null;
  medianR: number | null;
  /** N<10 → counts only, no percentages (guardrail). */
  countsOnly: boolean;
  caption: "this is history, not a prediction";
}

/** DIVE6 §3: similar trades = same setup tag + session stage; fallback instrument only, labeled. */
export function decisionSupportCard(
  trades: Trade[],
  setupTag: string | null,
  hour: number,
  instrument: string,
  lookbackMonths = 12,
  now = new Date(),): DecisionSupportCard {
  const cutoff = new Date(now.getTime() - lookbackMonths * 30 * 24 * 60 * 60 * 1000);
  const inWindow = trades.filter((t) => t.entryTs >= cutoff);
  const session = sessionFromHour(hour);

  let similar: Trade[];
  let scope: string;
  if (setupTag) {
    // caller passes trades pre-filtered with setup association via tag membership;
    // setup tag matching is done by the query layer (same parameterized group-by)
    similar = inWindow.filter(
      (t) => t.instrument === instrument && sessionFromHour(t.localHour) === session,);
    scope = `setup=${setupTag}, session=${session}`;
  } else {
    similar = inWindow.filter((t) => t.instrument === instrument);
    scope = `instrument only (${instrument})`;
  }

  if (similar.length < 10) {
    return { scope, n: similar.length, winRate: null, avgPnl: null, medianR: null, countsOnly: true, caption: "this is history, not a prediction" };
  }
  const s = computeStats(similar);
  const rs = similar.map((t) => t.rMultiple).filter((r): r is number => r !== null);
  rs.sort((a, b) => a - b);
  const medianR =
    rs.length > 0
      ? rs.length % 2 === 1
        ? rs[(rs.length - 1) / 2]!
 : (rs[rs.length / 2 - 1]! + rs[rs.length / 2]!) / 2
 : null;
  return {
    scope,
    n: similar.length,
    winRate: s.winRate,
    avgPnl: s.expectancyDollars,
    medianR,
    countsOnly: false,
    caption: "this is history, not a prediction",
  };
}

// ---------------------------------------------------------------------------
// DIVE6 §4 missed-trade tracking
// ---------------------------------------------------------------------------

export interface MissedTradeCandidate {
  entryId: string;
  setup: string;
  symbol: string;
  wouldBeDirection: "long" | "short" | null;
  markedAt: Date;
}

export interface MissedSetupRow {
  setup: string;
  missedCount: number;
  takenCount: number;
}

/** DIVE6 §4: missed-vs-taken counts by setup; no hypothetical P&L ever computed. */
export function missedTradeReport(
  missed: MissedTradeCandidate[],
  takenSetupCounts: Map<string, number>,): MissedSetupRow[] {
  const setups = new Set<string>();
  for (const m of missed) setups.add(m.setup);
  for (const s of takenSetupCounts.keys()) setups.add(s);
  const rows: MissedSetupRow[] = [];
  for (const setup of setups) {
    rows.push({
      setup,
      missedCount: missed.filter((m) => m.setup === setup).length,
      takenCount: takenSetupCounts.get(setup) ?? 0,
    });
  }
  rows.sort((a, b) => b.missedCount - a.missedCount);
  return rows;
}

