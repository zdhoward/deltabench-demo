import { describe, expect, it } from "vitest";
import type { Holding } from "../metrics/holdings.js";
import type { Instrument } from "../domain/types.js";
import type { CurrencyCashSummary } from "./types.js";
import {
  computeCurrencyXirr,
  computePerCurrencyValuations,
  groupHoldingsByCurrency,
} from "./portfolio-vm.js";

function inst(symbol: string, currency: string): Instrument {
  return {
    symbol,
    name: symbol,
    assetClass: "etf",
    exchange: currency === "CAD" ? "TSX" : "NYSE",
    currency,
    tickSize: 0.01,
    pointValue: 1,
    isStub: false,
  };
}

function holding(
  symbol: string,
  costBasis: number,
  currentValue: number,
): Holding {
  return {
    symbol,
    direction: "long",
    qty: 10,
    avgCost: costBasis / 10,
    lastKnown: currentValue / 10,
    currentValue,
    unrealized: currentValue - costBasis,
    realized: 0,
  };
}

describe("portfolio-vm currency purity & valuation consistency (SC-01 & SC-04)", () => {
  it("never combines CAD 100 and USD 100 into CAD 200 or a shared 50/50 bar (SC-01)", () => {
    const instruments = new Map<string, Instrument>([
      ["XEQT@TSX", inst("XEQT@TSX", "CAD")],
      ["VOO@NYSE", inst("VOO@NYSE", "USD")],
    ]);
    const sleeves = groupHoldingsByCurrency(
      [holding("XEQT@TSX", 100, 100), holding("VOO@NYSE", 100, 100)],
      instruments,
      "CAD",
    );

    expect(sleeves.length).toBe(2);
    expect(sleeves[0]!.currency).toBe("CAD");
    expect(sleeves[0]!.totalMark).toBe(100);
    expect(sleeves[0]!.rows[0]!.weightPct).toBe(100);

    expect(sleeves[1]!.currency).toBe("USD");
    expect(sleeves[1]!.totalMark).toBe(100);
    expect(sleeves[1]!.rows[0]!.weightPct).toBe(100);
  });

  it("includes uninvested cash exactly once and handles cash-only, unchanged, unrealized, and deposit fixtures (SC-04)", () => {
    const instruments = new Map<string, Instrument>([
      ["XEQT@TSX", inst("XEQT@TSX", "CAD")],
    ]);

    // 1. Cash-only account
    const cashOnly = computePerCurrencyValuations({
      accountCurrency: "CAD",
      startingBalance: 50_000,
      trades: [],
      instruments,
      holdingsByCurrency: [],
      cashByCurrency: [],
    });
    expect(cashOnly[0]!.uninvestedCash).toBe(50_000);
    expect(cashOnly[0]!.holdingsMark).toBe(0);
    expect(cashOnly[0]!.totalEquity).toBe(50_000);

    // 2. Deposit without profit -> totalEquity equals deposit, XIRR ~ 0%
    const depositCash: CurrencyCashSummary = {
      currency: "CAD",
      deposits: 15_000,
      withdrawals: 0,
      dividends: 0,
      interestAndFees: 0,
      netCashFlow: 15_000,
      ledger: [],
      items: [
        { id: "d1", ts: "2025-01-01T00:00:00Z", type: "deposit", amount: 10_000, currency: "CAD", note: "init" },
        { id: "d2", ts: "2025-06-01T00:00:00Z", type: "deposit", amount: 5_000, currency: "CAD", note: "dca" },
      ],
    };
    const depVal = computePerCurrencyValuations({
      accountCurrency: "CAD",
      startingBalance: 10_000,
      trades: [],
      instruments,
      holdingsByCurrency: [],
      cashByCurrency: [depositCash],
    });
    expect(depVal[0]!.totalEquity).toBe(15_000);
    const depXirr = computeCurrencyXirr({
      currency: "CAD",
      cashSummary: depositCash,
      valuation: depVal[0],
      terminalTs: new Date("2025-12-31T00:00:00Z"),
    });
    expect(depXirr.rate).not.toBeNull();
    expect(Math.abs(depXirr.rate!)).toBeLessThan(0.0001);

    // 3. Unchanged open holding bought for $10k out of $15k cash -> $5k cash + $10k holding = $15k
    const unchangedSleeves = groupHoldingsByCurrency(
      [holding("XEQT@TSX", 10_000, 10_000)],
      instruments,
      "CAD",
    );
    const unchangedVal = computePerCurrencyValuations({
      accountCurrency: "CAD",
      startingBalance: 10_000,
      trades: [],
      instruments,
      holdingsByCurrency: unchangedSleeves,
      cashByCurrency: [depositCash],
    });
    expect(unchangedVal[0]!.uninvestedCash).toBe(5_000);
    expect(unchangedVal[0]!.holdingsMark).toBe(10_000);
    expect(unchangedVal[0]!.totalEquity).toBe(15_000);

    // 4. Unrealized gain (+$2,000) + dividend (+$500) -> $5,500 cash + $12,000 holding = $17,500
    const gainSleeves = groupHoldingsByCurrency(
      [holding("XEQT@TSX", 10_000, 12_000)],
      instruments,
      "CAD",
    );
    const withDivCash: CurrencyCashSummary = {
      ...depositCash,
      dividends: 500,
      netCashFlow: 15_500,
      items: [
        ...depositCash.items,
        { id: "div1", ts: "2025-09-01T00:00:00Z", type: "dividend", amount: 500, currency: "CAD", note: "div" },
      ],
    };
    const gainVal = computePerCurrencyValuations({
      accountCurrency: "CAD",
      startingBalance: 10_000,
      trades: [],
      instruments,
      holdingsByCurrency: gainSleeves,
      cashByCurrency: [withDivCash],
    });
    expect(gainVal[0]!.uninvestedCash).toBe(5_500);
    expect(gainVal[0]!.holdingsMark).toBe(12_000);
    expect(gainVal[0]!.totalEquity).toBe(17_500);

    const gainXirr = computeCurrencyXirr({
      currency: "CAD",
      cashSummary: withDivCash,
      valuation: gainVal[0],
      terminalTs: new Date("2025-12-31T00:00:00Z"),
    });
    expect(gainXirr.rate).not.toBeNull();
    expect(gainXirr.rate!).toBeGreaterThan(0.15);
  });
});
