/**
 * Prop guardrail math (v0.2-003): breach/approach states, static and
 * trailing drawdown, and the day-boundary rule — futures sessions
 * crossing midnight land on the ACCOUNT-LOCAL day derived through
 * localParts (ADR 0002), never a parallel calendar. A session that
 * closes after midnight local time counts on the day it closes,
 * exactly like the dashboard calendar.
 */
import { describe, expect, it } from "vitest";
import {
  accountLocalDay,
  guardrailState,
  propMonitor,
  tradingDays,
  type MonitorTrade,
  type PropConfigRules,
} from "./prop.js";

const NY = "America/New_York";

const RULES: PropConfigRules = {
  firmName: "Apex Test",
  phase: "evaluation",
  startingBalance: 50000,
  profitTarget: 3000,
  maxDailyLoss: 500,
  drawdownType: "trailing",
  maxDrawdown: 2500,
  minTradingDays: 5,
};

function t(exit: string, netPnl: number): MonitorTrade {
  return { exitTs: new Date(exit), netPnl };
}

describe("guardrailState", () => {
  it("ok below 80%, approaching in the last 20%, breached at the limit", () => {
    expect(guardrailState(399, 500)).toBe("ok");
    expect(guardrailState(400, 500)).toBe("approaching");
    expect(guardrailState(499.99, 500)).toBe("approaching");
    expect(guardrailState(500, 500)).toBe("breached");
    expect(guardrailState(650, 500)).toBe("breached");
  });

  it("a positive day is 0 usage, never a negative loss", () => {
    expect(guardrailState(0, 500)).toBe("ok");
  });
});

describe("day boundaries (ADR 0002 — localParts day rule)", () => {
  it("a session closing after midnight local lands on its close day", () => {
    // 2026-02-13 22:00 EST = 2026-02-14 03:00 UTC; closes 02:00 UTC
    // on the 14th = 21:00 on the 13th local
    expect(accountLocalDay(new Date("2026-02-14T02:00:00Z"), NY)).toBe("2026-02-13");
    // 18:00 UTC on the 14th = 13:00 local on the 14th
    expect(accountLocalDay(new Date("2026-02-14T18:00:00Z"), NY)).toBe("2026-02-14");
  });

  it("overnight-crossing trades count on the account-local close day", () => {
    // three exits: two local-day 2026-02-13 (one past UTC midnight), one on the 14th
    const days = tradingDays(
      [
        t("2026-02-13T15:00:00Z", 100), // 10:00 EST Feb 13
        t("2026-02-14T02:00:00Z", -50), // 21:00 EST Feb 13 — past UTC midnight
        t("2026-02-14T18:00:00Z", 75), // 13:00 EST Feb 14
      ],
      NY,);
    expect([...days].sort()).toEqual(["2026-02-13", "2026-02-14"]);
  });

  it("daily loss buckets the midnight-crossing trade into its local day", () => {
    const now = new Date("2026-02-14T18:00:00Z"); // 13:00 EST Feb 14
    const m = propMonitor(
      RULES,
      [
        t("2026-02-13T15:00:00Z", 200), // local Feb 13
        t("2026-02-14T02:00:00Z", -480), // 21:00 EST Feb 13 — local Feb 13
      ],
      NY,
      now,);
    // the -480 belongs to local Feb 13, not "today" (Feb 14)
    expect(m.dailyLoss.lossUsed).toBe(0);
    expect(m.dailyLoss.dayNet).toBe(0);
  });
});

describe("propMonitor", () => {
  it("computes daily loss vs limit and states honestly", () => {
    const now = new Date("2026-02-13T20:00:00Z"); // 15:00 EST Feb 13
    const m = propMonitor(
      RULES,
      [t("2026-02-13T15:00:00Z", -200), t("2026-02-13T16:00:00Z", -50)],
      NY,
      now,);
    expect(m.dailyLoss.lossUsed).toBe(250);
    expect(m.dailyLoss.state).toBe("ok");
    expect(m.netPnl).toBe(-250);
  });

  it("breaches the daily loss at the limit", () => {
    const now = new Date("2026-02-13T20:00:00Z");
    const m = propMonitor(RULES, [t("2026-02-13T15:00:00Z", -500)], NY, now);
    expect(m.dailyLoss.state).toBe("breached");
    expect(m.dailyLoss.lossUsed).toBe(500);
  });

  it("approaches within the last 20% of the daily limit", () => {
    const now = new Date("2026-02-13T20:00:00Z");
    const m = propMonitor(RULES, [t("2026-02-13T15:00:00Z", -430)], NY, now);
    expect(m.dailyLoss.state).toBe("approaching");
  });

  it("a net-positive day uses zero loss, never negative usage", () => {
    const now = new Date("2026-02-13T20:00:00Z");
    const m = propMonitor(RULES, [t("2026-02-13T15:00:00Z", 700)], NY, now);
    expect(m.dailyLoss.lossUsed).toBe(0);
    expect(m.dailyLoss.dayNet).toBe(700);
  });

  it("trailing drawdown measures from peak equity", () => {
    const now = new Date("2026-02-20T20:00:00Z");
    const m = propMonitor(
      RULES,
      [t("2026-02-13T15:00:00Z", 1000), t("2026-02-14T15:00:00Z", -2000)],
      NY,
      now,);
    // peak 51000, now 49000 → trailing drawdown 2000 of 2500 (80% — approaching)
    expect(m.drawdown.drawdown).toBe(2000);
    expect(m.drawdown.type).toBe("trailing");
    expect(m.drawdown.state).toBe("approaching");
  });

  it("static drawdown measures from the starting balance", () => {
    const now = new Date("2026-02-20T20:00:00Z");
    const m = propMonitor(
      { ...RULES, drawdownType: "static" },
      [t("2026-02-13T15:00:00Z", 4000), t("2026-02-14T15:00:00Z", -5000)],
      NY,
      now,);
    // 49000 vs 50000 start → 1000 below start, NOT below the 54000 peak
    expect(m.drawdown.drawdown).toBe(1000);
    expect(m.drawdown.type).toBe("static");
    expect(m.drawdown.state).toBe("ok");
  });

  it("trailing drawdown breaches when peak-to-now exceeds the limit", () => {
    const now = new Date("2026-02-20T20:00:00Z");
    const m = propMonitor(
      RULES,
      [t("2026-02-13T15:00:00Z", 1000), t("2026-02-14T15:00:00Z", -3600)],
      NY,
      now,);
    // peak 51000, now 47400 → 3600 trailing ≥ 2500
    expect(m.drawdown.state).toBe("breached");
  });

  it("counts trading days vs the minimum", () => {
    const now = new Date("2026-02-20T20:00:00Z");
    const m = propMonitor(
      RULES,
      [
        t("2026-02-13T15:00:00Z", 100),
        t("2026-02-13T16:00:00Z", 100), // same local day — one day
        t("2026-02-14T15:00:00Z", 100),
        t("2026-02-17T15:00:00Z", 100),
        t("2026-02-18T15:00:00Z", 100),
      ],
      NY,
      now,);
    expect(m.tradingDays.count).toBe(4);
    expect(m.tradingDays.minimum).toBe(5);
  });

  it("no trades: everything zero/ok, days 0 — facts, never dramatized", () => {
    const now = new Date("2026-02-20T20:00:00Z");
    const m = propMonitor(RULES, [], NY, now);
    expect(m.dailyLoss.lossUsed).toBe(0);
    expect(m.drawdown.drawdown).toBe(0);
    expect(m.tradingDays.count).toBe(0);
    expect(m.netPnl).toBe(0);
  });

  it("profit-target progress is a fact, not a verdict", () => {
    const now = new Date("2026-02-20T20:00:00Z");
    const m = propMonitor(RULES, [t("2026-02-13T15:00:00Z", 1200)], NY, now);
    expect(m.netPnl).toBe(1200);
    expect(m.profitTarget).toBe(3000);
  });
});
