/**
 * Holding timeline : the per-fill replay
 * behind the holding-detail indicators. Walks ONE symbol's fills
 * chronologically through the SAME lot machine as
 * src/domain/matcher.ts (FIFO lots, weighted avg on adds, partial
 * closes, reversals, pro-rata fees) and emits a snapshot after
 * every fill: the ledger row (side/qty/price), the open qty, the
 * running cost basis, the cumulative realized, and the running
 * unrealized at that fill's own price (the own-mark limit — the
 * latest fill IS the last-known price at that instant; never a
 * fabricated feed).
 *
 * Data-dependency law (the slice SPEC): every value here is
 * computable from the account's own imported fills. Market-bar
 * indicators (SMA/EMA/RSI/ATR, volume, benchmarks, auto MFE/MAE)
 * are the named seam — computed NOWHERE in this module.
 *
 * Drift law: this replay is pinned against derivePositions in
 * holding-timeline.test.ts (final openQty/avgCost/realized must
 * equal the shipped derivation's outputs on the same fills) — a
 * matcher change that breaks parity is a build break.
 */
export interface TimelineFillInput {
  ts: Date;
  seq: number;
  side: "buy" | "sell";
  qty: number;
  price: number;
  commission: number;
  fees: number;
}

export interface HoldingTimelinePoint {
  ts: Date;
  side: "buy" | "sell";
  qty: number;
  price: number;
  /** signed open qty after the fill (short negative) */
  openQty: number;
  /** running average entry price; null while flat */
  avgCost: number | null;
  /** cumulative realized NET on the symbol so far (fees included) */
  realizedNet: number;
  /** running unrealized at THIS fill's price (the own mark); null
   * while flat — signed so shorts read correctly */
  unrealized: number | null;
}

export interface HoldingTimeline {
  points: HoldingTimelinePoint[];
  /** final state — parity-checked against the shipped derivation */
  openQty: number;
  avgCost: number | null;
  realizedNet: number;
}

interface OpenLot {
  entryPrice: number;
  qtyOpen: number;
  commissionPerUnit: number;
  feesPerUnit: number;
}

const EPS = 1e-12;

/** One symbol's fills → the per-fill timeline. Fills are sorted by
 * (ts, seq) — same resolution rule as the matcher. */
export function holdingTimeline(
  input: TimelineFillInput[],
  options: { pointValue?: number } = {},): HoldingTimeline {
  const pointValue = options.pointValue ?? 1;
  const fills = [...input].sort(
    (a, b) => a.ts.getTime() - b.ts.getTime() || a.seq - b.seq,);

  const points: HoldingTimelinePoint[] = [];
  let direction: "long" | "short" | null = null;
  let lots: OpenLot[] = [];
  let qtySum = 0; // signed
  let entryQtySum = 0; // absolute
  let entryNotionalSum = 0;
  let netAccum = 0; // realized net so far

  const resetPosition = () => {
    direction = null;
    lots = [];
    qtySum = 0;
    entryQtySum = 0;
    entryNotionalSum = 0;
  };

  for (const fill of fills) {
    const isBuy = fill.side === "buy";
    let remaining = fill.qty;
    const commissionPerUnit = fill.qty > 0 ? fill.commission / fill.qty : 0;
    const feesPerUnit = fill.qty > 0 ? fill.fees / fill.qty : 0;

    const wantsLong = isBuy;
    const isConsuming =
      direction === null ||
      (direction === "long" && !wantsLong) ||
      (direction === "short" && wantsLong);

    if (isConsuming && direction !== null) {
      // close lots FIFO until consumed or flat
      while (remaining > EPS && lots.length > 0) {
        const lot = lots[0];
        if (!lot) break;
        const consume = Math.min(remaining, lot.qtyOpen);
        const signed = direction === "long" ? 1 : -1;
        const gross =
          signed * (fill.price - lot.entryPrice) * consume * pointValue;
        const allocFees =
          (lot.commissionPerUnit + lot.feesPerUnit) * consume +
          (commissionPerUnit + feesPerUnit) * consume;
        netAccum += gross - allocFees;
        lot.qtyOpen -= consume;
        remaining -= consume;
        if (lot.qtyOpen <= EPS) lots.shift();
      }
      qtySum += (isBuy ? 1 : -1) * (fill.qty - remaining);
      if (Math.abs(qtySum) <= EPS && remaining <= EPS) {
        resetPosition();
      } else if (remaining > EPS) {
        // reversal: flip with the remainder at this fill's price
        resetPosition();
        direction = isBuy ? "long" : "short";
        lots = [
          {
            entryPrice: fill.price,
            qtyOpen: remaining,
            commissionPerUnit,
            feesPerUnit,
          },
        ];
        qtySum = direction === "long" ? remaining : -remaining;
        entryQtySum = remaining;
        entryNotionalSum = remaining * fill.price;
      }
    } else if (direction !== null && !isConsuming) {
      // adding to the existing position — the weighted avg moves
      lots.push({
        entryPrice: fill.price,
        qtyOpen: fill.qty,
        commissionPerUnit,
        feesPerUnit,
      });
      qtySum += isBuy ? fill.qty : -fill.qty;
      entryQtySum += fill.qty;
      entryNotionalSum += fill.qty * fill.price;
    } else {
      // flat → open new
      direction = isBuy ? "long" : "short";
      lots = [
        {
          entryPrice: fill.price,
          qtyOpen: fill.qty,
          commissionPerUnit,
          feesPerUnit,
        },
      ];
      qtySum = isBuy ? fill.qty : -fill.qty;
      entryQtySum = fill.qty;
      entryNotionalSum = fill.qty * fill.price;
    }

    const flat = Math.abs(qtySum) <= EPS;
    const avgCost = flat ? null : entryNotionalSum / entryQtySum;
    const mark = fill.price; // the own mark — the latest own price
    const unrealized =
      flat || avgCost === null
        ? null
 : direction === "long"
          ? (mark - avgCost) * Math.abs(qtySum) * pointValue
 : (avgCost - mark) * Math.abs(qtySum) * pointValue;

    points.push({
      ts: fill.ts,
      side: fill.side,
      qty: fill.qty,
      price: fill.price,
      openQty: qtySum,
      avgCost,
      realizedNet: netAccum,
      unrealized,
    });
  }

  const flat = Math.abs(qtySum) <= EPS;
  return {
    points,
    openQty: qtySum,
    avgCost: flat ? null : entryNotionalSum / entryQtySum,
    realizedNet: netAccum,
  };
}
