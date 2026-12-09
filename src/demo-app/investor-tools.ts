/**
 * Pure client-side investor, rebalancing, regime-watchlist, tax-loss harvesting,
 * and risk-of-ruin sandbox engines.
 *
 * All outputs are deterministic, informational analytics only — never buy/sell
 * recommendations or tax advice.
 */

export type RebalanceStyle = "traditional" | "cash_discount" | "reserve_rotation";
export type DiscountWeighting = "drift" | "drawdown";
export type AssetSleeveKind = "index_etf" | "single_stock" | "precious_metals" | "bond_cash";

export interface RebalanceSleeveInput {
  id: string;
  label: string;
  ticker?: string;
  unitPrice?: number;
  kind: AssetSleeveKind;
  currentValue: number;
  targetPct: number; // 0..100 (normalized internally)
  /** Negative means discounted / below recent high or cost basis (e.g. -8.5 = down 8.5%). */
  drawdownPct: number;
  isReserve?: boolean;
}

export interface RebalanceOrderRow {
  id: string;
  label: string;
  kind: AssetSleeveKind;
  currentValue: number;
  currentPct: number;
  targetPct: number;
  driftPct: number;
  drawdownPct: number;
  deltaDollars: number; // >0 = add/buy, <0 = trim/sell, 0 = hold
  projectedValue: number;
  projectedPct: number;
  actionLabel: string;
  singleStockCaution: boolean;
}

export interface RebalanceNotification {
  severity: "info" | "warn";
  message: string;
}

export interface FlexibleRebalanceResult {
  style: RebalanceStyle;
  totalBefore: number;
  totalAfter: number;
  totalBuys: number;
  totalSells: number;
  txCount: number;
  rows: RebalanceOrderRow[];
  notifications: RebalanceNotification[];
  regimeNote: string;
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeFlexibleRebalance(params: {
  style: RebalanceStyle;
  sleeves: RebalanceSleeveInput[];
  newCash: number;
  driftThresholdPct: number;
  discountWeighting: DiscountWeighting;
  reserveRotatePct: number; // max % of reserve sleeve willing to deploy into dips
  equitiesDiscounted: boolean;
}): FlexibleRebalanceResult {
  const {
    style,
    sleeves,
    newCash,
    driftThresholdPct,
    discountWeighting,
    reserveRotatePct,
    equitiesDiscounted,
  } = params;

  const safeCash = Math.max(0, newCash);
  const totalBefore = sleeves.reduce((s, x) => s + Math.max(0, x.currentValue), 0);
  const targetSum =
    sleeves.reduce((s, x) => s + Math.max(0, x.targetPct), 0) || 1;

  const normalized = sleeves.map((s) => ({
    ...s,
    normTargetPct: (Math.max(0, s.targetPct) / targetSum) * 100,
    currentPct: totalBefore > 0 ? (Math.max(0, s.currentValue) / totalBefore) * 100 : 0,
  }));

  const deltas = new Map<string, number>();
  for (const s of normalized) deltas.set(s.id, 0);

  let regimeNote = "";

  if (style === "traditional") {
    const totalAfter = totalBefore + safeCash;
    for (const s of normalized) {
      const drift = s.currentPct - s.normTargetPct;
      if (Math.abs(drift) >= driftThresholdPct || safeCash > 0) {
        const idealVal = (s.normTargetPct / 100) * totalAfter;
        deltas.set(s.id, r2(idealVal - s.currentValue));
      }
    }
    regimeNote =
      "Rigid target mode: trims overweight sleeves and buys underweight sleeves back to exact target weights.";
  } else if (style === "cash_discount") {
    // No sells! Let winners run and route 100% of new cash into discounted / underweight sleeves.
    const eligible = normalized.filter((s) => !s.isReserve);
    const pool = eligible.length > 0 ? eligible : normalized;

    const weights = pool.map((s) => {
      const underweight = Math.max(0, s.normTargetPct - s.currentPct);
      const discountDepth = Math.max(0, -s.drawdownPct);
      if (discountWeighting === "drawdown") {
        // Prioritize deepest discounted index/ETF sleeves, breaking ties with underweight drift
        return discountDepth * 2 + underweight + 0.5;
      }
      // Underweight drift prioritized, boosted modestly by current discount
      return underweight * 2 + discountDepth * 0.5 + 0.5;
    });

    const wSum = weights.reduce((a, b) => a + b, 0) || 1;
    let allocated = 0;
    for (let i = 0; i < pool.length; i++) {
      const s = pool[i]!;
      const share =
        i === pool.length - 1
          ? r2(safeCash - allocated)
          : r2((safeCash * weights[i]!) / wSum);
      allocated = r2(allocated + share);
      deltas.set(s.id, share);
    }
    regimeNote =
      discountWeighting === "drawdown"
        ? "No-sell discount mode: routes 100% of new cash into your most discounted sleeves without selling existing positions (zero realized gains or losses from sells)."
        : "No-sell cash-flow mode: routes 100% of new cash into underweight sleeves without selling existing positions.";
  } else {
    // Reserve-Funded Rotation (e.g., Gold / Defensive Buffer)
    const reserve = normalized.find((s) => s.isReserve);
    const coreSleeves = normalized.filter((s) => !s.isReserve);

    if (reserve && equitiesDiscounted && coreSleeves.length > 0) {
      // Markets discounted -> deploy chosen % of Gold/Reserve + new cash into discounted core sleeves without selling equities
      const deployFromReserve = r2(
        Math.min(reserve.currentValue, (reserve.currentValue * Math.max(0, reserveRotatePct)) / 100),
      );
      const deployPool = r2(deployFromReserve + safeCash);
      deltas.set(reserve.id, -deployFromReserve);

      const weights = coreSleeves.map(
        (s) => Math.max(0, -s.drawdownPct) * 2 + Math.max(0, s.normTargetPct - s.currentPct) + 1,
      );
      const wSum = weights.reduce((a, b) => a + b, 0) || 1;
      let allocated = 0;
      for (let i = 0; i < coreSleeves.length; i++) {
        const s = coreSleeves[i]!;
        const share =
          i === coreSleeves.length - 1
            ? r2(deployPool - allocated)
            : r2((deployPool * weights[i]!) / wSum);
        allocated = r2(allocated + share);
        deltas.set(s.id, share);
      }
      regimeNote =
        `Discount regime active: rotates ${reserveRotatePct}% of ${reserve.label} (${fmtSimple(deployFromReserve)}) plus new cash into discounted core holdings without disturbing winners.`;
    } else if (reserve) {
      // Good times / equities extended -> top up Gold/Reserve buffer first, then route remainder to core
      const totalAfter = totalBefore + safeCash;
      const reserveNeed = Math.max(
        0,
        r2((reserve.normTargetPct / 100) * totalAfter - reserve.currentValue),
      );
      const toReserve = Math.min(safeCash, Math.max(reserveNeed, r2(safeCash * 0.5)));
      const remainder = r2(safeCash - toReserve);
      deltas.set(reserve.id, toReserve);

      if (remainder > 0 && coreSleeves.length > 0) {
        const weights = coreSleeves.map(
          (s) => Math.max(0, s.normTargetPct - s.currentPct) + 1,
        );
        const wSum = weights.reduce((a, b) => a + b, 0) || 1;
        let allocated = 0;
        for (let i = 0; i < coreSleeves.length; i++) {
          const s = coreSleeves[i]!;
          const share =
            i === coreSleeves.length - 1
              ? r2(remainder - allocated)
              : r2((remainder * weights[i]!) / wSum);
          allocated = r2(allocated + share);
          deltas.set(s.id, share);
        }
      }
      regimeNote =
        `Strong-market accumulation: builds your ${reserve.label} buffer while times are good (${fmtSimple(toReserve)} added) so dry powder is ready for the next dip.`;
    }
  }

  const totalAfter = r2(
    normalized.reduce((s, x) => s + Math.max(0, x.currentValue + (deltas.get(x.id) ?? 0)), 0),
  );

  const rows: RebalanceOrderRow[] = normalized.map((s) => {
    const delta = deltas.get(s.id) ?? 0;
    const projectedValue = r2(Math.max(0, s.currentValue + delta));
    const projectedPct = totalAfter > 0 ? (projectedValue / totalAfter) * 100 : 0;
    const singleStockCaution =
      s.kind === "single_stock" &&
      delta > 0 &&
      s.drawdownPct < -2 &&
      style !== "traditional";

    let actionLabel = "Hold";
    if (delta > 1) {
      actionLabel =
        style === "cash_discount" && s.drawdownPct < 0
          ? "Add into discount"
          : "Add cash";
    } else if (delta < -1) {
      actionLabel = s.isReserve ? "Rotate reserve" : "Trim overweight";
    }

    return {
      id: s.id,
      label: s.label,
      kind: s.kind,
      currentValue: r2(s.currentValue),
      currentPct: r2(s.currentPct),
      targetPct: r2(s.normTargetPct),
      driftPct: r2(s.currentPct - s.normTargetPct),
      drawdownPct: r2(s.drawdownPct),
      deltaDollars: r2(delta),
      projectedValue,
      projectedPct: r2(projectedPct),
      actionLabel,
      singleStockCaution,
    };
  });

  const totalBuys = r2(
    rows.filter((r) => r.deltaDollars > 0).reduce((s, r) => s + r.deltaDollars, 0),
  );
  const totalSells = r2(
    rows.filter((r) => r.deltaDollars < 0).reduce((s, r) => s + Math.abs(r.deltaDollars), 0),
  );
  const txCount = rows.filter((r) => Math.abs(r.deltaDollars) >= 1).length;

  const notifications: RebalanceNotification[] = [];
  for (const r of rows) {
    if (Math.abs(r.driftPct) >= driftThresholdPct) {
      notifications.push({
        severity: "warn",
        message: `Your rebalance rule fired: ${r.label} is ${
          r.driftPct > 0 ? "+" : ""
        }${r.driftPct.toFixed(1)}% vs target (threshold ±${driftThresholdPct}%).`,
      });
    }
    if (r.singleStockCaution) {
      notifications.push({
        severity: "info",
        message: `Asset-type note: ${r.label} contains single-company equity (down ${Math.abs(
          r.drawdownPct,
        ).toFixed(1)}%). Buying dips assumes broad-market mean reversion; verify company fundamentals separately.`,
      });
    }
  }
  if (notifications.length === 0) {
    notifications.push({
      severity: "info",
      message: `All sleeves are within your ±${driftThresholdPct}% target band — no forced sells needed.`,
    });
  }

  return {
    style,
    totalBefore: r2(totalBefore),
    totalAfter,
    totalBuys,
    totalSells,
    txCount,
    rows,
    notifications,
    regimeNote,
  };
}

function fmtSimple(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

// ---------------------------------------------------------------------------
// Deterministic Asset & Precious Metals Regime Tracker (Short vs Long SMA)
// ---------------------------------------------------------------------------

export type WatchlistGroup = "metals" | "indices" | "defensive";

export interface WatchlistAssetRegime {
  symbol: string;
  name: string;
  group: WatchlistGroup;
  asOfDate: string;
  closes: number[];
  fastSmaSeries: (number | null)[];
  slowSmaSeries: (number | null)[];
  lastClose: number;
  change30dPct: number;
  fastSma: number;
  slowSma: number;
  spreadPct: number; // (fast - slow) / slow * 100
  distFromSlowPct: number; // (close - slow) / slow * 100
  regime: "above" | "below";
  daysSinceCross: number | null;
  recentCross: "bullish_cross" | "bearish_cross" | null;
  ruleAlert: string | null;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WATCHLIST_SPECS: readonly {
  symbol: string;
  name: string;
  group: WatchlistGroup;
  startPrice: number;
  seed: number;
  /** Piecewise daily drift segments across 140 synthetic sessions so crossovers are realistic. */
  segments: readonly [number, number][]; // [endDayExclusive, dailyDriftPct]
  volPct: number;
}[] = [
  {
    symbol: "GLD",
    name: "Gold Trust ETF",
    group: "metals",
    startPrice: 238,
    seed: 1011,
    segments: [
      [55, 0.09],
      [105, -0.11],
      [140, 0.24],
    ],
    volPct: 0.45,
  },
  {
    symbol: "SLV",
    name: "Silver Trust ETF",
    group: "metals",
    startPrice: 28.4,
    seed: 2027,
    segments: [
      [50, 0.14],
      [102, -0.18],
      [140, 0.32],
    ],
    volPct: 0.85,
  },
  {
    symbol: "SPY",
    name: "S&P 500 Index ETF",
    group: "indices",
    startPrice: 552,
    seed: 3039,
    segments: [
      [95, 0.11],
      [125, -0.16],
      [140, -0.05],
    ],
    volPct: 0.55,
  },
  {
    symbol: "QQQ",
    name: "Nasdaq-100 Index ETF",
    group: "indices",
    startPrice: 486,
    seed: 4049,
    segments: [
      [88, 0.15],
      [140, -0.19],
    ],
    volPct: 0.72,
  },
  {
    symbol: "XEQT",
    name: "All-Equity Global ETF",
    group: "indices",
    startPrice: 32.8,
    seed: 5051,
    segments: [
      [92, 0.09],
      [140, -0.14],
    ],
    volPct: 0.48,
  },
  {
    symbol: "ZAG",
    name: "Aggregate Bond ETF",
    group: "defensive",
    startPrice: 13.7,
    seed: 6067,
    segments: [
      [70, -0.03],
      [140, 0.06],
    ],
    volPct: 0.2,
  },
];

function rollingSma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period < 1) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = Math.round((sum / period) * 10000) / 10000;
  }
  return out;
}

export function buildWatchlistRegimes(
  shortPeriod = 20,
  longPeriod = 50,
): WatchlistAssetRegime[] {
  const fast = Math.max(3, Math.min(shortPeriod, longPeriod - 1));
  const slow = Math.max(fast + 2, Math.min(longPeriod, 120));
  const asOfDate = "2026-01-20";

  return WATCHLIST_SPECS.map((spec) => {
    const rng = mulberry32(spec.seed);
    const closes: number[] = [];
    let px = spec.startPrice;
    for (let day = 0; day < 140; day++) {
      let drift = 0;
      for (const [endDay, d] of spec.segments) {
        if (day < endDay) {
          drift = d;
          break;
        }
      }
      const noise = (rng() - 0.5) * 2 * spec.volPct;
      px = Math.max(1, px * (1 + (drift + noise) / 100));
      closes.push(r2(px));
    }

    const fastSmaSeries = rollingSma(closes, fast);
    const slowSmaSeries = rollingSma(closes, slow);

    const lastIdx = closes.length - 1;
    const lastClose = closes[lastIdx]!;
    const prev30 = closes[Math.max(0, lastIdx - 30)]!;
    const change30dPct = r2(((lastClose - prev30) / prev30) * 100);
    const fastVal = fastSmaSeries[lastIdx] ?? lastClose;
    const slowVal = slowSmaSeries[lastIdx] ?? lastClose;
    const spreadPct = slowVal > 0 ? r2(((fastVal - slowVal) / slowVal) * 100) : 0;
    const distFromSlowPct =
      slowVal > 0 ? r2(((lastClose - slowVal) / slowVal) * 100) : 0;
    const regime: "above" | "below" = fastVal >= slowVal ? "above" : "below";

    // Detect most recent crossover between fast SMA and slow SMA
    let daysSinceCross: number | null = null;
    let lastCrossType: "bullish_cross" | "bearish_cross" | null = null;
    for (let i = lastIdx; i >= slow; i--) {
      const fNow = fastSmaSeries[i];
      const sNow = slowSmaSeries[i];
      const fPrev = fastSmaSeries[i - 1];
      const sPrev = slowSmaSeries[i - 1];
      if (fNow == null || sNow == null || fPrev == null || sPrev == null) continue;
      if (fPrev <= sPrev && fNow > sNow) {
        daysSinceCross = lastIdx - i;
        lastCrossType = "bullish_cross";
        break;
      }
      if (fPrev >= sPrev && fNow < sNow) {
        daysSinceCross = lastIdx - i;
        lastCrossType = "bearish_cross";
        break;
      }
    }

    const recentCross =
      daysSinceCross !== null && daysSinceCross <= 15 ? lastCrossType : null;

    let ruleAlert: string | null = null;
    if (recentCross === "bullish_cross") {
      ruleAlert = `Your rule fired: ${spec.symbol} ${fast}d SMA crossed above ${slow}d SMA (${daysSinceCross}d ago, spread ${spreadPct >= 0 ? "+" : ""}${spreadPct}%) as of ${asOfDate} EOD.`;
    } else if (recentCross === "bearish_cross") {
      ruleAlert = `Your rule fired: ${spec.symbol} ${fast}d SMA crossed below ${slow}d SMA (${daysSinceCross}d ago, spread ${spreadPct}%) as of ${asOfDate} EOD.`;
    } else if (distFromSlowPct <= -3.5) {
      ruleAlert = `Your rule fired: ${spec.symbol} closed ${Math.abs(distFromSlowPct).toFixed(1)}% below its ${slow}d SMA as of ${asOfDate} EOD.`;
    }

    return {
      symbol: spec.symbol,
      name: spec.name,
      group: spec.group,
      asOfDate,
      closes,
      fastSmaSeries,
      slowSmaSeries,
      lastClose,
      change30dPct,
      fastSma: fastVal,
      slowSma: slowVal,
      spreadPct,
      distFromSlowPct,
      regime,
      daysSinceCross,
      recentCross,
      ruleAlert,
    };
  });
}

// ---------------------------------------------------------------------------
// Year-End Tax-Loss Harvest "Shopping Cart"
// ---------------------------------------------------------------------------

export interface TaxLotInput {
  id: string;
  symbol: string;
  name: string;
  currency: string;
  qty: number;
  avgCost: number;
  currentPrice: number;
  pointValue: number;
  recentBuyWithin30d: boolean;
  replacementCategory: string;
}

export interface HarvestCandidateRow extends TaxLotInput {
  unrealizedPnl: number; // negative for losers
  lossPerUnit: number; // positive dollar loss per unit sold
  maxHarvestableLoss: number; // positive dollar loss if selling full qty
  drawdownPct: number;
}

export function buildHarvestCandidates(lots: TaxLotInput[]): HarvestCandidateRow[] {
  return lots
    .map((lot) => {
      const pnl = r2((lot.currentPrice - lot.avgCost) * lot.qty * lot.pointValue);
      const lossPerUnit =
        lot.currentPrice < lot.avgCost
          ? r2((lot.avgCost - lot.currentPrice) * lot.pointValue)
          : 0;
      const maxHarvestableLoss = pnl < 0 ? r2(Math.abs(pnl)) : 0;
      const drawdownPct =
        lot.avgCost > 0
          ? r2(((lot.currentPrice - lot.avgCost) / lot.avgCost) * 100)
          : 0;
      return {
        ...lot,
        unrealizedPnl: pnl,
        lossPerUnit,
        maxHarvestableLoss,
        drawdownPct,
      };
    })
    .filter((row) => row.maxHarvestableLoss > 0)
    .sort((a, b) => b.maxHarvestableLoss - a.maxHarvestableLoss);
}

/**
 * Greedy whole-unit cart packer: picks shares from biggest unrealized losers
 * to cover `targetWriteOff` without exceeding it unnecessarily.
 */
export function autoSelectHarvestCart(
  candidates: HarvestCandidateRow[],
  targetWriteOff: number,
  skipSuperficialRisk = true,
): Record<string, number> {
  const result: Record<string, number> = {};
  let remaining = Math.max(0, targetWriteOff);

  const eligible = candidates.filter(
    (c) => !skipSuperficialRisk || !c.recentBuyWithin30d,
  );

  for (const lot of eligible) {
    if (remaining <= 0.5 || lot.lossPerUnit <= 0) break;
    const neededUnits = Math.min(lot.qty, Math.ceil(remaining / lot.lossPerUnit));
    const units = Math.max(0, neededUnits);
    if (units > 0) {
      result[lot.id] = units;
      remaining = Math.max(0, r2(remaining - units * lot.lossPerUnit));
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Risk-of-Ruin & Compounding 100-Trade Sandbox (for Position Sizer)
// ---------------------------------------------------------------------------

export interface RiskSandboxResult {
  riskPct: number;
  medianFinal: number;
  p10Final: number;
  p90Final: number;
  maxDdP95Pct: number;
  ruinProbPct: number; // % of paths experiencing >= 50% drawdown
  samplePaths: number[][]; // 12 deterministic paths of length trades+1
}

export function simulateRiskOfRuinPaths(params: {
  startingEquity: number;
  riskPct: number;
  winRatePct: number;
  rewardToRisk: number;
  trades?: number;
  paths?: number;
  seed?: number;
}): RiskSandboxResult {
  const startingEquity = Math.max(100, params.startingEquity);
  const riskFrac = Math.max(0.001, Math.min(0.25, params.riskPct / 100));
  const winProb = Math.max(0.05, Math.min(0.95, params.winRatePct / 100));
  const rr = Math.max(0.2, Math.min(10, params.rewardToRisk));
  const trades = params.trades ?? 100;
  const paths = params.paths ?? 200;
  const rng = mulberry32(params.seed ?? 90210);

  const finals: number[] = [];
  const maxDds: number[] = [];
  let ruined = 0;
  const samplePaths: number[][] = [];

  for (let p = 0; p < paths; p++) {
    let eq = startingEquity;
    let peak = eq;
    let maxDd = 0;
    const curve: number[] | null = p < 12 ? [eq] : null;

    for (let t = 0; t < trades; t++) {
      const win = rng() < winProb;
      const riskDollars = eq * riskFrac;
      eq = Math.max(0, eq + (win ? riskDollars * rr : -riskDollars));
      if (eq > peak) peak = eq;
      const dd = peak > 0 ? (peak - eq) / peak : 1;
      if (dd > maxDd) maxDd = dd;
      if (curve) curve.push(r2(eq));
    }

    finals.push(r2(eq));
    maxDds.push(maxDd * 100);
    if (maxDd >= 0.5) ruined++;
    if (curve) samplePaths.push(curve);
  }

  finals.sort((a, b) => a - b);
  maxDds.sort((a, b) => a - b);
  const q = (arr: number[], pct: number) =>
    arr[Math.min(arr.length - 1, Math.floor(arr.length * pct))] ?? 0;

  return {
    riskPct: params.riskPct,
    medianFinal: r2(q(finals, 0.5)),
    p10Final: r2(q(finals, 0.1)),
    p90Final: r2(q(finals, 0.9)),
    maxDdP95Pct: r2(q(maxDds, 0.95)),
    ruinProbPct: r2((ruined / paths) * 100),
    samplePaths,
  };
}

// ---------------------------------------------------------------------------
// Payday / Contribution Auto-Router (Exact Whole-Share Shopping List)
// ---------------------------------------------------------------------------

export interface ShareOrderTicket {
  sleeveId: string;
  label: string;
  ticker: string;
  side: "BUY" | "SELL";
  unitPrice: number;
  targetDollars: number;
  wholeShares: number;
  estimatedTotal: number;
  leftoverDollars: number;
}

export interface ContributionShoppingList {
  tickets: ShareOrderTicket[];
  totalBuySpend: number;
  totalSellProceeds: number;
  unallocatedCash: number;
}

export function buildContributionShoppingList(
  rows: RebalanceOrderRow[],
  sleeves: RebalanceSleeveInput[],
): ContributionShoppingList {
  const sleeveMap = new Map(sleeves.map((s) => [s.id, s]));
  const tickets: ShareOrderTicket[] = [];
  let totalBuySpend = 0;
  let totalSellProceeds = 0;
  let unallocatedCash = 0;

  for (const row of rows) {
    if (Math.abs(row.deltaDollars) < 1) continue;
    const meta = sleeveMap.get(row.id);
    const ticker = meta?.ticker ?? row.id.toUpperCase();
    const unitPrice = Math.max(0.5, meta?.unitPrice ?? 50);
    const side: "BUY" | "SELL" = row.deltaDollars > 0 ? "BUY" : "SELL";
    const absTarget = Math.abs(row.deltaDollars);
    const wholeShares = Math.floor(absTarget / unitPrice);
    const estimatedTotal = r2(wholeShares * unitPrice);
    const leftoverDollars = r2(absTarget - estimatedTotal);

    if (side === "BUY") {
      totalBuySpend = r2(totalBuySpend + estimatedTotal);
      unallocatedCash = r2(unallocatedCash + leftoverDollars);
    } else {
      totalSellProceeds = r2(totalSellProceeds + estimatedTotal);
    }

    tickets.push({
      sleeveId: row.id,
      label: row.label,
      ticker,
      side,
      unitPrice: r2(unitPrice),
      targetDollars: r2(absTarget),
      wholeShares,
      estimatedTotal,
      leftoverDollars,
    });
  }

  return {
    tickets,
    totalBuySpend,
    totalSellProceeds,
    unallocatedCash,
  };
}

// ---------------------------------------------------------------------------
// Custom Watchlist Symbol & Relative-Strength Ratio Engine (e.g., GLD / SPY)
// ---------------------------------------------------------------------------

function hashStringSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildCustomWatchlistAsset(
  rawSymbol: string,
  name: string,
  group: WatchlistGroup,
  shortPeriod = 20,
  longPeriod = 50,
): WatchlistAssetRegime {
  const symbol = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9.-]/g, "") || "CUSTOM";
  const fast = Math.max(3, Math.min(shortPeriod, longPeriod - 1));
  const slow = Math.max(fast + 2, Math.min(longPeriod, 120));
  const seed = hashStringSeed(`${symbol}::${group}`);
  const rng = mulberry32(seed);
  const startPrice = 25 + (seed % 260);
  const driftA = ((seed % 19) - 8) * 0.025;
  const driftB = (((seed >> 4) % 19) - 8) * 0.03;

  const closes: number[] = [];
  let px = startPrice;
  for (let day = 0; day < 140; day++) {
    const drift = day < 80 ? driftA : driftB;
    const noise = (rng() - 0.5) * 1.4;
    px = Math.max(1, px * (1 + (drift + noise) / 100));
    closes.push(r2(px));
  }

  const fastSmaSeries = rollingSma(closes, fast);
  const slowSmaSeries = rollingSma(closes, slow);
  const lastIdx = closes.length - 1;
  const lastClose = closes[lastIdx]!;
  const prev30 = closes[Math.max(0, lastIdx - 30)]!;
  const change30dPct = r2(((lastClose - prev30) / prev30) * 100);
  const fastVal = fastSmaSeries[lastIdx] ?? lastClose;
  const slowVal = slowSmaSeries[lastIdx] ?? lastClose;
  const spreadPct = slowVal > 0 ? r2(((fastVal - slowVal) / slowVal) * 100) : 0;
  const distFromSlowPct = slowVal > 0 ? r2(((lastClose - slowVal) / slowVal) * 100) : 0;
  const regime: "above" | "below" = fastVal >= slowVal ? "above" : "below";

  let daysSinceCross: number | null = null;
  let lastCrossType: "bullish_cross" | "bearish_cross" | null = null;
  for (let i = lastIdx; i >= slow; i--) {
    const fNow = fastSmaSeries[i];
    const sNow = slowSmaSeries[i];
    const fPrev = fastSmaSeries[i - 1];
    const sPrev = slowSmaSeries[i - 1];
    if (fNow == null || sNow == null || fPrev == null || sPrev == null) continue;
    if (fPrev <= sPrev && fNow > sNow) {
      daysSinceCross = lastIdx - i;
      lastCrossType = "bullish_cross";
      break;
    }
    if (fPrev >= sPrev && fNow < sNow) {
      daysSinceCross = lastIdx - i;
      lastCrossType = "bearish_cross";
      break;
    }
  }

  const recentCross =
    daysSinceCross !== null && daysSinceCross <= 15 ? lastCrossType : null;
  const asOfDate = "2026-01-20";

  let ruleAlert: string | null = null;
  if (recentCross === "bullish_cross") {
    ruleAlert = `Your rule fired: ${symbol} ${fast}d SMA crossed above ${slow}d SMA (${daysSinceCross}d ago) as of ${asOfDate} EOD.`;
  } else if (recentCross === "bearish_cross") {
    ruleAlert = `Your rule fired: ${symbol} ${fast}d SMA crossed below ${slow}d SMA (${daysSinceCross}d ago) as of ${asOfDate} EOD.`;
  }

  return {
    symbol,
    name: name.trim() || `${symbol} Custom Tracker`,
    group,
    asOfDate,
    closes,
    fastSmaSeries,
    slowSmaSeries,
    lastClose,
    change30dPct,
    fastSma: fastVal,
    slowSma: slowVal,
    spreadPct,
    distFromSlowPct,
    regime,
    daysSinceCross,
    recentCross,
    ruleAlert,
  };
}

export interface AssetRatioRegime {
  pairLabel: string;
  numeratorSymbol: string;
  denominatorSymbol: string;
  ratios: number[];
  fastSmaSeries: (number | null)[];
  slowSmaSeries: (number | null)[];
  lastRatio: number;
  spreadPct: number;
  ratioVsSlowSmaPct: number;
  percentile140d: number; // 0..100
  regime: "above" | "below";
  interpretation: string;
}

export function computeAssetRatioRegime(
  num: WatchlistAssetRegime,
  den: WatchlistAssetRegime,
  shortPeriod = 20,
  longPeriod = 50,
): AssetRatioRegime {
  const len = Math.min(num.closes.length, den.closes.length);
  const ratios: number[] = [];
  for (let i = 0; i < len; i++) {
    const d = den.closes[i]!;
    ratios.push(d > 0 ? Math.round((num.closes[i]! / d) * 10000) / 10000 : 0);
  }
  const fast = Math.max(3, Math.min(shortPeriod, longPeriod - 1));
  const slow = Math.max(fast + 2, Math.min(longPeriod, 120));
  const fastSmaSeries = rollingSma(ratios, fast);
  const slowSmaSeries = rollingSma(ratios, slow);
  const lastIdx = Math.max(0, ratios.length - 1);
  const lastRatio = ratios[lastIdx] ?? 0;
  const fastVal = fastSmaSeries[lastIdx] ?? lastRatio;
  const slowVal = slowSmaSeries[lastIdx] ?? lastRatio;
  const spreadPct = slowVal > 0 ? r2(((fastVal - slowVal) / slowVal) * 100) : 0;
  const ratioVsSlowSmaPct =
    slowVal > 0 ? r2(((lastRatio - slowVal) / slowVal) * 100) : 0;
  const sorted = [...ratios].sort((a, b) => a - b);
  const rankIdx = sorted.findIndex((v) => v >= lastRatio);
  const percentile140d =
    ratios.length > 0
      ? Math.round(((rankIdx < 0 ? ratios.length : rankIdx + 1) / ratios.length) * 100)
      : 50;
  const regime: "above" | "below" = fastVal >= slowVal ? "above" : "below";

  const signedSpread = `${spreadPct >= 0 ? "+" : ""}${spreadPct.toFixed(1)}%`;
  const signedRatioVsSlow = `${ratioVsSlowSmaPct >= 0 ? "+" : ""}${ratioVsSlowSmaPct.toFixed(1)}%`;
  const interpretation =
    regime === "above"
      ? `${num.symbol}/${den.symbol} ${fast}d SMA is ${signedSpread} vs its ${slow}d SMA (current ratio ${lastRatio.toFixed(4)} is ${signedRatioVsSlow} vs ${slow}d SMA; ${percentile140d}th pct of ${ratios.length}d range).`
      : `${num.symbol}/${den.symbol} ${fast}d SMA is ${signedSpread} vs its ${slow}d SMA (current ratio ${lastRatio.toFixed(4)} is ${signedRatioVsSlow} vs ${slow}d SMA; ${percentile140d}th pct of ${ratios.length}d range).`;

  return {
    pairLabel: `${num.symbol} / ${den.symbol}`,
    numeratorSymbol: num.symbol,
    denominatorSymbol: den.symbol,
    ratios,
    fastSmaSeries,
    slowSmaSeries,
    lastRatio,
    spreadPct,
    ratioVsSlowSmaPct,
    percentile140d,
    regime,
    interpretation,
  };
}

// ---------------------------------------------------------------------------
// Canada-Aware Account-Location Optimizer (TFSA / RRSP / Margin)
// ---------------------------------------------------------------------------

export type AccountBucket = "TFSA" | "RRSP" | "MARGIN";
export type HoldingTaxProfile =
  | "us_listed_etf"
  | "canadian_equity_etf"
  | "fixed_income_bond"
  | "canadian_dividend_stock"
  | "precious_metals_etf";

export interface AccountLocationHolding {
  id: string;
  symbol: string;
  name: string;
  value: number;
  profile: HoldingTaxProfile;
  account: AccountBucket;
}

export interface LocationFinding {
  holdingId: string;
  symbol: string;
  account: AccountBucket;
  status: "optimal" | "caution" | "inefficient";
  headline: string;
  detail: string;
  suggestedBucket: AccountBucket;
  harvestEligible: boolean;
}

export interface AccountLocationAudit {
  score: number; // 0..100
  findings: LocationFinding[];
  marginTaxableCount: number;
  inefficientCount: number;
}

export function auditAccountLocations(
  holdings: AccountLocationHolding[],
): AccountLocationAudit {
  const findings: LocationFinding[] = holdings.map((h) => {
    const harvestEligible = h.account === "MARGIN";

    if (h.profile === "us_listed_etf") {
      if (h.account === "TFSA") {
        return {
          holdingId: h.id,
          symbol: h.symbol,
          account: h.account,
          status: "inefficient",
          headline: "15% US dividend withholding tax applies in TFSA",
          detail:
            "US-listed ETFs held inside a TFSA generally incur an unrecoverable 15% IRS withholding tax on US dividends. Holding US-listed ETFs in an RRSP is typically treaty-exempt.",
          suggestedBucket: "RRSP",
          harvestEligible,
        };
      }
      if (h.account === "RRSP") {
        return {
          holdingId: h.id,
          symbol: h.symbol,
          account: h.account,
          status: "optimal",
          headline: "Treaty-exempt US dividend location (RRSP)",
          detail:
            "US-listed ETFs held directly in an RRSP are generally exempt from the 15% IRS dividend withholding tax under the Canada–US Tax Treaty.",
          suggestedBucket: "RRSP",
          harvestEligible,
        };
      }
      return {
        holdingId: h.id,
        symbol: h.symbol,
        account: h.account,
        status: "caution",
        headline: "Foreign tax credit claimable · Tax-loss harvest eligible",
        detail:
          "15% US withholding may be recoverable via Foreign Tax Credit on T5/T3 slips; capital losses in Margin can offset capital gains.",
        suggestedBucket: "RRSP",
        harvestEligible,
      };
    }

    if (h.profile === "fixed_income_bond") {
      if (h.account === "MARGIN") {
        return {
          holdingId: h.id,
          symbol: h.symbol,
          account: h.account,
          status: "inefficient",
          headline: "Interest income taxed at 100% marginal rate in Margin",
          detail:
            "Bond ETF distributions are mostly ordinary interest (taxed at full marginal rate vs. 50% capital-gains inclusion). Sheltering bonds in TFSA or RRSP reduces annual tax drag.",
          suggestedBucket: "TFSA",
          harvestEligible,
        };
      }
      return {
        holdingId: h.id,
        symbol: h.symbol,
        account: h.account,
        status: "optimal",
        headline: "Interest distributions tax-sheltered",
        detail:
          "Bond interest compounds without annual ordinary-income tax drag inside a registered account.",
        suggestedBucket: h.account,
        harvestEligible,
      };
    }

    if (h.profile === "canadian_dividend_stock") {
      if (h.account === "MARGIN") {
        return {
          holdingId: h.id,
          symbol: h.symbol,
          account: h.account,
          status: "optimal",
          headline: "Eligible Canadian Dividend Tax Credit + Harvest Eligible",
          detail:
            "Canadian eligible dividends receive preferential tax treatment in Margin, and any realized losses can offset capital gains.",
          suggestedBucket: "MARGIN",
          harvestEligible,
        };
      }
      return {
        holdingId: h.id,
        symbol: h.symbol,
        account: h.account,
        status: "optimal",
        headline: "Tax-sheltered Canadian dividend compounding",
        detail:
          "Dividends grow tax-free/deferred. Note: losses inside registered accounts cannot be claimed for tax-loss harvesting.",
        suggestedBucket: h.account,
        harvestEligible,
      };
    }

    if (h.profile === "precious_metals_etf") {
      if (h.account === "TFSA") {
        return {
          holdingId: h.id,
          symbol: h.symbol,
          account: h.account,
          status: "optimal",
          headline: "Tax-free reserve rotation inside TFSA",
          detail:
            "Rotating a Gold/Metals buffer inside a TFSA triggers zero capital gains tax on trim/rebalance events.",
          suggestedBucket: "TFSA",
          harvestEligible,
        };
      }
      return {
        holdingId: h.id,
        symbol: h.symbol,
        account: h.account,
        status: "caution",
        headline:
          h.account === "MARGIN"
            ? "Reserve trims in Margin realize taxable gains/losses"
            : "Tax-deferred reserve buffer (RRSP)",
        detail:
          h.account === "MARGIN"
            ? "Trimming Gold during market dips in Margin can trigger capital gains tax; however, losses are deductible."
            : "Capital gains stay deferred inside RRSP; withdrawals are taxed as income at retirement.",
        suggestedBucket: "TFSA",
        harvestEligible,
      };
    }

    // canadian_equity_etf
    return {
      holdingId: h.id,
      symbol: h.symbol,
      account: h.account,
      status: "optimal",
      headline:
        h.account === "MARGIN"
          ? "Capital-gains efficient + Tax-loss harvest eligible"
          : "Long-term tax-sheltered core growth",
      detail:
        h.account === "MARGIN"
          ? "Broad equity ETFs produce mostly deferred capital gains and remain eligible for year-end tax-loss harvesting (watch 30d superficial-loss across TFSA/RRSP)."
          : "Core equity ETF compounds tax-sheltered. Avoid repurchasing identical ETFs here within 30 days of harvesting a loss in Margin.",
      suggestedBucket: h.account,
      harvestEligible,
    };
  });

  const inefficientCount = findings.filter((f) => f.status === "inefficient").length;
  const cautionCount = findings.filter((f) => f.status === "caution").length;
  const marginTaxableCount = findings.filter((f) => f.harvestEligible).length;
  const rawScore =
    holdings.length === 0
      ? 100
      : Math.round(
          ((holdings.length - inefficientCount * 1 - cautionCount * 0.35) /
            holdings.length) *
            100,
        );

  return {
    score: Math.max(0, Math.min(100, rawScore)),
    findings,
    marginTaxableCount,
    inefficientCount,
  };
}

// ---------------------------------------------------------------------------
// Unified Net Worth & Alternative / Digital Assets + Event Calibration
// ---------------------------------------------------------------------------

export type AlternativeCategory =
  | "crypto"
  | "event_contracts"
  | "physical_metals"
  | "collectibles"
  | "digital_items"
  | "fractional_alt";

export interface AlternativeAssetItem {
  id: string;
  name: string;
  venue: string;
  category: AlternativeCategory;
  costBasis: number;
  currentMark: number;
  liquid: boolean;
  lastUpdated: string;
}

export interface NetWorthCategoryRow {
  key: string;
  label: string;
  value: number;
  pct: number;
  liquid: boolean;
}

export interface UnifiedNetWorthSummary {
  totalNetWorth: number;
  liquidTotal: number;
  illiquidTotal: number;
  illiquidPct: number;
  altUnrealizedPnl: number;
  byCategory: NetWorthCategoryRow[];
}

const ALT_LABELS: Record<AlternativeCategory, string> = {
  crypto: "Crypto (Spot / Cold Storage)",
  event_contracts: "Event Contracts (Polymarket / Kalshi)",
  physical_metals: "Physical Gold & Silver Bullion",
  collectibles: "Collectibles (Graded Cards / Memorabilia)",
  digital_items: "Digital Items (Steam / CS2 / NFTs)",
  fractional_alt: "Fractional Alternatives (Art / Private)",
};

export function computeUnifiedNetWorth(
  coreLiquidEquity: number,
  items: AlternativeAssetItem[],
  includeIlliquid: boolean,
): UnifiedNetWorthSummary {
  const safeCore = Math.max(0, r2(coreLiquidEquity));
  let liquidAlt = 0;
  let illiquidAlt = 0;
  let altUnrealizedPnl = 0;

  const bucketTotals = new Map<string, { label: string; value: number; liquid: boolean }>();
  bucketTotals.set("core", {
    label: "Core Trading & Index Portfolio",
    value: safeCore,
    liquid: true,
  });

  for (const item of items) {
    const val = Math.max(0, item.currentMark);
    if (item.liquid) {
      liquidAlt = r2(liquidAlt + val);
    } else {
      illiquidAlt = r2(illiquidAlt + val);
    }
    if (item.liquid || includeIlliquid) {
      altUnrealizedPnl = r2(altUnrealizedPnl + (val - item.costBasis));
      const existing = bucketTotals.get(item.category);
      if (existing) {
        existing.value = r2(existing.value + val);
      } else {
        bucketTotals.set(item.category, {
          label: ALT_LABELS[item.category],
          value: r2(val),
          liquid: item.liquid,
        });
      }
    }
  }

  const liquidTotal = r2(safeCore + liquidAlt);
  const totalNetWorth = includeIlliquid ? r2(liquidTotal + illiquidAlt) : liquidTotal;
  const illiquidPct =
    totalNetWorth > 0 && includeIlliquid
      ? r2((illiquidAlt / totalNetWorth) * 100)
      : 0;

  const byCategory: NetWorthCategoryRow[] = [...bucketTotals.entries()]
    .map(([key, b]) => ({
      key,
      label: b.label,
      value: b.value,
      pct: totalNetWorth > 0 ? r2((b.value / totalNetWorth) * 100) : 0,
      liquid: b.liquid,
    }))
    .sort((a, b) => b.value - a.value);

  return {
    totalNetWorth,
    liquidTotal,
    illiquidTotal: r2(illiquidAlt),
    illiquidPct,
    altUnrealizedPnl,
    byCategory,
  };
}

export interface EventContractRecord {
  id: string;
  market: string;
  entryProbPct: number; // 1..99
  won: boolean;
  stake: number;
  netPnl: number;
}

export interface EventCalibrationBand {
  label: string;
  count: number;
  avgImpliedPct: number;
  actualWinPct: number;
  edgePp: number; // actual - implied
  netPnl: number;
}

export function computeEventCalibration(
  records: EventContractRecord[],
): EventCalibrationBand[] {
  const bands: { label: string; min: number; max: number }[] = [
    { label: "Longshots (<40%)", min: 0, max: 40 },
    { label: "Coinflip (40–60%)", min: 40, max: 60 },
    { label: "Favorites (60–80%)", min: 60, max: 80 },
    { label: "High Conviction (>80%)", min: 80, max: 101 },
  ];

  return bands.map((b) => {
    const matched = records.filter(
      (r) => r.entryProbPct >= b.min && r.entryProbPct < b.max,
    );
    if (matched.length === 0) {
      return {
        label: b.label,
        count: 0,
        avgImpliedPct: 0,
        actualWinPct: 0,
        edgePp: 0,
        netPnl: 0,
      };
    }
    const avgImplied =
      matched.reduce((s, r) => s + r.entryProbPct, 0) / matched.length;
    const wins = matched.filter((r) => r.won).length;
    const actualWin = (wins / matched.length) * 100;
    const netPnl = matched.reduce((s, r) => s + r.netPnl, 0);
    return {
      label: b.label,
      count: matched.length,
      avgImpliedPct: r2(avgImplied),
      actualWinPct: r2(actualWin),
      edgePp: r2(actualWin - avgImplied),
      netPnl: r2(netPnl),
    };
  });
}
