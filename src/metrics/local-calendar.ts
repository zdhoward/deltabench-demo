/**
 * Local-day P&L calendar (SPEC F6): buckets view rows by their LOCAL
 * date (already derived per account timezone by the trade query), so
 * a NY trade exiting 03:30 UTC lands on the previous local day. The
 * catalog's `calendarPnl` (UTC days) is unchanged — this is the
 * dashboard's read-time view.
 */

export interface LocalCalendarDay {
  date: string;
  netPnl: number;
  tradeCount: number;
}

export function calendarByLocalDay(
  rows: { localDate: string; netPnl: number }[],): LocalCalendarDay[] {
  const byDay = new Map<string, { netPnl: number; tradeCount: number }>();
  for (const r of rows) {
    const entry = byDay.get(r.localDate) ?? { netPnl: 0, tradeCount: 0 };
    entry.netPnl += r.netPnl;
    entry.tradeCount += 1;
    byDay.set(r.localDate, entry);
  }
  return [...byDay.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([date, e]) => ({
      date,
      netPnl: Math.round(e.netPnl * 100) / 100,
      tradeCount: e.tradeCount,
    }));
}

/**
 * Slice 08 (founder refinement #1): month + year rollups over the
 * SHIPPED local-day buckets. Bucketing is a pure string-prefix
 * operation on the already-derived localDate (YYYY-MM / YYYY) —
 * no new day-math anywhere (ADR 0002: day-derivation surfaces
 * stay on the shipped localDate, never recomputed from ts).
 */
export interface LocalCalendarMonth {
  month: string;
  netPnl: number;
  tradeCount: number;
}

export function calendarByLocalMonth(
  days: LocalCalendarDay[],): LocalCalendarMonth[] {
  return rollUp(days, (d) => d.date.slice(0, 7)).map((r) => ({
    month: r.bucket,
    netPnl: r.netPnl,
    tradeCount: r.tradeCount,
  }));
}

export interface LocalCalendarYear {
  year: string;
  netPnl: number;
  tradeCount: number;
}

export function calendarByLocalYear(
  days: LocalCalendarDay[],): LocalCalendarYear[] {
  return rollUp(days, (d) => d.date.slice(0, 4)).map((r) => ({
    year: r.bucket,
    netPnl: r.netPnl,
    tradeCount: r.tradeCount,
  }));
}

function rollUp(
  days: LocalCalendarDay[],
  bucketOf: (d: LocalCalendarDay) => string,): { bucket: string; netPnl: number; tradeCount: number }[] {
  const byBucket = new Map<string, { netPnl: number; tradeCount: number }>();
  for (const d of days) {
    const key = bucketOf(d);
    const entry = byBucket.get(key) ?? { netPnl: 0, tradeCount: 0 };
    entry.netPnl += d.netPnl;
    entry.tradeCount += d.tradeCount;
    byBucket.set(key, entry);
  }
  return [...byBucket.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([bucket, e]) => ({
      bucket,
      netPnl: Math.round(e.netPnl * 100) / 100,
      tradeCount: e.tradeCount,
    }));
}
