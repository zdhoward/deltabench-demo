import { describe, expect, it } from "vitest";
import type { Trade } from "../domain/types.js";
import {
  afterLossBehavior,
  convictionCalibration,
  decisionSupportCard,
  detectRevenge,
  detectSizeEscalations,
  missedTradeReport,
  mistakeCostTable,
  resolveTradeTags,
  tagPerformance,
  winStreakRisk,
  computeTiltScore,
  sessionFromHour,
  type MissedTradeCandidate,
  type TagAssociation,
} from "./engine.js";

const MISTAKE_TAGS = [
  "chased-entry", "no-stop", "moved-stop", "oversized", "early-exit",
  "late-entry", "revenge-trade", "overtraded", "no-plan", "broke-rules",
  "ignored-setup", "tipped-out",
] as const;

function trade(p: Partial<Trade> & { id: string; netPnl: number }): Trade {
  const d = (n: number) => new Date(Date.UTC(2026, 0, 5, 14, 0, n));
  const base: Trade = {
    id: p.id,
    positionId: `pos-${p.id}`,
    accountId: "acct-1",
    instrument: "ES@CME",
    direction: "long",
    entryTs: d(0),
    exitTs: d(30),
    qty: 1,
    entryPrice: 100,
    exitPrice: 100 + p.netPnl,
    grossPnl: p.netPnl,
    netPnl: p.netPnl,
    commission: 0,
    fees: 0,
    rMultiple: null,
    initialRisk: null,
    mfe: null,
    mae: null,
    durationSecs: 1800,
    localHour: 9,
    dayOfWeek: 1,
    strategyId: null,
      strategyVersionId: null,
  };
  return { ...base, ...p, positionId: `pos-${p.id}` };
}


describe("resolveTradeTags priority", () => {
  it("user > journal > strategy", () => {
    const assoc: TagAssociation[] = [
      { tradeId: "t1", tag: "fomo", source: "strategy" },
      { tradeId: "t1", tag: "fomo", source: "journal" },
      { tradeId: "t1", tag: "fomo", source: "user" },
      { tradeId: "t1", tag: "other", source: "journal" },
    ];
    const resolved = resolveTradeTags(assoc).get("t1")!;
    expect(resolved.get("fomo")).toBe("user");
    expect(resolved.get("other")).toBe("journal");
  });
});

describe("tagPerformance", () => {
  const trades = [
    trade({ id: "a", netPnl: 500 }),
    trade({ id: "b", netPnl: 400 }),
    trade({ id: "c", netPnl: -100 }),
    trade({ id: "d", netPnl: -300 }),
    trade({ id: "e", netPnl: -250 }),
  ];
  const assoc: TagAssociation[] = [
    { tradeId: "a", tag: "good", source: "user" },
    { tradeId: "b", tag: "good", source: "user" },
    { tradeId: "c", tag: "good", source: "user" },
    { tradeId: "d", tag: "fomo", source: "user" },
    { tradeId: "e", tag: "fomo", source: "user" },
  ];

  it("computes per-tag stats with N", () => {
    const { cells } = tagPerformance(trades, assoc);
    const good = cells.find((c) => c.tag === "good")!;
    expect(good.n).toBe(3);
    expect(good.stats.netPnl).toBe(800);
    expect(good.lowSampleBadge).toBe(true); // 3 < 10
    expect(good.narratable).toBe(false); // 3 < 30
  });

  it("what-if elimination: expectancy without tag, delta, N for both", () => {
    const { cells } = tagPerformance(trades, assoc);
    const good = cells.find((c) => c.tag === "good")!;
    // without "good": d + e = -550 / 2
    expect(good.expectancyWithoutTag).toBe(-275);
    expect(good.nWithoutTag).toBe(2);
    expect(good.expectancyDelta).toBeCloseTo(800 / 3 - -275);
  });

  it("N<3 aggregates into other", () => {
    const assoc2: TagAssociation[] = [
      { tradeId: "a", tag: "rare", source: "user" },
      { tradeId: "a", tag: "rare2", source: "user" },
    ];
    const res = tagPerformance(trades.slice(0, 1), assoc2);
    expect(res.cells.length).toBe(0);
    expect(res.other).not.toBeNull();
    expect(res.other!.n).toBe(1);
    expect(res.other!.tag).toContain("rare");
    expect(res.other!.tag).toContain("rare2");
  });

  it("sorts cells by net P&L descending", () => {
    const { cells } = tagPerformance(trades, assoc);
    expect(cells[0]!.tag).toBe("good");
  });
});

describe("mistakeCostTable", () => {
  it("cost per occurrence and % of gross losses", () => {
    const trades = [
      trade({ id: "a", netPnl: 200 }),
      trade({ id: "b", netPnl: -400 }),
      trade({ id: "c", netPnl: -600 }),
    ];
    const assoc: TagAssociation[] = [
      { tradeId: "b", tag: "no-stop", source: "user" },
      { tradeId: "c", tag: "no-stop", source: "user" },
    ];
    const rows = mistakeCostTable(trades, assoc, MISTAKE_TAGS, new Date(Date.UTC(2026, 2, 1)));
    const row = rows.find((r) => r.tag === "no-stop")!;
    expect(row.occurrences).toBe(2);
    expect(row.totalCost).toBe(-1000);
    expect(row.costPerOccurrence).toBe(-500);
    expect(row.pctOfGrossLosses).toBe(100);
  });

  it("4-week rolling trend splits recent from all-time", () => {
    const now = new Date(Date.UTC(2026, 2, 1));
    const trades = [
      trade({
        id: "old",
        netPnl: -900,
        exitTs: new Date(Date.UTC(2025, 12, 1)),
      }),
      trade({
        id: "recent",
        netPnl: -100,
        exitTs: new Date(Date.UTC(2026, 2, 20)),
      }),
    ];
    const assoc: TagAssociation[] = [
      { tradeId: "old", tag: "no-stop", source: "user" },
      { tradeId: "recent", tag: "no-stop", source: "user" },
    ];
    const rows = mistakeCostTable(trades, assoc, MISTAKE_TAGS, now);
    const row = rows.find((r) => r.tag === "no-stop")!;
    expect(row.recentOccurrences).toBe(1);
    expect(row.recentCostPerOccurrence).toBe(-100);
  });
});

describe("convictionCalibration", () => {
  it("buckets conviction vs win rate; N<5 merges", () => {
    const trades: Trade[] = [];
    const conviction = new Map<string, number>();
    // 6 trades at conviction 8, 5 wins
    for (let i = 0; i < 6; i++) {
      const id = `c8-${i}`;
      trades.push(trade({ id, netPnl: i < 5 ? 100 : -50 }));
      conviction.set(id, 8);
    }
    // 3 trades at conviction 2 and 2 at conviction 5 (each bucket <5 → merged pool)
    for (let i = 0; i < 3; i++) {
      const id = `c2-${i}`;
      trades.push(trade({ id, netPnl: -80 }));
      conviction.set(id, 2);
    }
    for (let i = 0; i < 2; i++) {
      const id = `c5-${i}`;
      trades.push(trade({ id, netPnl: 40 }));
      conviction.set(id, 5);
    }
    const buckets = convictionCalibration(trades, conviction);
    const c8 = buckets.find((b) => b.label === "7-8")!;
    expect(c8.n).toBe(6);
    expect(c8.winRate).toBeCloseTo(5 / 6);
    expect(c8.merged).toBe(false);
    const c1 = buckets.find((b) => b.label === "1-3")!;
    expect(c1.merged).toBe(true);
    expect(c1.winRate).toBeNull();
    const c4 = buckets.find((b) => b.label === "4-6")!;
    expect(c4.merged).toBe(true);
    expect(buckets.find((b) => b.label.startsWith("merged"))!.n).toBe(5);
  });
});

describe("detectRevenge", () => {
  it("flags entry within 10 min after loss-close with size ≥1.25×", () => {
    const loss = trade({
      id: "loss",
      netPnl: -300,
      qty: 4,
      entryTs: new Date(Date.UTC(2026, 0, 5, 14, 0)),
      exitTs: new Date(Date.UTC(2026, 0, 5, 14, 30)),
    });
    const revenge = trade({
      id: "rev",
      netPnl: -200,
      qty: 5, // 5 >= 4 * 1.25
      entryTs: new Date(Date.UTC(2026, 0, 5, 14, 35)),
      exitTs: new Date(Date.UTC(2026, 0, 5, 15, 0)),
    });
    const assoc: TagAssociation[] = [
      { tradeId: "rev", tag: "revenge-trade", source: "journal" },
    ];
    const flags = detectRevenge([loss, revenge], assoc);
    expect(flags.length).toBe(1);
    expect(flags[0]!.tradeId).toBe("rev");
    expect(flags[0]!.minutesAfterLoss).toBe(5);
    expect(flags[0]!.flagged).toBe(true);
  });

  it("size-up alone → watch, not flagged", () => {
    const loss = trade({
      id: "loss",
      netPnl: -300,
      qty: 4,
      exitTs: new Date(Date.UTC(2026, 0, 5, 14, 30)),
    });
    const next = trade({
      id: "next",
      netPnl: 100,
      qty: 6,
      entryTs: new Date(Date.UTC(2026, 0, 5, 14, 31)),
    });
    const flags = detectRevenge([loss, next], []);
    expect(flags.length).toBe(1);
    expect(flags[0]!.flagged).toBe(false);
    expect(flags[0]!.watch).toBe(true);
  });

  it("mistake tag alone → watch", () => {
    const loss = trade({
      id: "loss",
      netPnl: -300,
      qty: 4,
      exitTs: new Date(Date.UTC(2026, 0, 5, 14, 30)),
    });
    const next = trade({
      id: "next",
      netPnl: -100,
      qty: 1,
      entryTs: new Date(Date.UTC(2026, 0, 5, 14, 33)),
    });
    const assoc: TagAssociation[] = [
      { tradeId: "next", tag: "revenge-trade", source: "journal" },
    ];
    const flags = detectRevenge([loss, next], assoc);
    expect(flags.length).toBe(1);
    expect(flags[0]!.flagged).toBe(false);
    expect(flags[0]!.watch).toBe(true);
  });

  it("entry after 10-minute window → no flag", () => {
    const loss = trade({
      id: "loss",
      netPnl: -300,
      qty: 4,
      exitTs: new Date(Date.UTC(2026, 0, 5, 14, 30)),
    });
    const late = trade({
      id: "late",
      netPnl: 50,
      qty: 10,
      entryTs: new Date(Date.UTC(2026, 0, 5, 14, 41)), // 11 min
    });
    expect(detectRevenge([loss, late], []).length).toBe(0);
  });
});

describe("afterLossBehavior", () => {
  it("splits trades entered within 60 min of a loss vs rest", () => {
    const loss = trade({
      id: "loss",
      netPnl: -100,
      entryTs: new Date(Date.UTC(2026, 0, 5, 14, 0)),
      exitTs: new Date(Date.UTC(2026, 0, 5, 14, 20)),
    });
    const soon = trade({
      id: "soon",
      netPnl: -50,
      entryTs: new Date(Date.UTC(2026, 0, 5, 14, 40)), // 20 min after loss close
    });
    const later = trade({
      id: "later",
      netPnl: 200,
      entryTs: new Date(Date.UTC(2026, 0, 5, 16, 0)),
    });
    const { afterLoss, rest } = afterLossBehavior([loss, soon, later]);
    expect(afterLoss.n).toBe(1);
    expect(afterLoss.stats.netPnl).toBe(-50);
    expect(rest.n).toBe(2);
  });
});

describe("detectSizeEscalations", () => {
  it("flags qty ≥1.5× rolling 20-trade median; 3+ in last 10 → pattern", () => {
    const trades: Trade[] = [];
    for (let i = 0; i < 4; i++) {
      trades.push(trade({ id: `base-${i}`, netPnl: 10, qty: 2 }));
    }
    for (let i = 0; i < 3; i++) {
      trades.push(trade({ id: `esc-${i}`, netPnl: -20, qty: 3.2 })); // 3.2 >= 1.5*2
    }
    const { escalations, patternAlert } = detectSizeEscalations(trades);
    expect(escalations.length).toBe(3);
    expect(patternAlert).toBe(true);
    expect(escalations[0]!.ratioToMedian).toBeCloseTo(1.6);
  });

  it("no escalation when size steady", () => {
    const trades = Array.from({ length: 10 }, (_, i) =>
      trade({ id: `s-${i}`, netPnl: 5, qty: 2 }),);
    const { escalations, patternAlert } = detectSizeEscalations(trades);
    expect(escalations.length).toBe(0);
    expect(patternAlert).toBe(false);
  });
});

describe("computeTiltScore", () => {
  it("returns 0 for empty trade set", () => {
    const r = computeTiltScore({ trades: [], associations: [], mistakeTags: MISTAKE_TAGS });
    expect(r.score).toBe(0);
  });

  it("combines weighted components", () => {
    const trades: Trade[] = [];
    // 3 flagged revenge trades (mistake tag + size up) → revenge component 100
    let t = 14 * 60;
    for (let i = 0; i < 6; i++) {
      const isLoss = i % 2 === 0;
      trades.push(
        trade({
          id: `t${i}`,
          netPnl: isLoss ? -200 : 50,
          qty: isLoss ? 2 : 2.6,
          entryTs: new Date(Date.UTC(2026, 0, 5, t / 60, t % 60)),
          exitTs: new Date(Date.UTC(2026, 0, 5, (t + 30) / 60, (t + 30) % 60)),
        }),);
      t += 30;
    }
    const assoc: TagAssociation[] = trades
      .filter((x) => x.qty === 2.6)
      .map((x) => ({ tradeId: x.id, tag: "revenge-trade", source: "journal" as const }));
    const r = computeTiltScore({ trades, associations: assoc, mistakeTags: MISTAKE_TAGS });
    expect(r.revengeComponent).toBeGreaterThan(0);
    expect(r.score).toBeGreaterThan(0);
    expect(r.score).toBeLessThanOrEqual(100);
  });
});

describe("winStreakRisk", () => {
  it("reports next-trade outcome after 3+ win streaks; scratches don't break streaks", () => {
    const trades = [
      trade({ id: "w1", netPnl: 100, exitTs: new Date(Date.UTC(2026, 0, 5, 15, 0)) }),
      trade({ id: "w2", netPnl: 100, exitTs: new Date(Date.UTC(2026, 0, 5, 15, 5)) }),
      trade({ id: "s", netPnl: 0, exitTs: new Date(Date.UTC(2026, 0, 5, 15, 10)) }),
      trade({ id: "w3", netPnl: 100, exitTs: new Date(Date.UTC(2026, 0, 5, 15, 15)) }),
      trade({ id: "after", netPnl: -150, exitTs: new Date(Date.UTC(2026, 0, 5, 15, 20)) }),
    ];
    const risks = winStreakRisk(trades);
    expect(risks.length).toBe(1);
    expect(risks[0]!.streakLength).toBe(3); // scratch didn't break it
    expect(risks[0]!.nextTradeId).toBe("after");
  });
});

describe("sessionFromHour", () => {
  it("maps US RTH hours mechanically", () => {
    expect(sessionFromHour(8)).toBe("off_hours");
    expect(sessionFromHour(9)).toBe("open");
    expect(sessionFromHour(12)).toBe("mid");
    expect(sessionFromHour(15)).toBe("close");
    expect(sessionFromHour(16)).toBe("off_hours");
  });
});

describe("decisionSupportCard", () => {
  it("N<10 → counts only, no percentages", () => {
    const trades = Array.from({ length: 8 }, (_, i) =>
      trade({ id: `h-${i}`, netPnl: 100, localHour: 9 }),);
    const card = decisionSupportCard(trades, "breakout", 9, "ES@CME");
    expect(card.countsOnly).toBe(true);
    expect(card.n).toBe(8);
    expect(card.winRate).toBeNull();
    expect(card.caption).toBe("this is history, not a prediction");
  });

  it("N≥10 → full stats with setup/session scope", () => {
    const trades = Array.from({ length: 12 }, (_, i) =>
      trade({
        id: `h-${i}`,
        netPnl: i < 8 ? 100 : -60,
        localHour: 9,
        rMultiple: i < 8 ? 1.5 : -1,
      }),);
    const card = decisionSupportCard(trades, "breakout", 9, "ES@CME");
    expect(card.countsOnly).toBe(false);
    expect(card.n).toBe(12);
    expect(card.winRate).toBeCloseTo(8 / 12);
    expect(card.avgPnl).toBeCloseTo((8 * 100 - 4 * 60) / 12);
    expect(card.scope).toContain("breakout");
    expect(card.scope).toContain("open");
  });

  it("fallback labels instrument-only scope", () => {
    const trades = Array.from({ length: 12 }, () => trade({ id: "x", netPnl: 10 }));
    const card = decisionSupportCard(trades, null, 9, "NQ@CME");
    expect(card.scope).toContain("instrument only");
  });
});

describe("missedTradeReport", () => {
  it("counts missed vs taken by setup, no hypothetical P&L", () => {
    const missed: MissedTradeCandidate[] = [
      { entryId: "e1", setup: "breakout", symbol: "ES@CME", wouldBeDirection: "long", markedAt: new Date() },
      { entryId: "e2", setup: "breakout", symbol: "NQ@CME", wouldBeDirection: null, markedAt: new Date() },
      { entryId: "e3", setup: "pullback", symbol: "ES@CME", wouldBeDirection: "short", markedAt: new Date() },
    ];
    const taken = new Map([["breakout", 14], ["other", 2]]);
    const rows = missedTradeReport(missed, taken);
    const breakout = rows.find((r) => r.setup === "breakout")!;
    expect(breakout.missedCount).toBe(2);
    expect(breakout.takenCount).toBe(14);
    expect(rows[0]!.setup).toBe("breakout"); // sorted by missed desc
    expect(rows.find((r) => r.setup === "other")!.missedCount).toBe(0);
  });
});
