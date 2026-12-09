/**
 * Prop pass/fail projection unit tests (slice 07) — hand-computed
 * fixtures against the shipped monitor semantics. Every number in
 * every assertion was walked by hand from the rules below; the
 * demo-checkpoint math reuses propMonitor directly (no drift).
 */
import { describe, expect, it } from "vitest";
import { accountLocalDay, propMonitor, type MonitorTrade, type PropConfigRules } from "./prop.js";
import { projectChallenge, PROJECTION_ASSUMPTIONS } from "./projection.js";

/** Fixture challenge: a CME-style evaluation (the config shape the
 * shipped monitor covers; planner ruling: no preset library — demo
 * data carries the example, and this fixture stands in for it). */
const RULES: PropConfigRules = {
  firmName: "Fixture Prop",
  phase: "evaluation",
  startingBalance: 50_000,
  profitTarget: 4_000,
  maxDailyLoss: 1_000,
  drawdownType: "static",
  maxDrawdown: 2_500,
  minTradingDays: 5,
};

const TZ = "America/New_York";
/** 10:00 ET same-day close instants (well inside the local day;
 * the cross-midnight fixture below exercises the session edge). */
const day = (iso: string) => new Date(`${iso}T15:00:00Z`);
/** one trade per day at the given realized net P&L */
const traj = (...pnls: [string, number][]): MonitorTrade[] =>
  pnls.map(([d, netPnl]) => ({ netPnl, exitTs: day(d) }));

const SRC = {
  type: "journal" as const,
  accountId: "acct-1",
  accountName: "Fixture Account",
  currency: "USD",
  timeZone: TZ,
  configId: "cfg-1",
  configEffectiveDate: "2024-01-01",
};

describe("projectChallenge — the fixture challenge", () => {
  it("projects a PASS: target completed last names the binding constraint", () => {
    // cum: 700, 1400, 2100, 2800, 3400, 4300 — target met day 6,
    // day minimum met day 5 → pass on day 6, binding profit-target
    const trades = traj(
      ["2024-01-08", 700],
      ["2024-01-09", 700],
      ["2024-01-10", 700],
      ["2024-01-11", 700],
      ["2024-01-12", 600],
      ["2024-01-15", 900],);
    const p = projectChallenge(RULES, trades, SRC);
    expect(p.status).toBe("pass");
    expect(p.bindingConstraint).toBe("profit-target");
    expect(p.verdictDate).toBe("2024-01-15");
    expect(p.rulesStatus.profitTarget.netPnl).toBe(4300);
    expect(p.rulesStatus.profitTarget.met).toBe(true);
    expect(p.rulesStatus.tradingDays.count).toBe(6);
    expect(p.rulesStatus.dailyLoss.state).toBe("ok");
    expect(p.rulesStatus.drawdown.state).toBe("ok");
    expect(p.rulesStatus.drawdown.drawdown).toBe(0);
    expect(p.remaining).toBeNull();
    // the replay has one checkpoint per trading day
    expect(p.dayByDay.map((d) => d.date)).toEqual([
      "2024-01-08",
      "2024-01-09",
      "2024-01-10",
      "2024-01-11",
      "2024-01-12",
      "2024-01-15",
    ]);
    expect(p.dayByDay[5]!.cumNetPnl).toBe(4300);
    expect(p.input).toEqual({
      tradeCount: 6,
      tradingDayCount: 6,
      firstDay: "2024-01-08",
      lastDay: "2024-01-15",
    });
  });

  it("projects the daily-loss failure mode at the first crossing close", () => {
    const trades = traj(["2024-01-08", -1200]);
    const p = projectChallenge(RULES, trades, SRC);
    expect(p.status).toBe("fail");
    expect(p.bindingConstraint).toBe("daily-loss");
    expect(p.verdictDate).toBe("2024-01-08");
    expect(p.rulesStatus.dailyLoss.lossUsed).toBe(1200);
    expect(p.rulesStatus.dailyLoss.state).toBe("breached");
    expect(p.rulesStatus.drawdown.drawdown).toBe(1200); // below its limit: not implicated
    expect(p.rulesStatus.drawdown.state).toBe("ok");
    // verdict day is the FIRST checkpoint — nothing replayed past it
    expect(p.dayByDay).toHaveLength(1);
  });

  it("projects the static drawdown failure mode without a daily-loss breach", () => {
    // three days at -900: each under the 1000 daily limit (state
    // "approaching" at >= 80%), cumulative equity 47,300 → 2,700
    // below start ≥ 2,500 limit on day 3
    const trades = traj(
      ["2024-01-08", -900],
      ["2024-01-09", -900],
      ["2024-01-10", -900],);
    const p = projectChallenge(RULES, trades, SRC);
    expect(p.status).toBe("fail");
    expect(p.bindingConstraint).toBe("drawdown");
    expect(p.verdictDate).toBe("2024-01-10");
    expect(p.rulesStatus.drawdown.drawdown).toBe(2700);
    expect(p.rulesStatus.drawdown.state).toBe("breached");
    expect(p.rulesStatus.dailyLoss.state).toBe("approaching"); // 900 of 1000, never breached
    expect(p.dayByDay).toHaveLength(3);
    // the intermediate checkpoints are facts: approaching, then breached
    expect(p.dayByDay[0]!.dailyLossState).toBe("approaching");
    expect(p.dayByDay[0]!.drawdownState).toBe("ok");
    expect(p.dayByDay[1]!.drawdownState).toBe("ok"); // 1800 of 2500 — under the 2000 approaching line
    expect(p.dayByDay[2]!.drawdownState).toBe("breached");
  });

  it("projects the TRAILING drawdown failure mode — the measure the config names", () => {
    const trailing = { ...RULES, drawdownType: "trailing" as const };
    // +2000 makes peak 52,000; three -900 days take equity to
    // 49,300 — 2,700 below the peak (breached) while only 700 below
    // start (static would NOT breach: the trailing measure is what fires)
    const trades = traj(
      ["2024-01-08", 2000],
      ["2024-01-09", -900],
      ["2024-01-10", -900],
      ["2024-01-11", -900],);
    const p = projectChallenge(trailing, trades, SRC);
    expect(p.status).toBe("fail");
    expect(p.bindingConstraint).toBe("drawdown");
    expect(p.verdictDate).toBe("2024-01-11");
    expect(p.rulesStatus.drawdown.drawdown).toBe(2700);
    expect(p.rulesStatus.drawdown.type).toBe("trailing");
    // the same trajectory under STATIC does not fail at all
    const s = projectChallenge(RULES, trades, SRC);
    expect(s.status).toBe("in_progress");
    expect(s.rulesStatus.drawdown.drawdown).toBe(700);
  });

  it("projects day-count exhaustion: target met, trajectory ends short of the minimum", () => {
    // four days of +1300 = 5,200 ≥ 4,000 target, but the trajectory
    // exhausts at 4 of the 5 required days — no verdict invented
    const trades = traj(
      ["2024-01-08", 1300],
      ["2024-01-09", 1300],
      ["2024-01-10", 1300],
      ["2024-01-11", 1300],);
    const p = projectChallenge(RULES, trades, SRC);
    expect(p.status).toBe("in_progress");
    expect(p.bindingConstraint).toBe("trading-days-minimum");
    expect(p.verdictDate).toBeNull();
    expect(p.rulesStatus.profitTarget.met).toBe(true);
    expect(p.rulesStatus.profitTarget.netPnl).toBe(5200);
    expect(p.rulesStatus.tradingDays.count).toBe(4);
    expect(p.remaining).toEqual({ profit: 0, tradingDays: 1 });
  });

  it("names the profit target as the binding constraint while it is unmet", () => {
    const trades = traj(["2024-01-08", 100], ["2024-01-09", 100]);
    const p = projectChallenge(RULES, trades, SRC);
    expect(p.status).toBe("in_progress");
    expect(p.bindingConstraint).toBe("profit-target");
    expect(p.remaining).toEqual({ profit: 3800, tradingDays: 3 });
  });

  it("an empty trajectory is in progress with full distance facts", () => {
    const p = projectChallenge(RULES, [], SRC);
    expect(p.status).toBe("in_progress");
    expect(p.bindingConstraint).toBe("profit-target");
    expect(p.dayByDay).toEqual([]);
    expect(p.remaining).toEqual({ profit: 4000, tradingDays: 5 });
    expect(p.input).toEqual({
      tradeCount: 0,
      tradingDayCount: 0,
      firstDay: null,
      lastDay: null,
    });
  });

  it("bucket futures sessions crossing midnight onto the account-local day (ADR 0002)", () => {
    // 2024-01-09T02:30Z is 21:30 ET on Jan 8 — same local day as a
    // 16:00 ET close earlier that evening; the two closes are ONE
    // trading day and ONE daily-loss bucket
    const trades: MonitorTrade[] = [
      { netPnl: 100, exitTs: new Date("2024-01-08T21:00:00Z") },
      { netPnl: -1500, exitTs: new Date("2024-01-09T02:30:00Z") },
    ];
    const p = projectChallenge(RULES, trades, SRC);
    expect(p.status).toBe("fail");
    expect(p.bindingConstraint).toBe("daily-loss");
    expect(p.verdictDate).toBe("2024-01-08");
    expect(p.input.tradingDayCount).toBe(1);
    expect(p.dayByDay).toHaveLength(1);
    expect(p.dayByDay[0]!.dayNet).toBe(-1400);
    // the monitor's own day derivation agrees
    expect(accountLocalDay(new Date("2024-01-09T02:30:00Z"), TZ)).toBe("2024-01-08");
  });
});

describe("projectChallenge — no drift, determinism, receipt", () => {
  const trades = traj(
    ["2024-01-08", 700],
    ["2024-01-09", -400],
    ["2024-01-10", 1300],
    ["2024-01-11", 900],
    ["2024-01-12", 1600],);

  it("every checkpoint IS a monitor evaluation on the closed-through-that-day prefix", () => {
    const p = projectChallenge(RULES, trades, SRC);
    // independent recomputation: propMonitor on each prefix, with
    // the same day-derivation the projector uses
    const ordered = [...trades].sort(
      (a, b) => a.exitTs.getTime() - b.exitTs.getTime(),);
    const prefixes: MonitorTrade[][] = [];
    for (let i = 0; i < ordered.length; i++) prefixes.push(ordered.slice(0, i + 1));
    const days = p.dayByDay.map((d) => d.date);
    expect(days).toEqual(["2024-01-08", "2024-01-09", "2024-01-10", "2024-01-11", "2024-01-12"]);
    for (let i = 0; i < prefixes.length; i++) {
      const prefix = prefixes[i]!;
      const now = prefix[prefix.length - 1]!.exitTs;
      const m = propMonitor(RULES, prefix, TZ, now);
      expect(p.dayByDay[i]!.monitor).toEqual(m); // no drift, checkpoint by checkpoint
      expect(p.dayByDay[i]!.cumNetPnl).toBe(m.netPnl);
      expect(p.dayByDay[i]!.dailyLossState).toBe(m.dailyLoss.state);
    }
    // the final checkpoint equals one monitor evaluation over the whole set
    const whole = propMonitor(RULES, ordered, TZ, ordered[ordered.length - 1]!.exitTs);
    expect(p.rulesStatus.profitTarget.netPnl).toBe(whole.netPnl);
    expect(p.rulesStatus.tradingDays.count).toBe(whole.tradingDays.count);
    // cum 700, 300, 1600, 2500, 4100 → target met day 5, days met day 5
    expect(p.status).toBe("pass");
    expect(p.bindingConstraint).toBe("trading-days-minimum"); // both completed on day 5; days is the named constraint
    expect(p.verdictDate).toBe("2024-01-12");
  });

  it("is deterministic: same inputs → byte-identical output (receipt carries no timestamps)", () => {
    const a = projectChallenge(RULES, trades, SRC);
    const b = projectChallenge(RULES, [...trades], { ...SRC });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("the receipt echoes the config, names the source, and displays every assumption", () => {
    const p = projectChallenge(RULES, trades, SRC);
    expect(p.receipt.config).toEqual(RULES);
    expect(p.receipt.source.type).toBe("journal");
    expect(p.receipt.source.accountId).toBe("acct-1");
    expect(p.receipt.source.currency).toBe("USD");
    expect(p.receipt.source.configId).toBe("cfg-1");
    expect(p.receipt.source.configEffectiveDate).toBe("2024-01-01");
    expect(p.receipt.assumptions).toEqual(PROJECTION_ASSUMPTIONS);
    // every assumption is stated in the affirmative — no silent gaps
    for (const a of p.receipt.assumptions) {
      expect(a.id).toMatch(/^[a-z-]+$/);
      expect(a.assumption.length).toBeGreaterThan(40);
    }
  });

  it("a backtest source rides the receipt with its open-at-end fact recorded, never folded in", () => {
    const p = projectChallenge(RULES, trades, {
      type: "backtest",
      accountId: "acct-1",
      accountName: "Fixture Account",
      currency: "USD",
      timeZone: TZ,
      configId: "cfg-1",
      configEffectiveDate: "2024-01-01",
      backtestRunId: "run-1",
      openAtEndUnrealized: -250,
    });
    expect(p.receipt.source.backtestRunId).toBe("run-1");
    expect(p.receipt.source.openAtEndUnrealized).toBe(-250);
    // the open position changes NOTHING in the verdict math
    expect(p.status).toBe("pass");
    expect(p.verdictDate).toBe("2024-01-12");
  });
});
