/**
 * Excursion analytics (v0.2-005): coverage honesty — distributions
 * use ONLY recorded excursions, the label states N of M, absent data
 * is excluded (never zero-filled), and the per-strategy breakdown
 * appears only when attribution exists.
 */
import { describe, expect, it } from "vitest";
import { excursionStats, type ExcursionTrade } from "./excursions.js";

function trade(netPnl: number, mfe: number | null, mae: number | null, strategyId: string | null = null): ExcursionTrade {
  return { netPnl, mfe, mae, strategyId };
}

describe("excursionStats", () => {
  it("computes distributions from recorded excursions only", () => {
    const stats = excursionStats([
      trade(100, 12, 4),
      trade(-50, 3, 9),
      trade(200, 20, 2),
      trade(-75, null, null), // not recorded — excluded, counted in total
    ]);
    expect(stats.coverage).toEqual({ recorded: 3, total: 4 });
    expect(stats.mfe!.n).toBe(3);
    expect(stats.mfe!.median).toBe(12);
    expect(stats.mae!.median).toBe(4);
    expect(stats.mfe!.spread).toBe(17);
  });

  it("zero coverage: all-null stats, coverage says 0 of M", () => {
    const stats = excursionStats([
      trade(100, null, null),
      trade(-50, null, null),
    ]);
    expect(stats.coverage).toEqual({ recorded: 0, total: 2 });
    expect(stats.mfe).toBeNull();
    expect(stats.mae).toBeNull();
    expect(stats.winners).toBeNull();
    expect(stats.losers).toBeNull();
    expect(stats.byStrategy).toEqual([]);
  });

  it("winners vs losers: did winners run, did losers cut early", () => {
    const stats = excursionStats([
      trade(300, 25, 3),
      trade(150, 18, 2),
      trade(-100, 4, 12),
      trade(-60, 2, 8),
    ]);
    expect(stats.winners!.count).toBe(2);
    expect(stats.winners!.medianMfe).toBe(21.5);
    expect(stats.losers!.count).toBe(2);
    expect(stats.losers!.medianMae).toBe(10);
  });

  it("scratch trades (net 0) are neither winners nor losers", () => {
    const stats = excursionStats([trade(0, 5, 5), trade(100, 10, 2)]);
    expect(stats.winners!.count).toBe(1);
    expect(stats.losers).toBeNull();
  });

  it("per-strategy breakdown only for recorded trades with attribution", () => {
    const stats = excursionStats([
      trade(100, 8, 2, "strat-a"),
      trade(100, 6, 1, "strat-a"),
      trade(-50, 2, 6, "strat-b"),
      trade(100, 5, 1, null), // no attribution — excluded from breakdown
      trade(-50, null, null, "strat-c"), // not recorded — excluded
    ]);
    expect(stats.byStrategy).toEqual([
      { strategyId: "strat-a", count: 2, medianMfe: 7, medianMae: 1.5 },
      { strategyId: "strat-b", count: 1, medianMfe: 2, medianMae: 6 },
    ]);
  });

  it("partial recording: mfe-only trades still cover, mae distribution stays honest", () => {
    const stats = excursionStats([
      trade(100, 10, null), // mfe only
      trade(100, 6, 3),
    ]);
    expect(stats.coverage).toEqual({ recorded: 2, total: 2 });
    expect(stats.mfe!.n).toBe(2);
    expect(stats.mae!.n).toBe(1);
    expect(stats.mae!.median).toBe(3);
  });

  it("v0.3 slice-09: sources label the auto/manual split — never silent mixing", () => {
    const stats = excursionStats([
      { ...trade(100, 12, 4), source: "auto" },
      { ...trade(-50, 3, 9), source: "auto" },
      trade(200, 20, 2), // manual — no source field (pre-slice-09 shape)
      trade(-75, null, null),
    ]);
    expect(stats.coverage.sources).toEqual({ auto: 2, manual: 1 });
  });

  it("v0.3 slice-09: all-manual coverage keeps the original shape (no sources field)", () => {
    const stats = excursionStats([
      trade(100, 12, 4),
      trade(200, 20, 2),
    ]);
    expect(stats.coverage.sources).toBeUndefined();
  });
});
