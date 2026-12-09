import type { Trade, CashTransaction } from "../domain/types.js";

/**
 * DIVE3 §4 — canonical metrics catalog.
 * One implementation per metric; SQL-equivalent for production. AI outputs
 * reference these metric IDs, never recompute.
 */

export interface StatSet {
  count: number;
  netPnl: number;
  grossPnl: number;
  wins: number;
  losses: number;
  scratches: number;
  winRate: number | null;
  lossRate: number | null;
  profitFactor: number | null; // null = both sums zero; Infinity when no losses
  expectancyDollars: number | null;
  expectancyR: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  largestWin: number | null;
  largestLoss: number | null;
  totalFees: number;
  feesDragPct: number | null;
  medianDurationSecs: number | null;
  p90DurationSecs: number | null;
  longestWinStreak: number;
  longestLossStreak: number;
  currentStreak: number; // + wins, - losses, 0 scratch/none
  rCount: number;
}

export const LOW_SAMPLE_THRESHOLD = 30;

export function lowSample(count: number): boolean {
  return count < LOW_SAMPLE_THRESHOLD;
}

export function computeStats(trades: Trade[]): StatSet {
  const sorted = [...trades].sort(
    (a, b) => a.exitTs.getTime() - b.exitTs.getTime(),);
  let netPnl = 0;
  let grossPnl = 0;
  let wins = 0;
  let losses = 0;
  let scratches = 0;
  let grossWinSum = 0;
  let grossLossSum = 0;
  let largestWin: number | null = null;
  let largestLoss: number | null = null;
  let totalFees = 0;
  let rSum = 0;
  let rCount = 0;

  for (const t of sorted) {
    netPnl += t.netPnl;
    grossPnl += t.grossPnl;
    totalFees += t.commission + t.fees;
    if (t.netPnl > 0) {
      wins++;
      grossWinSum += t.netPnl;
      if (largestWin === null || t.netPnl > largestWin) largestWin = t.netPnl;
    } else if (t.netPnl < 0) {
      losses++;
      grossLossSum += Math.abs(t.netPnl);
      if (largestLoss === null || t.netPnl < largestLoss) largestLoss = t.netPnl;
    } else {
      scratches++;
    }
    if (t.rMultiple !== null) {
      rSum += t.rMultiple;
      rCount++;
    }
  }

  const decided = wins + losses;
  // streaks (current + longest), scratches break streaks per DIVE3 (excluded from rate; sequence includes for streak break)
  let longestWin = 0;
  let longestLoss = 0;
  let runType: "w" | "l" | null = null;
  let runLen = 0;
  for (const t of sorted) {
    const isW = t.netPnl > 0;
    const isL = t.netPnl < 0;
    if (isW) {
      if (runType === "w") runLen++;
      else {
        runType = "w";
        runLen = 1;
      }
      longestWin = Math.max(longestWin, runLen);
    } else if (isL) {
      if (runType === "l") runLen++;
      else {
        runType = "l";
        runLen = 1;
      }
      longestLoss = Math.max(longestLoss, runLen);
    } else {
      runType = null;
      runLen = 0;
    }
  }
  const curStreak = runType === "w" ? runLen : runType === "l" ? -runLen : 0;

  const durations = sorted.map((t) => t.durationSecs).sort((a, b) => a - b);

  return {
    count: sorted.length,
    netPnl: round2(netPnl),
    grossPnl: round2(grossPnl),
    wins,
    losses,
    scratches,
    // DIVE3: scratches excluded from win rate; displayed separately
    winRate: decided > 0 ? wins / decided : null,
    lossRate: decided > 0 ? losses / decided : null,
    // no losses → Infinity; both zero → null
    profitFactor:
      grossLossSum === 0
        ? grossWinSum === 0
          ? null
 : Number.POSITIVE_INFINITY
 : grossWinSum / grossLossSum,
    expectancyDollars: sorted.length > 0 ? netPnl / sorted.length : null,
    expectancyR: rCount > 0 ? rSum / rCount : null,
    avgWin: wins > 0 ? grossWinSum / wins : null,
    avgLoss: losses > 0 ? -grossLossSum / losses : null,
    largestWin,
    largestLoss,
    totalFees: round2(totalFees),
    feesDragPct: grossPnl !== 0 ? totalFees / Math.abs(grossPnl) : null,
    medianDurationSecs: durations.length > 0 ? median(durations) : null,
    p90DurationSecs: durations.length > 0 ? percentile(durations, 90) : null,
    longestWinStreak: longestWin,
    longestLossStreak: longestLoss,
    currentStreak: curStreak,
    rCount,
  };
}

export interface EquityPoint {
  ts: Date;
  equity: number;
}

/**
 * DIVE3 §3 — realized equity curve. Deposits/withdrawals shift the balance
 * line only; they never affect P&L or win rate.
 */
export function realizedEquityCurve(
  trades: Trade[],
  cash: CashTransaction[],
  startingBalance: number | null,): EquityPoint[] {
  type Event = { ts: Date; delta: number };
  const events: Event[] = [
    ...trades.map((t) => ({ ts: t.exitTs, delta: t.netPnl })),
    ...cash.map((c) => ({ ts: c.ts, delta: c.amount })),
  ].sort((a, b) => a.ts.getTime() - b.ts.getTime());

  const points: EquityPoint[] = [];
  let running = startingBalance ?? 0;
  if (startingBalance !== null) {
    points.push({ ts: new Date(events[0]?.ts ?? 0), equity: running });
  }
  for (const e of events) {
    running += e.delta;
    points.push({ ts: e.ts, equity: round2(running) });
  }
  return points;
}

/** Index-100 mode when no starting balance (DIVE3). */
export function indexEquityCurve(
  trades: Trade[],
  base: number = 100,): EquityPoint[] {
  let cum = 0;
  const nominal = 10_000; // nominal base for ratio
  const pts = trades
    .slice()
    .sort((a, b) => a.exitTs.getTime() - b.exitTs.getTime())
    .map((t) => {
      cum += t.netPnl;
      return { ts: t.exitTs, equity: round2(base * (1 + cum / nominal)) };
    });
  return pts;
}

export interface DrawdownStats {
  maxDrawdown: number; // fraction, 0..1
  maxDrawdownAbs: number;
  currentDrawdown: number;
  underwaterDays: number; // longest span below prior peak (trading days with data)
}

/** DIVE3 §3: drawdown on realized equity at close granularity. */
export function drawdownStats(points: EquityPoint[]): DrawdownStats {
  let peak = Number.NEGATIVE_INFINITY;
  let maxDd = 0;
  let maxDdAbs = 0;
  let peakTs: Date | null = null;
  let lastTs: Date | null = null;
  let maxUnderwater = 0;
  for (const p of points) {
    if (p.equity > peak) {
      peak = p.equity;
      peakTs = p.ts;
    } else if (peak > Number.NEGATIVE_INFINITY) {
      const dd = 1 - p.equity / peak;
      if (dd > maxDd) {
        maxDd = dd;
        maxDdAbs = peak - p.equity;
      }
      if (peakTs) {
        maxUnderwater = Math.max(maxUnderwater, daysBetween(peakTs, p.ts));
      }
    }
    lastTs = p.ts;
  }
  const current =
    lastTs && points.length > 0
      ? 1 - points[points.length - 1]!.equity / peak
 : 0;
  return {
    maxDrawdown: maxDd,
    maxDrawdownAbs: round2(maxDdAbs),
    currentDrawdown: current > 0 ? current : 0,
    underwaterDays: maxUnderwater,
  };
}

/** MWR via XIRR on monthly buckets (DIVE3 §3). Bisection on rate. */
export function xirr(
  flows: { ts: Date; amount: number }[],): number | null {
  if (flows.length < 3) return null;
  const t0 = flows[0]!.ts.getTime();
  const npv = (rate: number) =>
    flows.reduce((s, f) => {
      const years = (f.ts.getTime() - t0) / (365.25 * 24 * 3600 * 1000);
      return s + f.amount / Math.pow(1 + rate, years);
    }, 0);

  let lo = -0.9999;
  let hi = 10;
  let fLo = npv(lo);
  if (fLo * npv(hi) > 0) return null; // no sign change → no solution
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-9) return mid;
    if (fLo * fMid < 0) {
      hi = mid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

/** TWR via daily-linked Modified Dietz (DIVE3 §3). */
export function twr(
  equityByDay: { day: string; equityOpen: number; equityClose: number; netFlow: number }[],): number | null {
  if (equityByDay.length === 0) return null;
  let cum = 1;
  for (const d of equityByDay) {
    const denom = d.equityOpen + d.netFlow / 2;
    const r = denom !== 0 ? (d.equityClose - d.equityOpen - d.netFlow) / denom : 0;
    cum *= 1 + r;
  }
  return cum - 1;
}

/** Calendar heatmap daily P&L (closed trades) in account tz days. */
export function calendarPnl(trades: Trade[]): Map<string, number> {
  const byDay = new Map<string, number>();
  for (const t of trades) {
    const day = t.exitTs.toISOString().slice(0, 10); // UTC day; prod uses account tz
    byDay.set(day, round2((byDay.get(day) ?? 0) + t.netPnl));
  }
  return byDay;
}

/** Prop consistency check (DIVE3 §4): max day / total positive P&L. */
export function propConsistency(trades: Trade[]): number | null {
  const byDay = calendarPnl(trades);
  let totalPositive = 0;
  let maxDay = 0;
  for (const v of byDay.values()) {
    if (v > 0) {
      totalPositive += v;
      maxDay = Math.max(maxDay, v);
    }
  }
  if (totalPositive <= 0) return null;
  return maxDay / totalPositive;
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid! - 1]! + sorted[mid]!) / 2;
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx]!;
}

function daysBetween(a: Date, b: Date): number {
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 86_400_000));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
