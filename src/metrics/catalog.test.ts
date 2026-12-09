import { describe, it, expect } from "vitest";
import {
  computeStats,
  realizedEquityCurve,
  drawdownStats,
  xirr,
  propConsistency,
  lowSample,
} from "./catalog.js";
import type { Trade } from "../domain/types.js";

function trade(p: Omit<Partial<Trade>, "exitTs" | "entryTs"> & { netPnl: number; exitTs?: string }): Trade {
  const exitTs = new Date(p.exitTs ?? "2026-01-05T15:00:00Z");
  return {
    id: p.id ?? "t",
    positionId: "p",
    accountId: "a",
    instrument: "AAPL@NASDAQ",
    direction: "long",
    entryTs: new Date(exitTs.getTime() - 3600_000),
    exitTs,
    qty: p.qty ?? 100,
    entryPrice: p.entryPrice ?? 50,
    exitPrice: p.exitPrice ?? 51,
    grossPnl: p.grossPnl ?? p.netPnl,
    netPnl: p.netPnl,
    commission: p.commission ?? 0,
    fees: p.fees ?? 0,
    rMultiple: p.rMultiple ?? null,
    initialRisk: null,
    mfe: null,
    mae: null,
    durationSecs: p.durationSecs ?? 3600,
    localHour: p.localHour ?? 14,
    dayOfWeek: p.dayOfWeek ?? 1,
    strategyId: null,
      strategyVersionId: null,
  };
}

describe("metrics catalog (DIVE3 D1)", () => {
  it("win rate excludes scratches; scratch count displayed separately", () => {
    const s = computeStats([
      trade({ netPnl: 100 }),
      trade({ netPnl: -50 }),
      trade({ netPnl: 0 }),
    ]);
    expect(s.count).toBe(3);
    expect(s.scratches).toBe(1);
    expect(s.winRate).toBeCloseTo(0.5, 6); // 1/(1+1), scratch excluded
    expect(s.lossRate).toBeCloseTo(0.5, 6);
  });

  it("profit factor: ∞ when no losses (with N displayed in UI)", () => {
    const s = computeStats([
      trade({ netPnl: 100 }),
      trade({ netPnl: 80 }),
    ]);
    expect(s.profitFactor).toBe(Number.POSITIVE_INFINITY);
  });

  it("profit factor: null when both sums zero", () => {
    const s = computeStats([trade({ netPnl: 0 })]);
    expect(s.profitFactor).toBeNull();
  });

  it("expectancy $ = netPnl / count incl. scratches", () => {
    const s = computeStats([
      trade({ netPnl: 100 }),
      trade({ netPnl: -50 }),
      trade({ netPnl: 0 }),
    ]);
    expect(s.expectancyDollars).toBeCloseTo(50 / 3, 4);
  });

  it("expectancy R only over R-defined trades; count surfaced", () => {
    const s = computeStats([
      trade({ netPnl: 100, rMultiple: 2 }),
      trade({ netPnl: -50, rMultiple: -1 }),
      trade({ netPnl: 30 }), // no R
    ]);
    expect(s.expectancyR).toBeCloseTo(0.5, 6);
    expect(s.rCount).toBe(2);
  });

  it("streaks: current, longest win, longest loss", () => {
    const s = computeStats([
      trade({ netPnl: 10, exitTs: "2026-01-05T15:00:00Z" }),
      trade({ netPnl: 10, exitTs: "2026-01-06T15:00:00Z" }),
      trade({ netPnl: -5, exitTs: "2026-01-07T15:00:00Z" }),
      trade({ netPnl: -5, exitTs: "2026-01-08T15:00:00Z" }),
      trade({ netPnl: -5, exitTs: "2026-01-09T15:00:00Z" }),
    ]);
    expect(s.longestWinStreak).toBe(2);
    expect(s.longestLossStreak).toBe(3);
    expect(s.currentStreak).toBe(-3);
  });

  it("scratch breaks streak", () => {
    const s = computeStats([
      trade({ netPnl: 10, exitTs: "2026-01-05T15:00:00Z" }),
      trade({ netPnl: 0, exitTs: "2026-01-06T15:00:00Z" }),
      trade({ netPnl: -5, exitTs: "2026-01-07T15:00:00Z" }),
    ]);
    expect(s.longestWinStreak).toBe(1);
    expect(s.currentStreak).toBe(-1);
  });

  it("fees drag pct", () => {
    const s = computeStats([
      { ...trade({ netPnl: 90 }), commission: 10, grossPnl: 100 },
    ]);
    expect(s.totalFees).toBeCloseTo(10, 6);
    expect(s.feesDragPct).toBeCloseTo(0.1, 4);
  });

  it("median duration (skewed → median, not mean)", () => {
    const s = computeStats([
      trade({ netPnl: 1, durationSecs: 60 }),
      trade({ netPnl: 1, durationSecs: 120 }),
      trade({ netPnl: 1, durationSecs: 10_000 }),
    ]);
    expect(s.medianDurationSecs).toBe(120);
  });

  it("equity curve: deposits shift balance, never P&L", () => {
    const t1 = trade({ netPnl: 100, exitTs: "2026-01-05T15:00:00Z" });
    const curve = realizedEquityCurve(
      [t1],
      [{ id: "c", accountId: "a", ts: new Date("2026-01-06T12:00:00Z"), type: "deposit", amount: 5000, currency: "USD" }],
      1000,);
    const statsAfter = computeStats([t1]);
    expect(statsAfter.netPnl).toBeCloseTo(100, 6); // P&L untouched
    const last = curve[curve.length - 1]!;
    expect(last.equity).toBeCloseTo(6100, 2); // balance line includes deposit
  });

  it("drawdown computes max and current", () => {
    const curve = [
      { ts: new Date("2026-01-05T15:00:00Z"), equity: 1000 },
      { ts: new Date("2026-01-06T15:00:00Z"), equity: 1200 },
      { ts: new Date("2026-01-07T15:00:00Z"), equity: 900 },
      { ts: new Date("2026-01-08T15:00:00Z"), equity: 1100 },
    ];
    const dd = drawdownStats(curve);
    expect(dd.maxDrawdown).toBeCloseTo(0.25, 4); // (1200-900)/1200
    expect(dd.currentDrawdown).toBeCloseTo(0.25 / 3, 4); // below 1200 peak by 100/1200... 1100/1200
    expect(dd.underwaterDays).toBeGreaterThanOrEqual(1);
  });

  it("XIRR solves a simple flow series (monthly buckets, ≥3 flows per DIVE3)", () => {
    const r = xirr([
      { ts: new Date("2025-01-01T00:00:00Z"), amount: -1000 },
      { ts: new Date("2025-07-01T00:00:00Z"), amount: 0 },
      { ts: new Date("2026-01-01T00:00:00Z"), amount: 1100 },
    ]);
    expect(r).toBeCloseTo(0.10, 2);
  });

  it("XIRR returns null below 3 flows (committed guard)", () => {
    expect(xirr([{ ts: new Date("2025-01-01T00:00:00Z"), amount: -1000 }])).toBeNull();
  });

  it("prop consistency: max day / total positive profit", () => {
    const c = propConsistency([
      trade({ netPnl: 400, exitTs: "2026-01-05T15:00:00Z" }),
      trade({ netPnl: 100, exitTs: "2026-01-06T15:00:00Z" }),
      trade({ netPnl: -50, exitTs: "2026-01-07T15:00:00Z" }),
    ]);
    expect(c).toBeCloseTo(400 / 500, 4);
  });

  it("prop consistency null when no positive days", () => {
    const c = propConsistency([trade({ netPnl: -50 })]);
    expect(c).toBeNull();
  });

  it("min-N guardrail: low sample below 30", () => {
    expect(lowSample(29)).toBe(true);
    expect(lowSample(30)).toBe(false);
  });
});
