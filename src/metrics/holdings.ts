/**
 * Portfolio holding math — pure, over shipped data only.
 *
 * The mission law: computed from the user's imported data, never a
 * fabricated market feed. The "last known price" is the account's own
 * latest fill price for the symbol; when even that is absent the mark
 * falls back to the position's average cost (the cost IS imported
 * data) and the unrealized P&L is honestly zero, never invented.
 */

export interface OpenPositionLike {
  instrument: string;
  direction: "long" | "short";
  qtyOpen: number;
  avgEntry: number;
  /** futures-class symbols ride the same math; stocks = 1 */
  pointValue: number;
  netPnlSoFar: number;
}

export interface Holding {
  symbol: string;
  direction: "long" | "short";
  qty: number;
  avgCost: number;
  lastKnown: number;
  currentValue: number;
  unrealized: number;
  realized: number;
}

/** round half-even to cents — the app's money discipline */
function cents(n: number): number {
  const scaled = n * 100;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  let rounded: number;
  if (diff > 0.5) rounded = floor + 1;
  else if (diff < 0.5) rounded = floor;
  else rounded = floor % 2 === 0 ? floor : floor + 1;
  const out = rounded / 100;
  // normalize -0 (a short's sign multiply can produce it) — money is never negative zero
  return out === 0 ? 0 : out;
}

export interface HoldingInput {
  position: OpenPositionLike;
  /** the account's latest fill price for the symbol, or null when
   * absent — the mark then falls back to the average cost (the cost
   * IS imported data) and unrealized is honestly zero, never
   * invented. */
  lastPrice: number | null;
  /** the symbol's closed-position netPnl sum in this account */
  realizedPnl?: number;
}

export function computeHolding(input: HoldingInput): Holding {
  const p = input.position;
  const lastKnown = input.lastPrice ?? p.avgEntry;
  const sign = p.direction === "long" ? 1 : -1;
  const currentValue = cents(p.qtyOpen * lastKnown * p.pointValue);
  const unrealized = cents(sign * (lastKnown - p.avgEntry) * p.qtyOpen * p.pointValue);
  const realized = cents(input.realizedPnl ?? 0);
  return {
    symbol: p.instrument,
    direction: p.direction,
    qty: p.qtyOpen,
    avgCost: p.avgEntry,
    lastKnown,
    currentValue,
    unrealized,
    realized,
  };
}

/** batch form over per-symbol last prices + realized sums */
export function computeHoldings(input: {
  positions: OpenPositionLike[];
  lastPrice: Record<string, number | null>;
  realizedPnl?: Record<string, number>;
}): Holding[] {
  return input.positions.map((p) =>
    computeHolding({
      position: p,
      lastPrice: input.lastPrice[p.instrument] ?? null,
      realizedPnl: input.realizedPnl?.[p.instrument] ?? 0,
    }),);
}

export interface Allocation {
  /** exact fraction value/total (never displayed raw) */
  raw: number;
  /** largest-remainder display percent — the column sums to 100.0 */
  display: number;
}

/**
 * Per-currency allocation. Denominator = Σ |current value| — a
 * short's exposure counts by magnitude, so a sign never zeroes a
 * holding. Display uses largest-remainder rounding so the SHOWN
 * percentages sum to exactly 100.0 (a display convention over exact
 * fractions — the raw sum is always exactly 1, never fabricated).
 */
export function largestRemainderAllocation(values: number[]): Allocation[] {
  const total = values.reduce((s, v) => s + Math.abs(v), 0);
  if (total <= 0) return [];
  const raw = values.map((v) => Math.abs(v) / total);

  // display to 1 decimal via largest remainder on tenths
  const targetTenths = 1000;
  const floors = raw.map((r) => Math.floor(r * targetTenths));
  let remainder = targetTenths - floors.reduce((s, f) => s + f, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r * targetTenths - floors[i]! }))
    .sort((a, b) => b.frac - a.frac);
  const display = [...floors];
  let k = 0;
  while (remainder > 0 && order.length > 0) {
    display[order[k % order.length]!.i]! += 1;
    remainder -= 1;
    k += 1;
  }
  return raw.map((r, i) => ({ raw: r, display: (display[i] ?? 0) / 10 }));
}
