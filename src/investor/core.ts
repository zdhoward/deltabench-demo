/**
 * Investor mode — pure computation core (PRODUCT_SPEC §3.12).
 *
 * Mechanical parts committed in the spec:
 *  - ACB (adjusted cost base) lot ledger for Canadian registered/standard
 *    accounts: buys, sells, DRIP reinvestments, return-of-capital; ACB never
 *    negative; per-lot tracking for holdings view.
 *  - Superficial-loss flagging (informational only — NOT tax advice):
 *    loss sale + repurchase within 30 calendar days (or holding at day 30).
 *  - Allocation drift for the Portfolio Planner (target vs actual).
 *  - Contribution/DCA and dividend-income projections for the calculator
 *    (informational, never advice).
 *
 * DD8 (investor mode & Canada) remains open for edge cases (transfers
 * in-kind, FX on USD-listed holdings in registered accounts, etc.).
 */

// ---------------------------------------------------------------------------
// ACB ledger
// ---------------------------------------------------------------------------

export type AcbEventType =
  | "buy"
  | "sell"
  | "drip" // dividend reinvestment (adds shares, raises ACB)
  | "roc" // return of capital (reduces ACB, never below zero)
  | "dividend_cash"; // cash dividend (no ACB effect; feeds income views)

export interface AcbEvent {
  ts: Date;
  type: AcbEventType;
  /** Share quantity (positive). */
  qty: number;
  /** Per-share price for buy/sell/drip; total cash amount for roc/dividend_cash. */
  amount: number;
  /** Commission/fees (added to ACB on buys per CRA treatment). */
  commission?: number;
}

export interface AcbLot {
  /** Remaining quantity in this lot. */
  qty: number;
  /** ACB per share for this lot. */
  acbPerShare: number;
  acquiredTs: Date;
}

export interface AcbState {
  /** Total shares held. */
  qty: number;
  /** Total adjusted cost base (dollars). */
  totalAcb: number;
  lots: AcbLot[];
  /** Cumulative cash dividends received. */
  dividendsReceived: number;
  /** Cumulative realized gains/losses (USD/CAD account currency). */
  realizedPnl: number;
  /** Realized losses flagged as potentially superficial (informational). */
  superficialLossFlags: SuperficialLossFlag[];
}

export interface SuperficialLossFlag {
  ts: Date;
  /** Loss amount that may be denied (informational flag, not a determination). */
  lossAmount: number;
  reason: string;
}

const EMPTY_ACB: AcbState = {
  qty: 0,
  totalAcb: 0,
  lots: [],
  dividendsReceived: 0,
  realizedPnl: 0,
  superficialLossFlags: [],
};

/**
 * Apply one event to the ACB ledger. Events must be applied in chronological
 * order. Buy/sell use per-share `amount`; roc/dividend_cash use total `amount`.
 */
export function applyAcbEvent(state: AcbState, e: AcbEvent): AcbState {
  switch (e.type) {
    case "buy":
    case "drip": {
      const cost = e.qty * e.amount + (e.commission ?? 0);
      return {
        ...state,
        qty: state.qty + e.qty,
        totalAcb: state.totalAcb + cost,
        lots: [
          ...state.lots,
          { qty: e.qty, acbPerShare: cost / e.qty, acquiredTs: e.ts },
        ],
      };
    }
    case "sell": {
      if (state.qty <= 0 || e.qty > state.qty) {
        // oversell guard: reject silently upsteam — here we no-op defensively
        return state;
      }
      const acbPerShare = state.totalAcb / state.qty;
      const costOfSold = acbPerShare * e.qty;
      const proceeds = e.qty * e.amount - (e.commission ?? 0);
      const pnl = proceeds - costOfSold;
      const flags = [...state.superficialLossFlags];
      if (pnl < 0) {
        // informational only: caller checks repurchase window; we record the
        // loss event for the 30-day scanner
        flags.push({
          ts: e.ts,
          lossAmount: pnl,
          reason: "loss sale — check repurchases within 30 days (superficial loss rule)",
        });
      }
      // reduce lots FIFO
      let remaining = e.qty;
      const lots: AcbLot[] = [];
      for (const lot of state.lots) {
        if (remaining <= 0) {
          lots.push(lot);
          continue;
        }
        if (lot.qty <= remaining) {
          remaining -= lot.qty;
        } else {
          lots.push({ ...lot, qty: lot.qty - remaining });
          remaining = 0;
        }
      }
      return {
        ...state,
        qty: state.qty - e.qty,
        totalAcb: state.totalAcb - costOfSold,
        lots,
        realizedPnl: state.realizedPnl + pnl,
        superficialLossFlags: flags,
      };
    }
    case "roc": {
      // return of capital reduces ACB, floor at zero
      const newAcb = Math.max(0, state.totalAcb - e.amount);
      const perShare = state.qty > 0 ? newAcb / state.qty : 0;
      return {
        ...state,
        totalAcb: newAcb,
        lots: state.lots.map((l) => ({ ...l, acbPerShare: perShare })),
      };
    }
    case "dividend_cash": {
      return { ...state, dividendsReceived: state.dividendsReceived + e.amount };
    }
  }
}

export function acbLedger(events: AcbEvent[]): AcbState {
  let state: AcbState = {
    ...EMPTY_ACB,
    lots: [],
    superficialLossFlags: [],
  };
  for (const e of [...events].sort((a, b) => a.ts.getTime() - b.ts.getTime())) {
    state = applyAcbEvent(state, e);
  }
  return state;
}

/**
 * Superficial-loss scan (informational): a realized loss is potentially denied
 * if the same security was repurchased within 30 calendar days after the
 * settlement, OR was still held 30 days after. Returns the flags confirmed by
 * repurchase evidence. NOT tax advice — UI must label it as such.
 */
export function confirmSuperficialLosses(
  events: AcbEvent[],): SuperficialLossFlag[] {
  const ordered = [...events].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  const confirmed: SuperficialLossFlag[] = [];
  const DAY = 24 * 60 * 60 * 1000;
  for (let i = 0; i < ordered.length; i++) {
    const e = ordered[i]!;
    if (e.type !== "sell") continue;
    const stateBefore = acbLedger(ordered.slice(0, i));
    const acbPerShare = stateBefore.qty > 0 ? stateBefore.totalAcb / stateBefore.qty : 0;
    const pnl = e.qty * e.amount - acbPerShare * e.qty;
    if (pnl >= 0) continue;
    const windowEnd = new Date(e.ts.getTime() + 30 * DAY);
    // repurchase within 30 days after the sale, or still holding at day 30?
    let repurchased = false;
    for (let j = i + 1; j < ordered.length; j++) {
      const f = ordered[j]!;
      if (f.ts.getTime() > windowEnd.getTime()) break;
      if (f.type === "buy" || f.type === "drip") {
        repurchased = true;
        break;
      }
    }
    // still holding any shares 30 days after the sale?
    const stateAtWindow = acbLedger(ordered.filter((x) => x.ts.getTime() <= windowEnd.getTime()));
    const holdingAt30 = stateAtWindow.qty > 0;
    if (repurchased || holdingAt30) {
      confirmed.push({
        ts: e.ts,
        lossAmount: pnl,
        reason: repurchased
          ? "repurchased within 30 days — loss likely superficial (informational)"
 : "still holding at day 30 — loss likely superficial (informational)",
      });
    }
  }
  return confirmed;
}

// ---------------------------------------------------------------------------
// Allocation drift (Portfolio Planner)
// ---------------------------------------------------------------------------

export interface TargetAllocation {
  /** Bucket key → target weight (0–1). Must sum to 1. */
  targets: Record<string, number>;
}

export interface DriftInput {
  /** Bucket key → current market value. */
  current: Record<string, number>;
}

export interface DriftResult {
  /** Per-bucket: target $, actual $, drift percentage points, over/underweight. */
  buckets: Array<{
    key: string;
    targetPct: number;
    actualPct: number;
    driftPp: number; // percentage points (actual − target)
    targetValue: number;
    actualValue: number;
    /** Dollars to buy (+) / sell (−) to restore target (informational). */
    rebalanceDelta: number;
  }>;
  /** Largest absolute drift in percentage points. */
  maxDriftPp: number;
  /** Flag when any bucket drifts past the threshold (prompt, never advice). */
  rebalancePrompt: boolean;
}

export function allocationDrift(
  target: TargetAllocation,
  input: DriftInput,
  promptThresholdPp = 5,): DriftResult {
  const totalTarget = Object.values(target.targets).reduce((a, b) => a + b, 0);
  const totalActual = Object.values(input.current).reduce((a, b) => a + b, 0);
  const keys = new Set([...Object.keys(target.targets), ...Object.keys(input.current)]);
  const buckets: DriftResult["buckets"] = [];
  let maxDriftPp = 0;
  for (const key of keys) {
    const targetPct = (target.targets[key] ?? 0) / (totalTarget || 1);
    const actualValue = input.current[key] ?? 0;
    const actualPct = totalActual > 0 ? actualValue / totalActual : 0;
    const driftPp = (actualPct - targetPct) * 100;
    const targetValue = targetPct * totalActual;
    buckets.push({
      key,
      targetPct: targetPct * 100,
      actualPct: actualPct * 100,
      driftPp,
      targetValue,
      actualValue,
      rebalanceDelta: targetValue - actualValue,
    });
    maxDriftPp = Math.max(maxDriftPp, Math.abs(driftPp));
  }
  buckets.sort((a, b) => Math.abs(b.driftPp) - Math.abs(a.driftPp));
  return {
    buckets,
    maxDriftPp,
    rebalancePrompt: maxDriftPp >= promptThresholdPp,
  };
}

// ---------------------------------------------------------------------------
// Portfolio calculator projections (informational, never advice)
// ---------------------------------------------------------------------------

export interface ProjectionAssumptions {
  startingValue: number;
  monthlyContribution: number;
  annualContributionGrowthPct: number; // e.g. 3 = contributions grow 3%/yr
  annualReturnPct: number; // e.g. 7
  /** Monthly dividend yield (annual/12); dividends reinvested. */
  annualDividendYieldPct: number;
  years: number;
  /** Monthly fee drag (annual MER/12), e.g. 0.05 = 0.05%/yr fund fee. */
  annualFeePct: number;
}

export interface ProjectionResult {
  months: Array<{
    month: number;
    contributions: number; // cumulative
    value: number;
    dividendsCumulative: number;
  }>;
  finalValue: number;
  totalContributions: number;
  totalDividends: number;
  totalGrowth: number; // final − contributions
}

export function projectPortfolio(a: ProjectionAssumptions): ProjectionResult {
  const netAnnual =
    (a.annualReturnPct + a.annualDividendYieldPct - a.annualFeePct) / 100;
  const monthlyRate = Math.pow(1 + netAnnual, 1 / 12) - 1;
  const divMonthly = a.annualDividendYieldPct / 100 / 12;
  const contribGrowthMonthly = Math.pow(1 + a.annualContributionGrowthPct / 100, 1 / 12) - 1;

  let value = a.startingValue;
  let contributions = a.startingValue;
  let dividends = 0;
  let monthlyContribution = a.monthlyContribution;
  const months: ProjectionResult["months"] = [
    { month: 0, contributions, value, dividendsCumulative: 0 },
  ];
  const totalMonths = Math.round(a.years * 12);
  for (let m = 1; m <= totalMonths; m++) {
    const div = value * divMonthly;
    dividends += div;
    value = value * (1 + monthlyRate) + monthlyContribution;
    contributions += monthlyContribution;
    monthlyContribution *= 1 + contribGrowthMonthly;
    months.push({ month: m, contributions, value, dividendsCumulative: dividends });
  }
  return {
    months,
    finalValue: value,
    totalContributions: contributions,
    totalDividends: dividends,
    totalGrowth: value - contributions,
  };
}
