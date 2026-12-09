import { describe, expect, it } from "vitest";
import {
  acbLedger,
  allocationDrift,
  applyAcbEvent,
  confirmSuperficialLosses,
  projectPortfolio,
  type AcbEvent,
} from "./core.js";

const d = (iso: string) => new Date(iso);

describe("ACB ledger", () => {
  it("buys accumulate ACB including commission", () => {
    const s = acbLedger([
      { ts: d("2025-01-06"), type: "buy", qty: 100, amount: 50, commission: 5 },
      { ts: d("2025-02-02"), type: "buy", qty: 100, amount: 55, commission: 5 },
    ]);
    expect(s.qty).toBe(200);
    expect(s.totalAcb).toBe(100 * 50 + 5 + 100 * 55 + 5);
    expect(s.lots.length).toBe(2);
  });

  it("DRIP adds shares and raises ACB", () => {
    const s = acbLedger([
      { ts: d("2025-01-06"), type: "buy", qty: 100, amount: 50 },
      { ts: d("2025-03-15"), type: "drip", qty: 2.5, amount: 52 },
    ]);
    expect(s.qty).toBe(102.5);
    expect(s.totalAcb).toBe(100 * 50 + 2.5 * 52);
  });

  it("sell realizes P&L against average ACB and reduces FIFO lots", () => {
    const s = acbLedger([
      { ts: d("2025-01-06"), type: "buy", qty: 100, amount: 50 },
      { ts: d("2025-04-01"), type: "buy", qty: 100, amount: 60 },
      { ts: d("2025-06-01"), type: "sell", qty: 120, amount: 55 },
    ]);
    // avg ACB = 55; sold 120 @ 55 → proceeds 6600, cost 6600 → pnl 0
    expect(s.realizedPnl).toBe(0);
    expect(s.qty).toBe(80);
    // FIFO: lot1 (100) consumed, lot2 reduced to 80
    expect(s.lots.length).toBe(1);
    expect(s.lots[0]!.qty).toBe(80);
  });

  it("loss sale is flagged for the 30-day scanner", () => {
    const s = acbLedger([
      { ts: d("2025-01-06"), type: "buy", qty: 100, amount: 50 },
      { ts: d("2025-06-01"), type: "sell", qty: 100, amount: 45 },
    ]);
    expect(s.realizedPnl).toBe(-500);
    expect(s.superficialLossFlags.length).toBe(1);
    expect(s.superficialLossFlags[0]!.lossAmount).toBe(-500);
  });

  it("return of capital reduces ACB, floored at zero", () => {
    const s = acbLedger([
      { ts: d("2025-01-06"), type: "buy", qty: 100, amount: 50 },
      { ts: d("2025-12-31"), type: "roc", qty: 0, amount: 200 },
    ]);
    expect(s.totalAcb).toBe(4800);
    const floored = applyAcbEvent(s, { ts: d("2026-12-31"), type: "roc", qty: 0, amount: 99_999 });
    expect(floored.totalAcb).toBe(0);
  });

  it("cash dividends tracked separately, no ACB effect", () => {
    const s = acbLedger([
      { ts: d("2025-01-06"), type: "buy", qty: 100, amount: 50 },
      { ts: d("2025-03-30"), type: "dividend_cash", qty: 0, amount: 75 },
    ]);
    expect(s.dividendsReceived).toBe(75);
    expect(s.totalAcb).toBe(5000);
  });

  it("oversell is a defensive no-op", () => {
    const s0 = acbLedger([{ ts: d("2025-01-06"), type: "buy", qty: 10, amount: 50 }]);
    const s1 = applyAcbEvent(s0, { ts: d("2025-02-01"), type: "sell", qty: 20, amount: 55 });
    expect(s1).toEqual(s0);
  });
});

describe("confirmSuperficialLosses (informational)", () => {
  it("flags a loss with repurchase within 30 days", () => {
    const events: AcbEvent[] = [
      { ts: d("2025-01-06"), type: "buy", qty: 100, amount: 50 },
      { ts: d("2025-03-01"), type: "sell", qty: 100, amount: 45 }, // −500 loss
      { ts: d("2025-03-20"), type: "buy", qty: 100, amount: 46 }, // 19 days later
    ];
    const flags = confirmSuperficialLosses(events);
    expect(flags.length).toBe(1);
    expect(flags[0]!.reason).toContain("repurchased");
  });

  it("flags a loss when still holding at day 30 (partial sale)", () => {
    const events: AcbEvent[] = [
      { ts: d("2025-01-06"), type: "buy", qty: 100, amount: 50 },
      { ts: d("2025-03-01"), type: "sell", qty: 50, amount: 45 }, // −250 loss
      // no repurchase, but 50 shares still held past day 30
    ];
    const flags = confirmSuperficialLosses(events);
    expect(flags.length).toBe(1);
    expect(flags[0]!.reason).toContain("still holding");
  });

  it("does NOT flag a loss when fully exited and not repurchased within 30 days", () => {
    const events: AcbEvent[] = [
      { ts: d("2025-01-06"), type: "buy", qty: 100, amount: 50 },
      { ts: d("2025-03-01"), type: "sell", qty: 100, amount: 45 },
      { ts: d("2025-04-15"), type: "buy", qty: 100, amount: 46 }, // 45 days later
    ];
    const flags = confirmSuperficialLosses(events);
    expect(flags.length).toBe(0);
  });

  it("does not flag gains", () => {
    const events: AcbEvent[] = [
      { ts: d("2025-01-06"), type: "buy", qty: 100, amount: 50 },
      { ts: d("2025-03-01"), type: "sell", qty: 100, amount: 60 },
      { ts: d("2025-03-10"), type: "buy", qty: 100, amount: 61 },
    ];
    expect(confirmSuperficialLosses(events).length).toBe(0);
  });
});

describe("allocationDrift (Portfolio Planner)", () => {
  const target = { targets: { "us-equity": 0.5, "intl-equity": 0.3, bonds: 0.2 } };

  it("on-target portfolio has zero drift", () => {
    const r = allocationDrift(target, { current: { "us-equity": 50_000, "intl-equity": 30_000, bonds: 20_000 } });
    expect(r.maxDriftPp).toBeLessThan(0.001);
    expect(r.rebalancePrompt).toBe(false);
  });

  it("computes drift and rebalance deltas, sorted by worst", () => {
    const r = allocationDrift(target, { current: { "us-equity": 70_000, "intl-equity": 20_000, bonds: 10_000 } });
    expect(r.maxDriftPp).toBeCloseTo(20); // us 70% vs 50%
    expect(r.rebalancePrompt).toBe(true);
    const us = r.buckets.find((b) => b.key === "us-equity")!;
    expect(us.rebalanceDelta).toBeCloseTo(-20_000); // sell $20k to rebalance
    const bonds = r.buckets.find((b) => b.key === "bonds")!;
    expect(bonds.rebalanceDelta).toBeCloseTo(10_000); // buy $10k
  });

  it("handles a bucket present in actual but not target (cash, new asset)", () => {
    const r = allocationDrift(target, { current: { "us-equity": 50_000, cash: 10_000 } });
    expect(r.buckets.find((b) => b.key === "cash")!.targetPct).toBe(0);
    expect(r.buckets.find((b) => b.key === "cash")!.driftPp).toBeGreaterThan(0);
  });
});

describe("projectPortfolio (calculator, informational)", () => {
  it("flat contributions compound at the net rate", () => {
    const r = projectPortfolio({
      startingValue: 10_000,
      monthlyContribution: 500,
      annualContributionGrowthPct: 0,
      annualReturnPct: 7,
      annualDividendYieldPct: 0,
      annualFeePct: 0,
      years: 1,
    });
    // 12 months of $500 = $6,000 contributed
    expect(r.totalContributions).toBeCloseTo(16_000);
    expect(r.finalValue).toBeGreaterThan(r.totalContributions);
    // ~7% on ~average balance 13k → roughly +900 growth
    expect(r.totalGrowth).toBeGreaterThan(800);
    expect(r.totalGrowth).toBeLessThan(1_100);
  });

  it("fees reduce value; dividends add income", () => {
    const noFee = projectPortfolio({
      startingValue: 10_000, monthlyContribution: 0, annualContributionGrowthPct: 0,
      annualReturnPct: 7, annualDividendYieldPct: 0, annualFeePct: 0, years: 1,
    });
    const withFee = projectPortfolio({
      startingValue: 10_000, monthlyContribution: 0, annualContributionGrowthPct: 0,
      annualReturnPct: 7, annualDividendYieldPct: 0, annualFeePct: 1, years: 1,
    });
    expect(withFee.finalValue).toBeLessThan(noFee.finalValue);

    const withDivs = projectPortfolio({
      startingValue: 10_000, monthlyContribution: 0, annualContributionGrowthPct: 0,
      annualReturnPct: 3, annualDividendYieldPct: 3, annualFeePct: 0, years: 1,
    });
    expect(withDivs.totalDividends).toBeGreaterThan(0);
    // 3% price + 3% dividends ≈ 6% net
    expect(withDivs.finalValue).toBeCloseTo(10_000 * Math.pow(1.06, 1), -1);
  });

  it("contribution growth escalates deposits", () => {
    const r = projectPortfolio({
      startingValue: 0, monthlyContribution: 100, annualContributionGrowthPct: 12,
      annualReturnPct: 0, annualDividendYieldPct: 0, annualFeePct: 0, years: 1,
    });
    // contributions grow ~1% monthly; total > 12×100
    expect(r.totalContributions).toBeGreaterThan(1_200);
    expect(r.totalContributions).toBeLessThan(1_280);
  });
});
