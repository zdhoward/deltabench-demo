import { describe, expect, it } from "vitest";
import {
  auditAccountLocations,
  autoSelectHarvestCart,
  buildContributionShoppingList,
  buildCustomWatchlistAsset,
  buildHarvestCandidates,
  buildWatchlistRegimes,
  computeAssetRatioRegime,
  computeEventCalibration,
  computeFlexibleRebalance,
  computeUnifiedNetWorth,
  simulateRiskOfRuinPaths,
  type RebalanceSleeveInput,
  type TaxLotInput,
} from "./investor-tools.js";

const SAMPLE_SLEEVES: RebalanceSleeveInput[] = [
  {
    id: "core",
    label: "Core Equity ETFs",
    kind: "index_etf",
    currentValue: 62000,
    targetPct: 55,
    drawdownPct: -6.5,
  },
  {
    id: "us",
    label: "US Index ETF",
    kind: "index_etf",
    currentValue: 18000,
    targetPct: 25,
    drawdownPct: -9.2,
  },
  {
    id: "single",
    label: "Canadian Bank Equity",
    kind: "single_stock",
    currentValue: 8000,
    targetPct: 10,
    drawdownPct: -4.0,
  },
  {
    id: "gold",
    label: "Gold / Defensive Reserve",
    kind: "precious_metals",
    currentValue: 12000,
    targetPct: 10,
    drawdownPct: 4.5,
    isReserve: true,
  },
];

describe("investor-tools pure engines", () => {
  it("cash_discount rebalance makes zero sells and routes 100% of new cash into discounted sleeves", () => {
    const res = computeFlexibleRebalance({
      style: "cash_discount",
      sleeves: SAMPLE_SLEEVES,
      newCash: 2000,
      driftThresholdPct: 5,
      discountWeighting: "drawdown",
      reserveRotatePct: 25,
      equitiesDiscounted: true,
    });

    expect(res.totalSells).toBe(0);
    expect(res.totalBuys).toBeCloseTo(2000, 1);
    const usRow = res.rows.find((r) => r.id === "us")!;
    const singleRow = res.rows.find((r) => r.id === "single")!;
    expect(usRow.deltaDollars).toBeGreaterThan(singleRow.deltaDollars);
    expect(singleRow.singleStockCaution).toBe(true);
  });

  it("reserve_rotation deploys reserve into discounted equities when equities are down and tops up reserve when markets are strong", () => {
    const dip = computeFlexibleRebalance({
      style: "reserve_rotation",
      sleeves: SAMPLE_SLEEVES,
      newCash: 1000,
      driftThresholdPct: 5,
      discountWeighting: "drawdown",
      reserveRotatePct: 25,
      equitiesDiscounted: true,
    });
    const goldDip = dip.rows.find((r) => r.id === "gold")!;
    expect(goldDip.deltaDollars).toBeCloseTo(-3000, 1);
    expect(dip.totalBuys).toBeCloseTo(4000, 1);

    const boom = computeFlexibleRebalance({
      style: "reserve_rotation",
      sleeves: SAMPLE_SLEEVES,
      newCash: 1000,
      driftThresholdPct: 5,
      discountWeighting: "drift",
      reserveRotatePct: 25,
      equitiesDiscounted: false,
    });
    const goldBoom = boom.rows.find((r) => r.id === "gold")!;
    expect(goldBoom.deltaDollars).toBeGreaterThan(0);
    expect(boom.totalSells).toBe(0);
  });

  it("builds deterministic watchlist regimes with precious metals and broad indices", () => {
    const r1 = buildWatchlistRegimes(20, 50);
    const r2 = buildWatchlistRegimes(20, 50);
    expect(r1).toEqual(r2);
    expect(r1.some((a) => a.group === "metals")).toBe(true);
    expect(r1.some((a) => a.group === "indices")).toBe(true);
    expect(r1.some((a) => a.ruleAlert !== null)).toBe(true);
  });

  it("packs year-end tax-loss harvest cart skipping superficial-loss lots by default", () => {
    const lots: TaxLotInput[] = [
      {
        id: "lot-1",
        symbol: "VFV@TSX",
        name: "S&P 500 CAD ETF",
        currency: "CAD",
        qty: 100,
        avgCost: 140,
        currentPrice: 125,
        pointValue: 1,
        recentBuyWithin30d: true,
        replacementCategory: "US Large-Cap Broad Index",
      },
      {
        id: "lot-2",
        symbol: "XIC@TSX",
        name: "Canada Total Market ETF",
        currency: "CAD",
        qty: 200,
        avgCost: 42,
        currentPrice: 36,
        pointValue: 1,
        recentBuyWithin30d: false,
        replacementCategory: "Canadian Broad Equity",
      },
    ];
    const candidates = buildHarvestCandidates(lots);
    expect(candidates.length).toBe(2);
    const cart = autoSelectHarvestCart(candidates, 600, true);
    expect(cart["lot-1"]).toBeUndefined();
    expect(cart["lot-2"]).toBe(100);
  });

  it("shows much lower tail drawdown at 1% risk than 6% risk in 100-trade sandbox", () => {
    const safe = simulateRiskOfRuinPaths({
      startingEquity: 25000,
      riskPct: 1,
      winRatePct: 50,
      rewardToRisk: 1.5,
      seed: 42,
    });
    const reckless = simulateRiskOfRuinPaths({
      startingEquity: 25000,
      riskPct: 6,
      winRatePct: 50,
      rewardToRisk: 1.5,
      seed: 42,
    });
    expect(safe.maxDdP95Pct).toBeLessThan(reckless.maxDdP95Pct);
    expect(safe.ruinProbPct).toBeLessThanOrEqual(reckless.ruinProbPct);
  });

  it("converts rebalance dollar deltas into exact whole-share broker order tickets with leftover cash", () => {
    const sleevesWithPrices: RebalanceSleeveInput[] = SAMPLE_SLEEVES.map((s) => ({
      ...s,
      ticker: s.id.toUpperCase(),
      unitPrice: s.id === "us" ? 500 : 40,
    }));
    const plan = computeFlexibleRebalance({
      style: "cash_discount",
      sleeves: sleevesWithPrices,
      newCash: 2000,
      driftThresholdPct: 5,
      discountWeighting: "drawdown",
      reserveRotatePct: 25,
      equitiesDiscounted: true,
    });
    const list = buildContributionShoppingList(plan.rows, sleevesWithPrices);
    expect(list.tickets.length).toBeGreaterThan(0);
    expect(list.tickets.every((t) => t.side === "BUY")).toBe(true);
    expect(list.totalBuySpend + list.unallocatedCash).toBeCloseTo(2000, 1);
  });

  it("computes relative-strength GLD/SPY ratio and deterministic custom watchlist tickers", () => {
    const base = buildWatchlistRegimes(20, 50);
    const gld = base.find((a) => a.symbol === "GLD")!;
    const spy = base.find((a) => a.symbol === "SPY")!;
    const ratio = computeAssetRatioRegime(gld, spy, 20, 50);
    expect(ratio.pairLabel).toBe("GLD / SPY");
    expect(ratio.percentile140d).toBeGreaterThanOrEqual(0);
    expect(ratio.percentile140d).toBeLessThanOrEqual(100);

    const custom1 = buildCustomWatchlistAsset("xgd", "Global Gold ETF", "metals", 20, 50);
    const custom2 = buildCustomWatchlistAsset("XGD", "Global Gold ETF", "metals", 20, 50);
    expect(custom1.symbol).toBe("XGD");
    expect(custom1.closes).toEqual(custom2.closes);
  });

  it("flags US-listed ETF in TFSA and bonds in taxable Margin in Canada account-location audit", () => {
    const bad = auditAccountLocations([
      {
        id: "1",
        symbol: "VOO",
        name: "Vanguard S&P 500 (US-listed)",
        value: 20000,
        profile: "us_listed_etf",
        account: "TFSA",
      },
      {
        id: "2",
        symbol: "ZAG",
        name: "BMO Aggregate Bond",
        value: 10000,
        profile: "fixed_income_bond",
        account: "MARGIN",
      },
    ]);
    expect(bad.inefficientCount).toBe(2);
    expect(bad.score).toBe(0);

    const fixed = auditAccountLocations([
      {
        id: "1",
        symbol: "VOO",
        name: "Vanguard S&P 500 (US-listed)",
        value: 20000,
        profile: "us_listed_etf",
        account: "RRSP",
      },
      {
        id: "2",
        symbol: "ZAG",
        name: "BMO Aggregate Bond",
        value: 10000,
        profile: "fixed_income_bond",
        account: "TFSA",
      },
    ]);
    expect(fixed.inefficientCount).toBe(0);
    expect(fixed.score).toBe(100);
  });

  it("computes unified net worth with liquid/illiquid toggle and event-contract probability calibration", () => {
    const items = [
      {
        id: "c1",
        name: "BTC Cold Storage",
        venue: "Ledger",
        category: "crypto" as const,
        costBasis: 6000,
        currentMark: 9500,
        liquid: true,
        lastUpdated: "2026-01-20",
      },
      {
        id: "p1",
        name: "PSA 10 Base Set Collection",
        venue: "Vault",
        category: "collectibles" as const,
        costBasis: 3200,
        currentMark: 4800,
        liquid: false,
        lastUpdated: "2026-01-15",
      },
    ];
    const withAlt = computeUnifiedNetWorth(100000, items, true);
    expect(withAlt.totalNetWorth).toBe(114300);
    expect(withAlt.liquidTotal).toBe(109500);
    expect(withAlt.illiquidTotal).toBe(4800);

    const liquidOnly = computeUnifiedNetWorth(100000, items, false);
    expect(liquidOnly.totalNetWorth).toBe(109500);
    expect(liquidOnly.illiquidPct).toBe(0);

    const bands = computeEventCalibration([
      { id: "e1", market: "Fed Hold", entryProbPct: 85, won: true, stake: 100, netPnl: 17.6 },
      { id: "e2", market: "CPI Beat", entryProbPct: 85, won: false, stake: 100, netPnl: -100 },
    ]);
    const high = bands.find((b) => b.label.includes(">80%"))!;
    expect(high.count).toBe(2);
    expect(high.actualWinPct).toBe(50);
    expect(high.edgePp).toBe(-35);
  });

  it("distinguishes fast-vs-slow SMA spread from current-ratio-vs-slow SMA in ratio summary (SC-08)", () => {
    // 10 sessions: denominator flat at 100; numerator = 100 for 6 bars, 110 for 3 bars, 130 on final bar.
    // Ratios: [1, 1, 1, 1, 1, 1, 1.1, 1.1, 1.1, 1.3]
    // fast=3 SMA = (1.1 + 1.1 + 1.3)/3 = 1.1667; slow=5 SMA = (1 + 1.1 + 1.1 + 1.1 + 1.3)/5 = 1.12
    // spreadPct = (1.1667 - 1.12)/1.12 ≈ +4.17%, while lastRatio (1.30) vs slow (1.12) = +16.07%
    const baseAsset = buildWatchlistRegimes(3, 5)[0]!;
    const num = {
      ...baseAsset,
      symbol: "GLD",
      name: "Gold",
      closes: [100, 100, 100, 100, 100, 100, 110, 110, 110, 130],
    };
    const den = {
      ...baseAsset,
      symbol: "SPY",
      name: "S&P",
      closes: Array.from({ length: 10 }, () => 100),
    };
    const res = computeAssetRatioRegime(num, den, 3, 5);
    expect(res.lastRatio).toBe(1.3);
    expect(res.spreadPct).toBeCloseTo(4.17, 1);
    expect(res.ratioVsSlowSmaPct).toBeCloseTo(16.07, 1);
    expect(res.interpretation).toContain("3d SMA is +4.2% vs its 5d SMA");
    expect(res.interpretation).toContain("current ratio 1.3000 is +16.1% vs 5d SMA");
  });
});
