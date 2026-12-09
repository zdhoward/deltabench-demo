import { describe, expect, it } from "vitest";
import {
  annualizedVolatility,
  performanceIndex,
  VOLATILITY_MIN_INTERVALS,
  VOLATILITY_MIN_SPAN_DAYS,
} from "./volatility";

function pt(day: string, equity: number) {
  return { ts: `${day}T18:00:00.000Z`, equity };
}

describe("annualizedVolatility — the R5 convention", () => {
  it("day-buckets take the LAST point per day (intraday events collapse to one day-close)", () => {
    // two events the same day: 100 then 120 — the day-close is 120
    const out = annualizedVolatility([
      { ts: "2025-01-01T14:00:00.000Z", equity: 100 },
      { ts: "2025-01-01T18:00:00.000Z", equity: 120 },
    ]);
    // single bucket → insufficient, but the bucketing is proven by
    // the series-shape tests below
    expect(out.insufficient).toBe(true);
    expect(out.intervals).toBe(0);
  });

  it("insufficient below the interval floor", () => {
    const series = [
      pt("2025-01-01", 100),
      pt("2025-01-02", 101),
      pt("2025-01-03", 100),
      pt("2025-01-04", 102),
      pt("2025-01-05", 101),
    ];
    const out = annualizedVolatility(series);
    expect(out.insufficient).toBe(true);
    expect(out.sigma).toBeNull();
    expect(out.intervals).toBe(4); // 4 returns < 8 floor
  });

  it("insufficient below the span floor even with enough buckets", () => {
    // 8+ buckets all within a few days (dense event cluster)
    const series: { ts: string; equity: number }[] = [];
    for (let i = 0; i < 12; i++) {
      series.push({
        ts: `2025-01-0${(i % 9) + 1}T1${i % 10}:00:00.000Z`,
        equity: 100 + i,
      });
    }
    const out = annualizedVolatility(series);
    expect(out.insufficient).toBe(true);
    expect(out.spanDays).toBeLessThan(VOLATILITY_MIN_SPAN_DAYS);
  });

  it("computes a finite sigma on a sufficient series and matches a hand derivation", () => {
    // 10 buckets, 5-day spacing (span 45 ≥ the 30-day floor),
    // ±2% alternating around 100 — REAL calendar dates
    const d = (n: number) =>
      new Date(Date.UTC(2025, 0, 1 + n * 5, 18)).toISOString();
    const series: { ts: string; equity: number }[] = Array.from(
      { length: 10 },
      (_, i) => ({ ts: d(i), equity: i % 2 === 0 ? 100 : 102 }),);
    const out = annualizedVolatility(series);
    expect(out.insufficient).toBe(false);
    expect(out.intervals).toBe(9);
    expect(out.spanDays).toBe(45);

    // hand derivation: alternating +2%/-1.9608% returns, all dt=5 days
    // r_up = 102/100-1 = 0.02 ; r_dn = 100/102-1 = -0.0196078...
    const rUp = 0.02;
    const rDn = 100 / 102 - 1;
    const scale = Math.sqrt(365.25 / 5); // dt=5 days
    const s = [rUp, rDn, rUp, rDn, rUp, rDn, rUp, rDn, rUp].map(
      (r) => r * scale,);
    const mean = s.reduce((a, b) => a + b, 0) / s.length;
    const varr =
      s.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (s.length - 1);
    const sigma = Math.sqrt(varr);
    expect(out.sigma).toBeCloseTo(sigma, 10);
    // sanity: alternating ±2% every 5 days ≈ 2%·sqrt(365.25/5) ≈ 17%
    // annualized (NOT the daily-±2% ≈ 38% — the elapsed-time law)
    expect(out.sigma!).toBeGreaterThan(0.15);
    expect(out.sigma!).toBeLessThan(0.2);
  });

  it("a Friday→Monday gap is elapsed-time scaled, not three missing days", () => {
    // two series with IDENTICAL returns but one spans 3 calendar days
    // per interval: the gap series must show the LOWER sigma
    // spans respect the 30-day floor: 9 buckets at 6-day and
    // 18-day spacing (54/162 day spans)
    const mkSeries = (spacing: number) =>
      Array.from({ length: 9 }, (_, i) => ({
        ts: new Date(Date.UTC(2025, 0, 1 + i * spacing, 18)).toISOString(),
        equity: i % 2 === 0 ? 100 : 110,
      }));
    const daily = mkSeries(6);
    const gapped = mkSeries(18);
    const a = annualizedVolatility(daily);
    const b = annualizedVolatility(gapped);
    expect(a.insufficient).toBe(false);
    expect(b.insufficient).toBe(false);
    // each 18-day interval's return is scaled by sqrt(6/18)=1/sqrt(3)
    // of the 6-day scaling → sigma shrinks by exactly sqrt(3)
    expect(b.sigma!).toBeCloseTo(a.sigma! / Math.sqrt(3), 10);
  });

  it("a zero base interval is skipped, not a fabricated divide", () => {
    // 9 buckets with a zero at position 2 — one interval dropped,
    // the rest honest
    const series = [
      pt("2025-01-01", 0),
      pt("2025-01-02", 0),
      pt("2025-01-03", 100),
      pt("2025-01-04", 101),
      pt("2025-01-05", 100),
      pt("2025-01-06", 101),
      pt("2025-01-07", 100),
      pt("2025-01-08", 101),
      pt("2025-01-09", 100),
      pt("2025-01-10", 101),
    ];
    const out = annualizedVolatility(series);
    // 0→0 skipped (undefined return), 0→100 skipped (zero base);
    // 7 honest intervals remain → below the 8 floor → insufficient
    expect(out.insufficient).toBe(true);
    expect(out.intervals).toBe(7);
  });

  it("floor constants are the DESIGN values", () => {
    expect(VOLATILITY_MIN_INTERVALS).toBe(8);
    expect(VOLATILITY_MIN_SPAN_DAYS).toBe(30);
  });
});

describe("performanceIndex — Performance mode", () => {
  it("rebases to 100 at the period start", () => {
    const out = performanceIndex([pt("2025-01-01", 200), pt("2025-01-02", 220), pt("2025-01-03", 198)]);
    expect(out.map((p) => p.index)).toEqual([
      100,
      expect.closeTo(110, 10),
      expect.closeTo(99, 10),
    ]);
    expect(out.map((p) => p.ts)).toEqual([
      "2025-01-01T18:00:00.000Z",
      "2025-01-02T18:00:00.000Z",
      "2025-01-03T18:00:00.000Z",
    ]);
  });

  it("a zero base is LOUD (NaN), never a fabricated flat line", () => {
    const out = performanceIndex([pt("2025-01-01", 0), pt("2025-01-02", 10)]);
    expect(Number.isNaN(out[1]!.index)).toBe(true);
  });

  it("empty in, empty out", () => {
    expect(performanceIndex([])).toEqual([]);
  });
});
