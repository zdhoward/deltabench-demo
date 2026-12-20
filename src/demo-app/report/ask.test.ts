import { describe, expect, it } from "vitest";
import type { ConvictionBucket, MistakeCostRow, TagCell } from "../../behavioral/engine.js";
import type { StatSet } from "../../metrics/catalog.js";
import { askAnswers, type AskInput } from "./ask.js";
import type { StrategyRow } from "./explorer-rows.js";

function stats(overrides: Partial<StatSet>): StatSet {
  return {
    count: 0,
    netPnl: 0,
    winRate: null,
    expectancyDollars: null,
    ...overrides,
  } as StatSet;
}

function cell(tag: string, n: number, s: Partial<StatSet>, without: number | null = null): TagCell {
  return {
    tag,
    n,
    stats: stats({ count: n, ...s }),
    lowSampleBadge: n < 10,
    narratable: n >= 30,
    expectancyWithoutTag: without,
    nWithoutTag: 40,
    expectancyDelta: null,
  };
}

function mistake(tag: string, occurrences: number, totalCost: number): MistakeCostRow {
  return {
    tag,
    occurrences,
    totalCost,
    costPerOccurrence: totalCost / occurrences,
    pctOfGrossLosses: null,
    recentCostPerOccurrence: null,
    recentOccurrences: 0,
  };
}

function bucket(label: string, n: number, winRate: number): ConvictionBucket {
  return { label, n, winRate, merged: false };
}

function strategy(label: string, count: number, netPnl: number): StrategyRow {
  return { key: label, label, stats: stats({ count, netPnl, winRate: 0.5 }), badge: null, tradeIds: [`${label}-1`] };
}

function input(overrides: Partial<AskInput> = {}): AskInput {
  return {
    currency: "USD",
    tagCells: [
      cell("fomo", 12, { netPnl: -300, expectancyDollars: -25, winRate: 0.25 }, 15),
      cell("a-plus", 40, { netPnl: 800, expectancyDollars: 20, winRate: 0.6 }),
      cell("late", 2, { netPnl: -50, expectancyDollars: -25, winRate: 0 }),
    ],
    mistakes: [mistake("late", 2, -50), mistake("fomo", 12, -300)],
    conviction: [bucket("1-3", 6, 0.3), bucket("4-6", 0, 0), bucket("9-10", 31, 0.7)],
    strategies: [strategy("ORB", 35, 400), strategy("Fade", 8, -120), strategy("Empty", 0, 0)],
    sessions: [
      { session: "london", label: "London", count: 5, netPnl: -40, winRate: 40 },
      { session: "newyork", label: "New York", count: 20, netPnl: 200, winRate: 55 },
    ],
    months: [
      { month: "2026-02", netPnl: -90, tradeCount: 4 },
      { month: "2026-03", netPnl: 120, tradeCount: 9 },
    ],
    tradeIdsForTag: (tag) => [`${tag}-t`],
    tradeIdsForSession: (s) => [`${s}-t`],
    tradeIdsForMonth: (m) => [`${m}-t`],
    ...overrides,
  };
}

describe("askAnswers", () => {
  it("restates existing rows with N, badge and receipts", () => {
    const byId = Object.fromEntries(askAnswers(input()).map((a) => [a.id, a]));
    expect(byId.tagCost).toMatchObject({ n: 12, badge: "low sample", tradeIds: ["fomo-t"] });
    expect(byId.tagCost?.answer).toBe('Trades tagged "fomo" netted -$300.00 across 12 trades.');
    expect(byId.topMistake?.answer).toBe(
      '"fomo" occurred 12 times for a total of -$300.00. Without these trades, expectancy would be +$15.00/trade (N=40).',
    );
    expect(byId.worstSession).toMatchObject({ n: 5, tradeIds: ["london-t"] });
    expect(byId.worstSession?.answer).toContain("win rate 40.0%");
    expect(byId.conviction).toMatchObject({ n: 6, tradeIds: null });
    expect(byId.bestTag).toMatchObject({ n: 40, badge: null, tradeIds: ["a-plus-t"] });
    expect(byId.worstStrategy).toMatchObject({ n: 8, tradeIds: ["Fade-1"] });
    expect(byId.worstMonth?.answer).toBe("2026-02: -$90.00 over 4 trades.");
  });

  it("badges fewer than 3 as too few", () => {
    const a = askAnswers(input({ tagCells: [cell("late", 2, { netPnl: -50 })] }));
    expect(a.find((x) => x.id === "tagCost")?.badge).toBe("too few");
  });

  it("omits questions with no qualifying row", () => {
    const a = askAnswers(
      input({ tagCells: [], mistakes: [], conviction: [], strategies: [], sessions: [], months: [] }),
    );
    expect(a).toEqual([]);
  });
});
