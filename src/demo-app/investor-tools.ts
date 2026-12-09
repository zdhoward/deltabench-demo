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
        ? "No-sell discount mode: routes 100% of new cash into your most discounted sleeves so winners keep compounding with zero realized losses."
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
    if (i >= period - 1) out[i] = r2(sum / period);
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
