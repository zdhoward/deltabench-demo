import { describe, expect, it } from "vitest";
import type { Trade } from "../domain/types.js";
import {
  RULE_KINDS,
  disciplineScore,
  evaluateAll,
  evaluateRule,
  propMonitor,
  type PropConfig,
  type PropMonitorState,
  type Rule,
  type RuleContext,
} from "./engine.js";

function rule(p: Partial<Rule> & Pick<Rule, "kind">): Rule {
  return {
    id: p.id ?? `r-${p.kind}`,
    kind: p.kind,
    severity: p.severity ?? "soft",
    weight: p.weight ?? 1,
    params: p.params ?? {},
    enabled: p.enabled ?? true,
  };
}

function trade(p: Partial<Trade> & { id: string; netPnl: number }): Trade {
  const d = (n: number) => new Date(Date.UTC(2026, 0, 5, 15, 0, n));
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
    localHour: 10,
    dayOfWeek: 1,
    strategyId: null,
      strategyVersionId: null,
  };
  return { ...base, ...p, positionId: `pos-${p.id}` };
}

function ctx(p: Partial<RuleContext> = {}): RuleContext {
  return {
    closedTrades: p.closedTrades ?? [],
    dayPnl: p.dayPnl ?? 0,
    equity: p.equity ?? 50_000,
    localSessionMinute: p.localSessionMinute ?? 600,
    mistakeTradesToday: p.mistakeTradesToday ?? 0,
    journalState: p.journalState ?? null,
    now: p.now ?? new Date(Date.UTC(2026, 0, 5, 16, 0, 0)),
    ...(p.openPositionsAtEntry !== undefined
      ? { openPositionsAtEntry: p.openPositionsAtEntry }
 : {}),
  };
}

describe("rule catalog", () => {
  it("defines the spec'd rule kinds (10 v0.1/v0.2 + 3 v0.3 roster + the", () => {
    expect(RULE_KINDS.length).toBe(14);
    expect(RULE_KINDS).toContain("max_risk_per_trade");
    expect(RULE_KINDS).toContain("journal_condition");
    expect(RULE_KINDS).toContain("cooldown_after_losses");
    expect(RULE_KINDS).toContain("max_open_positions");
  });
});

describe("evaluateRule", () => {
  it("max_risk_per_trade: % of equity", () => {
    const r = rule({ kind: "max_risk_per_trade", params: { maxPct: 1.0 } });
    const ok = evaluateRule(r, ctx(), { qty: 1, riskDollars: 400, rr: null });
    expect(ok.outcome).toBe("pass"); // 400/50000 = 0.8%
    const bad = evaluateRule(r, ctx(), { qty: 1, riskDollars: 800, rr: null });
    expect(bad.outcome).toBe("violation");
  });

  it("max_risk_per_trade: no stop → pass (never guess risk)", () => {
    const r = rule({ kind: "max_risk_per_trade", params: { maxPct: 1.0 } });
    const v = evaluateRule(r, ctx(), { qty: 1, riskDollars: null, rr: null });
    expect(v.outcome).toBe("pass");
  });

  it("max_daily_loss: violation only past the limit", () => {
    const r = rule({ kind: "max_daily_loss", params: { maxLoss: 500 } });
    expect(evaluateRule(r, ctx({ dayPnl: -400 }), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("pass");
    expect(evaluateRule(r, ctx({ dayPnl: -550 }), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("violation");
  });

  it("max_position_size", () => {
    const r = rule({ kind: "max_position_size", params: { maxQty: 2 } });
    expect(evaluateRule(r, ctx(), { qty: 2, riskDollars: null, rr: null }).outcome).toBe("pass");
    expect(evaluateRule(r, ctx(), { qty: 3, riskDollars: null, rr: null }).outcome).toBe("violation");
  });

  it("min_rr: unknown R:R → warn (never guess)", () => {
    const r = rule({ kind: "min_rr", params: { minRr: 2 } });
    expect(evaluateRule(r, ctx(), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("warn");
    expect(evaluateRule(r, ctx(), { qty: 1, riskDollars: null, rr: 3 }).outcome).toBe("pass");
    expect(evaluateRule(r, ctx(), { qty: 1, riskDollars: null, rr: 1.5 }).outcome).toBe("violation");
  });

  it("max_trades_per_day counts closed trades", () => {
    const r = rule({ kind: "max_trades_per_day", params: { maxTrades: 3 } });
    const trades = [trade({ id: "a", netPnl: 10 }), trade({ id: "b", netPnl: -5 })];
    expect(evaluateRule(r, ctx({ closedTrades: trades }), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("pass");
    const three = [...trades, trade({ id: "c", netPnl: 5 })];
    expect(evaluateRule(r, ctx({ closedTrades: three }), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("violation");
  });

  it("session_window bounds", () => {
    const r = rule({ kind: "session_window", params: { startMinute: 570, endMinute: 960 } });
    expect(evaluateRule(r, ctx({ localSessionMinute: 600 }), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("pass");
    expect(evaluateRule(r, ctx({ localSessionMinute: 1200 }), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("violation");
  });

  it("cooldown_after_losses: active window blocks, elapsed allows", () => {
    const r = rule({ kind: "cooldown_after_losses", params: { losses: 2, minutes: 30 } });
    const twoLosses = [
      trade({ id: "l1", netPnl: -100, exitTs: new Date(Date.UTC(2026, 0, 5, 15, 0)) }),
      trade({ id: "l2", netPnl: -100, exitTs: new Date(Date.UTC(2026, 0, 5, 15, 10)) }),
    ];
    // now = 15:20, cooldown ends 15:40 → violation
    const blocked = evaluateRule(
      r,
      ctx({ closedTrades: twoLosses, now: new Date(Date.UTC(2026, 0, 5, 15, 20)) }),
      { qty: 1, riskDollars: null, rr: null },);
    expect(blocked.outcome).toBe("violation");
    // now = 15:45 → pass
    const ok = evaluateRule(
      r,
      ctx({ closedTrades: twoLosses, now: new Date(Date.UTC(2026, 0, 5, 15, 45)) }),
      { qty: 1, riskDollars: null, rr: null },);
    expect(ok.outcome).toBe("pass");
  });

  it("cooldown ignores scratches in the streak (DIVE3 semantics)", () => {
    const r = rule({ kind: "cooldown_after_losses", params: { losses: 2, minutes: 30 } });
    const one = [
      trade({ id: "l1", netPnl: -100, exitTs: new Date(Date.UTC(2026, 0, 5, 15, 0)) }),
      trade({ id: "s", netPnl: 0, exitTs: new Date(Date.UTC(2026, 0, 5, 15, 5)) }),
    ];
    const v = evaluateRule(
      r,
      ctx({ closedTrades: one, now: new Date(Date.UTC(2026, 0, 5, 15, 20)) }),
      { qty: 1, riskDollars: null, rr: null },);
    expect(v.outcome).toBe("pass"); // streak = 1 < 2
  });

  it("max_consecutive_losses", () => {
    const r = rule({ kind: "max_consecutive_losses", params: { max: 3 } });
    const three = [
      trade({ id: "a", netPnl: -50, exitTs: new Date(Date.UTC(2026, 0, 5, 14)) }),
      trade({ id: "b", netPnl: -50, exitTs: new Date(Date.UTC(2026, 0, 5, 14, 5)) }),
      trade({ id: "c", netPnl: -50, exitTs: new Date(Date.UTC(2026, 0, 5, 14, 10)) }),
    ];
    expect(evaluateRule(r, ctx({ closedTrades: three }), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("pass");
    const four = [...three, trade({ id: "d", netPnl: -50, exitTs: new Date(Date.UTC(2026, 0, 5, 14, 15)) })];
    expect(evaluateRule(r, ctx({ closedTrades: four }), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("violation");
  });

  it("max_mistake_tags counts today's mistake trades", () => {
    const r = rule({ kind: "max_mistake_tags", params: { max: 1 } });
    expect(evaluateRule(r, ctx({ mistakeTradesToday: 1 }), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("pass");
    expect(evaluateRule(r, ctx({ mistakeTradesToday: 2 }), { qty: 1, riskDollars: null, rr: null }).outcome).toBe("violation");
  });

  it("journal_condition: warns on recent negative entries (the hook)", () => {
    const r = rule({ kind: "journal_condition", params: { minNegativeEntries: 1 } });
    const clean = evaluateRule(
      r,
      ctx({ journalState: { recentNegativeEntries: 0, lookbackMinutes: 30, tiltScore: null } }),
      { qty: 1, riskDollars: null, rr: null },);
    expect(clean.outcome).toBe("pass");
    const tilted = evaluateRule(
      r,
      ctx({ journalState: { recentNegativeEntries: 2, lookbackMinutes: 30, tiltScore: 70 } }),
      { qty: 1, riskDollars: null, rr: null },);
    expect(tilted.outcome).toBe("warn");
    if (tilted.outcome === "warn") expect(tilted.detail).toContain("negative journal entries");
  });

  it("max_open_positions passes at the limit boundary, violates beyond, warns when the count is absent ", () => {
    const r = rule({ kind: "max_open_positions", params: { maxPositions: 2 } });
    // at the boundary: pass (2 open at entry, max 2)
    expect(
      evaluateRule(r, ctx({ openPositionsAtEntry: 2 }), { qty: 1, riskDollars: null, rr: null })
        .outcome,).toBe("pass");
    // beyond: violation, detail names both numbers
    const v = evaluateRule(r, ctx({ openPositionsAtEntry: 3 }), {
      qty: 1,
      riskDollars: null,
      rr: null,
    });
    expect(v.outcome).toBe("violation");
    expect(v).toMatchObject({
      detail: expect.stringContaining("3 positions open at entry, max 2"),
    });
    // absent: LOUD warn — never a silent pass (§47)
    const w = evaluateRule(r, ctx(), { qty: 1, riskDollars: null, rr: null });
    expect(w.outcome).toBe("warn");
    expect(w).toMatchObject({
      detail: expect.stringContaining("open-position count absent"),
    });
    // zero open positions is a pass, not an absent value
    expect(
      evaluateRule(r, ctx({ openPositionsAtEntry: 0 }), { qty: 1, riskDollars: null, rr: null })
        .outcome,).toBe("pass");
  });

  it("disabled rules always pass", () => {
    const r = rule({ kind: "max_position_size", params: { maxQty: 1 }, enabled: false });
    expect(evaluateRule(r, ctx(), { qty: 99, riskDollars: null, rr: null }).outcome).toBe("pass");
  });
});

describe("disciplineScore", () => {
  it("weights pass/warn/violation and punishes hard violations", () => {
    const rules = [
      rule({ id: "r1", kind: "max_daily_loss", weight: 3, params: { maxLoss: 500 } }),
      rule({ id: "r2", kind: "min_rr", weight: 2, params: { minRr: 2 } }),
      rule({ id: "r3", kind: "max_position_size", weight: 1, severity: "hard", params: { maxQty: 2 } }),
    ];
    const c = ctx({ dayPnl: -600 });
    const verdicts = evaluateAll(rules, c, { qty: 5, riskDollars: null, rr: null });
    // r1: violation (soft), r2: warn, r3: violation (hard)
    const s = disciplineScore(verdicts, rules);
    expect(s.violated).toBe(2);
    expect(s.warned).toBe(1);
    expect(s.hardViolations).toBe(1);
    // weighted = 0 (r1) + 1.0 (r2 half) + 0 (r3) = 1 / 6 → 16.7 − 10 hard penalty
    expect(s.score).toBe(Math.max(0, Math.round((1 / 6) * 100) - 10));
  });

  it("perfect compliance scores 100", () => {
    const rules = [
      rule({ id: "r1", kind: "max_daily_loss", params: { maxLoss: 500 } }),
      rule({ id: "r2", kind: "max_position_size", params: { maxQty: 2 } }),
    ];
    const verdicts = evaluateAll(rules, ctx(), { qty: 1, riskDollars: 100, rr: null });
    const s = disciplineScore(verdicts, rules);
    expect(s.score).toBe(100);
    expect(s.passed).toBe(2);
  });
});

describe("propMonitor", () => {
  const cfg: PropConfig = {
    firm: "MyFundedFutures",
    phase: "evaluation",
    startingBalance: 50_000,
    profitTarget: 3_000,
    maxDailyLoss: 500,
    maxOverallDrawdown: 2_500,
    drawdownType: "trailing",
    consistencyMaxDayPct: 40,
    minTradingDays: 5,
  };

  function state(p: Partial<PropMonitorState> = {}): PropMonitorState {
    return {
      balance: p.balance ?? 50_000,
      highWaterMark: p.highWaterMark ?? 50_000,
      dayPnl: p.dayPnl ?? 0,
      tradingDaysUsed: p.tradingDaysUsed ?? 0,
      bestDayPnl: p.bestDayPnl ?? 0,
    };
  }

  it("fresh account: full headroom", () => {
    const m = propMonitor(cfg, state());
    expect(m.dailyLossHeadroom).toBe(500);
    expect(m.drawdownLimit).toBe(47_500);
    expect(m.drawdownHeadroom).toBe(2_500);
    expect(m.profitToTarget).toBe(3_000);
    expect(m.tradingDaysRemaining).toBe(5);
    expect(m.consistencyBreach).toBe(false);
    expect(m.projectedDaysToTarget).toBeNull();
  });

  it("mid-loss day: daily headroom shrinks by day P&L", () => {
    const m = propMonitor(cfg, state({ dayPnl: -350 }));
    expect(m.dailyLossHeadroom).toBe(150);
  });

  it("trailing drawdown follows the high-water mark", () => {
    const m = propMonitor(cfg, state({ balance: 51_800, highWaterMark: 52_300 }));
    expect(m.drawdownLimit).toBe(49_800); // HWM 52,300 − 2,500
    expect(m.drawdownHeadroom).toBe(2_000);
  });

  it("static drawdown stays anchored to the starting balance", () => {
    const staticCfg = { ...cfg, drawdownType: "static" as const };
    const m = propMonitor(staticCfg, state({ balance: 51_800, highWaterMark: 52_300 }));
    expect(m.drawdownLimit).toBe(47_500);
    expect(m.drawdownHeadroom).toBe(4_300);
  });

  it("consistency rule: best-day share of total profit", () => {
    // total profit 1,000; best day 450 = 45% > 40% → breach
    const m = propMonitor(cfg, state({ balance: 51_000, bestDayPnl: 450, tradingDaysUsed: 4 }));
    expect(m.bestDayPct).toBeCloseTo(45);
    expect(m.consistencyBreach).toBe(true);
    const m2 = propMonitor(cfg, state({ balance: 51_000, bestDayPnl: 350, tradingDaysUsed: 4 }));
    expect(m2.bestDayPct).toBeCloseTo(35);
    expect(m2.consistencyBreach).toBe(false);
  });

  it("pace projection: days to target at current $/day", () => {
    const m = propMonitor(cfg, state({ balance: 51_000, tradingDaysUsed: 4 }));
    // 250/day → 2000 remaining → 8 days
    expect(m.projectedDaysToTarget).toBe(8);
  });

  it("target reached → 0 remaining", () => {
    const m = propMonitor(cfg, state({ balance: 53_000, tradingDaysUsed: 6 }));
    expect(m.profitToTarget).toBe(0);
    expect(m.projectedDaysToTarget).toBe(0);
  });
});
