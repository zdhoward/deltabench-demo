import { describe, expect, it } from "vitest";
import {
  DEFAULT_POINT_WEIGHTS,
  computeDisciplineScore,
  disciplinePoints,
  rankFor,
  type DisciplineInputs,
} from "./score.js";

function inputs(p: Partial<DisciplineInputs> = {}): DisciplineInputs {
  return {
    daysJournaled: p.daysJournaled ?? 0,
    totalDays: p.totalDays ?? 0,
    debriefsCompleted: p.debriefsCompleted ?? 0,
    tradesTagged: p.tradesTagged ?? 0,
    totalTrades: p.totalTrades ?? 0,
    rulesCompliantTrades: p.rulesCompliantTrades ?? 0,
    rulesBrokenTrades: p.rulesBrokenTrades ?? 0,
    journalingStreak: p.journalingStreak ?? 0,
    dailyLossBreaches: p.dailyLossBreaches ?? 0,
    afterLossExpectancy: p.afterLossExpectancy ?? null,
    restExpectancy: p.restExpectancy ?? null,
    maxDrawdownFrac: p.maxDrawdownFrac ?? 0,
    sizeVariation: p.sizeVariation ?? null,
  };
}

describe("disciplinePoints — process, not profits", () => {
  it("awards for journaling, debriefs, compliance, tags, streaks", () => {
    const pts = disciplinePoints(
      inputs({
        daysJournaled: 10,
        debriefsCompleted: 3,
        rulesCompliantTrades: 20,
        tradesTagged: 15,
        journalingStreak: 14,
      }),);
    // 10*10 + 3*15 + 20*2 + 15*2 + 2 streak bonuses (14/7=2)*20 = 100+45+40+30+40
    expect(pts).toBe(255);
  });

  it("losing while compliant still earns; winning while breaking earns nothing", () => {
    // compliant trades count regardless of P&L; broken trades contribute 0
    const pts = disciplinePoints(inputs({ rulesCompliantTrades: 5, rulesBrokenTrades: 95 }));
    expect(pts).toBe(10); // only the 5 compliant × 2
  });

  it("caps at the window max (anti tag-spam farming)", () => {
    const pts = disciplinePoints(
      inputs({ daysJournaled: 1000, debriefsCompleted: 1000 }),
      { ...DEFAULT_POINT_WEIGHTS, perWindowMax: 500 },);
    expect(pts).toBe(500);
  });
});

describe("rankFor — 8 ranks", () => {
  it("starts at Spectator and climbs", () => {
    expect(rankFor(0).name).toBe("Spectator");
    expect(rankFor(299).name).toBe("Spectator");
    expect(rankFor(300).name).toBe("Apprentice");
    expect(rankFor(800).name).toBe("Practitioner");
    expect(rankFor(1600).name).toBe("Consistent");
    expect(rankFor(2800).name).toBe("Professional");
    expect(rankFor(4400).name).toBe("Edge Keeper");
    expect(rankFor(6800).name).toBe("Institutional");
    expect(rankFor(10_000).name).toBe("Market Master");
  });

  it("reports level, next threshold, and progress", () => {
    const r = rankFor(400);
    expect(r.level).toBe(2);
    expect(r.nextThreshold).toBe(800);
    expect(r.progress).toBeCloseTo(100 / 500);
    const top = rankFor(20_000);
    expect(top.nextThreshold).toBeNull();
    expect(top.progress).toBe(1);
  });
});

describe("computeDisciplineScore — radar", () => {
  it("perfect process scores high across all dimensions", () => {
    const r = computeDisciplineScore(
      inputs({
        daysJournaled: 20,
        totalDays: 20,
        debriefsCompleted: 20,
        rulesCompliantTrades: 50,
        rulesBrokenTrades: 0,
        tradesTagged: 50,
        journalingStreak: 20,
        dailyLossBreaches: 0,
        afterLossExpectancy: 100,
        restExpectancy: 80,
        maxDrawdownFrac: 0,
        sizeVariation: 0.05,
      }),);
    expect(r.score).toBeGreaterThanOrEqual(90);
    expect(r.radar.find((d) => d.key === "compliance")!.score).toBe(100);
    expect(r.radar.find((d) => d.key === "journaling")!.score).toBe(100);
    expect(r.points).toBeGreaterThan(0);
    expect(r.rank.level).toBeGreaterThanOrEqual(2);
  });

  it("rule-breaking drag: compliance dimension collapses, points stay earned via process", () => {
    const r = computeDisciplineScore(
      inputs({
        daysJournaled: 20,
        totalDays: 20,
        rulesCompliantTrades: 1,
        rulesBrokenTrades: 49,
        dailyLossBreaches: 2,
        maxDrawdownFrac: 0.2,
      }),);
    expect(r.radar.find((d) => d.key === "compliance")!.score).toBe(2);
    expect(r.radar.find((d) => d.key === "drawdown")!.score).toBeLessThanOrEqual(35);
    expect(r.score).toBeLessThan(60);
  });

  it("recovery dimension: after-loss expectancy better than rest → high", () => {
    const good = computeDisciplineScore(
      inputs({ afterLossExpectancy: 120, restExpectancy: 60 }),);
    expect(good.radar.find((d) => d.key === "recovery")!.score).toBe(100);
    const bad = computeDisciplineScore(
      inputs({ afterLossExpectancy: -60, restExpectancy: 60 }),);
    expect(bad.radar.find((d) => d.key === "recovery")!.score).toBe(0);
  });

  it("no-data dimensions report neutral 50, not fake confidence", () => {
    const r = computeDisciplineScore(inputs({}));
    expect(r.radar.find((d) => d.key === "risk")!.score).toBe(50);
    expect(r.radar.find((d) => d.key === "recovery")!.score).toBe(50);
    expect(r.score).toBe(50);
  });

  it("size variation maps to risk consistency", () => {
    const steady = computeDisciplineScore(inputs({ sizeVariation: 0.1 }));
    const wild = computeDisciplineScore(inputs({ sizeVariation: 0.9 }));
    expect(steady.radar.find((d) => d.key === "risk")!.score).toBe(90);
    expect(wild.radar.find((d) => d.key === "risk")!.score).toBe(10);
  });
});
