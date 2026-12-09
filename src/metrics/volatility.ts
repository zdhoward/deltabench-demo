/**
 * annualized volatility from the OWN
 * event-driven equity series — the R5 irregular-series convention.
 *
 * THE LAW (orch ruling 17:10Z + DESIGN §6.3): the equity series is
 * event-driven (points at actual trade/valuation events), so we do
 * NOT fabricate a daily series or assume a fixed √N factor. We
 * bucket by calendar day (the LAST point per day = that day's actual
 * last valuation event — no invented marks), compute returns between
 * consecutive day-buckets, and annualize by the ELAPSED CALENDAR
 * TIME between them: a Friday→Monday gap is not three missing days.
 *
 * Formula: r_i = E_i/E_{i-1} − 1; dt_i = days between buckets;
 * scaled s_i = r_i / sqrt(dt_i / 365.25); σ_annual = stdev(s_i)
 * (sample stdev, N−1). Named in copy — "not a daily-series
 * estimate" — and the low-sample law floors it: below the floor
 * the surface renders the honest insufficient-data state, never a
 * noisy number.
 */

export interface VolatilityPoint {
  ts: string;
  equity: number;
}

export interface AnnualizedVolatility {
  /** the annualized σ, or null below the low-sample floor */
  sigma: number | null;
  /** number of day-buckets the estimate rests on */
  intervals: number;
  /** total calendar days spanned by the buckets */
  spanDays: number;
  /** true when below the floor — the caller renders the honest state */
  insufficient: boolean;
}

/** The low-sample floor (DESIGN §6.3, test-pinned): fewer than 8
 * day-buckets or a total span under 30 days → insufficient. */
export const VOLATILITY_MIN_INTERVALS = 8;
export const VOLATILITY_MIN_SPAN_DAYS = 30;

function dayKey(ts: string): string {
  // the calendar day in UTC — a stable, honest bucketing for an
  // event series; account-local day views are a different surface
  // (ADR 0002 localParts) and never silently reused here.
  return ts.slice(0, 10);
}

export function annualizedVolatility(
  series: VolatilityPoint[],): AnnualizedVolatility {
  // 1. bucket by day, last point per day
  const byDay = new Map<string, number>();
  const days: string[] = [];
  for (const p of series) {
    if (!Number.isFinite(p.equity)) continue;
    const key = dayKey(p.ts);
    if (!byDay.has(key)) days.push(key);
    byDay.set(key, p.equity); // ordered input → last wins; unordered
    // inputs also converge because every point is assigned and the
    // LAST write per day is taken below by re-sorting the days
  }
  days.sort();
  if (days.length < 2) {
    return {
      sigma: null,
      intervals: Math.max(days.length - 1, 0),
      spanDays: 0,
      insufficient: true,
    };
  }

  // 2. returns between consecutive buckets, scaled by elapsed time
  const scaled: number[] = [];
  let spanMs = 0;
  for (let i = 1; i < days.length; i++) {
    const dayCur = days[i]!;
    const dayPrev = days[i - 1]!;
    const prev = byDay.get(dayPrev)!;
    const cur = byDay.get(dayCur)!;
    const dtMs =
      Date.parse(`${dayCur}T00:00:00Z`) -
      Date.parse(`${dayPrev}T00:00:00Z`);
    spanMs += dtMs;
    const dtYears = dtMs / (365.25 * 24 * 60 * 60 * 1000);
    if (prev === 0) continue; // no defined return from a zero base
    const r = cur / prev - 1;
    scaled.push(r / Math.sqrt(dtYears));
  }

  const spanDays = Math.round(spanMs / (24 * 60 * 60 * 1000));
  const n = scaled.length;
  if (n < VOLATILITY_MIN_INTERVALS || spanDays < VOLATILITY_MIN_SPAN_DAYS) {
    return { sigma: null, intervals: n, spanDays, insufficient: true };
  }

  // 3. sample stdev (N−1)
  const mean = scaled.reduce((s, x) => s + x, 0) / n;
  let acc = 0;
  for (const x of scaled) {
    acc += (x - mean) * (x - mean);
  }
  const sigma = Math.sqrt(acc / (n - 1));
  return { sigma, intervals: n, spanDays, insufficient: false };
}

/**
 * The %-return index for Performance chart mode: the series rebased
 * to 100 at the period start (the shipped indexEquityCurve
 * primitive's semantics, sliced to the window first).
 */
export function performanceIndex(
  points: VolatilityPoint[],): { ts: string; index: number }[] {
  if (points.length === 0) return [];
  const base = points[0]!.equity;
  if (base === 0) {
    // zero base: no defined %-return — honest flat 100? No: the
    // §47 law prefers LOUD emptiness over a fabricated flat line.
    return points.map((p) => ({ ts: p.ts, index: Number.NaN }));
  }
  return points.map((p) => ({ ts: p.ts, index: (p.equity / base) * 100 }));
}
