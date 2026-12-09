/**
 * Slice 08 (founder refinement #1): month + year rollups over the
 * SHIPPED local-day buckets. The law under test: bucketing is a
 * pure string-prefix operation on the already-derived localDate —
 * no new day-math anywhere (ADR 0002), and the sums compose with
 * calendarByLocalDay's own cent-rounding.
 */
import { describe, expect, it } from "vitest";
import {
  calendarByLocalDay,
  calendarByLocalMonth,
  calendarByLocalYear,
  type LocalCalendarDay,
} from "./local-calendar";

describe("calendarByLocalMonth", () => {
  it("buckets day rows by localDate prefix (YYYY-MM) and sums", () => {
    const days: LocalCalendarDay[] = [
      { date: "2025-11-03", netPnl: 120.5, tradeCount: 2 },
      { date: "2025-11-28", netPnl: -20.25, tradeCount: 1 },
      { date: "2025-12-01", netPnl: 300, tradeCount: 3 },
    ];
    expect(calendarByLocalMonth(days)).toEqual([
      { month: "2025-11", netPnl: 100.25, tradeCount: 3 },
      { month: "2025-12", netPnl: 300, tradeCount: 3 },
    ]);
  });

  it("rounds each month to cents (the day buckets' own rounding law)", () => {
    const days: LocalCalendarDay[] = [
      { date: "2025-01-01", netPnl: 10.005, tradeCount: 1 },
      { date: "2025-01-02", netPnl: 20.004, tradeCount: 1 },
    ];
    expect(calendarByLocalMonth(days)).toEqual([
      { month: "2025-01", netPnl: 30.01, tradeCount: 2 },
    ]);
  });

  it("empty in, empty out", () => {
    expect(calendarByLocalMonth([])).toEqual([]);
  });

  it("composes with calendarByLocalDay: months sum to the day total", () => {
    const rows = [
      { localDate: "2025-03-14", netPnl: -50 },
      { localDate: "2025-03-20", netPnl: 175 },
      { localDate: "2025-04-02", netPnl: 42.42 },
      { localDate: "2025-04-02", netPnl: 8 }, // same day folds in the day pass
    ];
    const months = calendarByLocalMonth(calendarByLocalDay(rows));
    const dayTotal = calendarByLocalDay(rows).reduce((a, d) => a + d.netPnl, 0);
    const monthTotal = months.reduce((a, m) => a + m.netPnl, 0);
    expect(monthTotal).toBeCloseTo(dayTotal, 10);
    expect(months.map((m) => m.month)).toEqual(["2025-03", "2025-04"]);
    expect(months[1]).toEqual({ month: "2025-04", netPnl: 50.42, tradeCount: 2 });
  });
});

describe("calendarByLocalYear", () => {
  it("buckets by YYYY prefix, sorted, summed", () => {
    const days: LocalCalendarDay[] = [
      { date: "2024-12-31", netPnl: 10, tradeCount: 1 },
      { date: "2025-01-01", netPnl: 5, tradeCount: 1 },
      { date: "2025-12-31", netPnl: -2, tradeCount: 1 },
    ];
    expect(calendarByLocalYear(days)).toEqual([
      { year: "2024", netPnl: 10, tradeCount: 1 },
      { year: "2025", netPnl: 3, tradeCount: 2 },
    ]);
  });

  it("empty in, empty out", () => {
    expect(calendarByLocalYear([])).toEqual([]);
  });
});
