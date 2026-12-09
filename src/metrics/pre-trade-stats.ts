/**
 * Pre-trade card own-history stats :
 * the founder's historical numbers for a symbol/setup — history,
 * not prediction. Mirrors the catalog's win/scratch conventions
 * (netPnl sign; scratches excluded from win rate, counted
 * separately) and keeps the honest nulls: no decided trades →
 * no win rate; no R data → no median R — never a substituted
 * number. The caller filters the trades (symbol + setup); this
 * module computes, it never fabricates.
 */
import type { Trade } from "../domain/types.js";

export interface PreTradeStats {
  /** the sample, always shown — the sample-size language rides N */
  sampleSize: number;
  wins: number;
  losses: number;
  /** netPnl === 0 — excluded from win rate (DIVE3), shown separately */
  scratches: number;
  /** wins / (wins + losses); null when nothing decided */
  winRate: number | null;
  /** mean netPnl, 2 decimals; null when no trades */
  avgPnl: number | null;
  /** median rMultiple over trades that HAVE an R; null when rCount 0 */
  medianR: number | null;
  /** trades carrying an rMultiple (initialRisk present at import) */
  rCount: number;
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
 : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function preTradeStats(trades: Trade[]): PreTradeStats {
  let wins = 0;
  let losses = 0;
  let scratches = 0;
  let netSum = 0;
  const rs: number[] = [];
  for (const t of trades) {
    netSum += t.netPnl;
    if (t.netPnl > 0) wins++;
    else if (t.netPnl < 0) losses++;
    else scratches++;
    if (t.rMultiple !== null) rs.push(t.rMultiple);
  }
  const decided = wins + losses;
  rs.sort((a, b) => a - b);
  return {
    sampleSize: trades.length,
    wins,
    losses,
    scratches,
    winRate: decided > 0 ? wins / decided : null,
    avgPnl: trades.length > 0 ? round2(netSum / trades.length) : null,
    medianR: rs.length > 0 ? median(rs) : null,
    rCount: rs.length,
  };
}
