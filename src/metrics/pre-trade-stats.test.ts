import { describe, expect, it } from "vitest";
import { preTradeStats } from "./pre-trade-stats.js";
import type { Trade } from "../domain/types.js";

/** base-object helper per the repo convention (catalog.test.ts) */
function trade(p: Partial<Trade> & { netPnl: number }): Trade {
  return {
    id: p.id ?? "t",
    positionId: "p",
    accountId: "a",
    instrument: "ES 12-25",
    direction: "long",
    entryTs: new Date("2026-01-05T14:00:00Z"),
    exitTs: new Date("2026-01-05T15:00:00Z"),
    qty: 1,
    entryPrice: 50,
    exitPrice: 51,
    grossPnl: p.netPnl,
    netPnl: p.netPnl,
    commission: 0,
    fees: 0,
    rMultiple: p.rMultiple ?? null,
    initialRisk: null,
    mfe: null,
    mae: null,
    durationSecs: 3600,
    localHour: 14,
    dayOfWeek: 1,
    strategyId: null,
    strategyVersionId: null,
  };
}

/** the pre-trade card's own-history
 * stats — hand-derived fixtures, the catalog's win/scratch
 * conventions, the honest nulls (no decided trades → no win
 * rate; no R data → no median R, never a substituted number). */

describe("preTradeStats (pre-trade card,", () => {
  it("computes the hand-derived fixture: 2 wins / 1 loss / 1 scratch", () => {
    // trades: +195.92, +95.92, -104.08, 0.00 (the scratch)
    // avg = 187.76 / 4 = 46.94; winRate = 2/3 = 0.6667
    const stats = preTradeStats([
      trade({ netPnl: 195.92, rMultiple: 1.5 }),
      trade({ netPnl: 95.92, rMultiple: null }),
      trade({ netPnl: -104.08, rMultiple: -1.2 }),
      trade({ netPnl: 0, rMultiple: null }),
    ]);
    expect(stats.sampleSize).toBe(4);
    expect(stats.wins).toBe(2);
    expect(stats.losses).toBe(1);
    expect(stats.scratches).toBe(1);
    expect(stats.winRate).toBeCloseTo(0.666667, 5);
    expect(stats.avgPnl).toBe(46.94);
    expect(stats.rCount).toBe(2);
    // median of [-1.2, 1.5] = 0.15 (float-exact via toBeCloseTo)
    expect(stats.medianR).toBeCloseTo(0.15, 10);
  });

  it("median R: odd count takes the middle; even averages the middle pair", () => {
    const odd = preTradeStats([
      trade({ netPnl: 10, rMultiple: 2 }),
      trade({ netPnl: -10, rMultiple: -1 }),
      trade({ netPnl: 5, rMultiple: 1 }),
    ]);
    // sorted [-1, 1, 2] → 1
    expect(odd.medianR).toBe(1);
    const even = preTradeStats([
      trade({ netPnl: 10, rMultiple: 2 }),
      trade({ netPnl: -10, rMultiple: -1 }),
      trade({ netPnl: 5, rMultiple: 1 }),
      trade({ netPnl: 5, rMultiple: 4 }),
    ]);
    // sorted [-1, 1, 2, 4] → (1+2)/2 = 1.5
    expect(even.medianR).toBe(1.5);
  });

  it("the honest empty: no matching trades → null stats, never zeros", () => {
    const stats = preTradeStats([]);
    expect(stats.sampleSize).toBe(0);
    expect(stats.winRate).toBeNull();
    expect(stats.avgPnl).toBeNull();
    expect(stats.medianR).toBeNull();
    expect(stats.rCount).toBe(0);
  });

  it("no decided trades (all scratches) → no win rate, avg still computed", () => {
    const stats = preTradeStats([
      trade({ netPnl: 0, rMultiple: null }),
      trade({ netPnl: 0, rMultiple: null }),
    ]);
    expect(stats.sampleSize).toBe(2);
    expect(stats.scratches).toBe(2);
    expect(stats.winRate).toBeNull();
    expect(stats.avgPnl).toBe(0);
  });

  it("no R data (imports without initialRisk) → medianR null, rCount 0 — never a substitute", () => {
    const stats = preTradeStats([
      trade({ netPnl: 100, rMultiple: null }),
      trade({ netPnl: -50, rMultiple: null }),
    ]);
    expect(stats.rCount).toBe(0);
    expect(stats.medianR).toBeNull();
    expect(stats.winRate).toBe(0.5);
  });

  it("rounds avg P&L to 2 decimals (cents honest)", () => {
    // 100.005 / 3 → 33.5 (already 2-dec); use a repeating sum:
    // 10 + 10 + 5 → 25/3 = 8.3333 → 8.33
    const stats = preTradeStats([
      trade({ netPnl: 10, rMultiple: null }),
      trade({ netPnl: 10, rMultiple: null }),
      trade({ netPnl: 5, rMultiple: null }),
    ]);
    expect(stats.avgPnl).toBe(8.33);
  });
});
