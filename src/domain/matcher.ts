import type { Fill, Trade, Position, Instrument } from "./types.js";
import { canonicalSymbol } from "./instruments.js";

/**
 * DIVE3 §2 — position matching engine.
 * FIFO lots, reversal handling, same-ts resolution via seq, permissive shorts,
 * pro-rata fee allocation across lots, R-multiple with strict stop priority.
 * Pure function of fills: idempotent replay (derivePositions(fills) is deterministic).
 */
export interface MatchOptions {
  instruments?: Map<string, Instrument>;
  timezoneOffsetMinutes?: number; // account tz offset for localHour/dayOfWeek
}

export interface MatchResult {
  positions: Position[];
  trades: Trade[];
}

interface OpenLot {
  entryTs: Date;
  entryPrice: number;
  qtyOpen: number;
  commissionPerUnit: number;
  feesPerUnit: number;
  stopPrice: number | null;
  strategyId: string | null;
  /** v0.2-005: the ENTRY fill's recorded excursion observation
   * (points), when the source carried the columns. */
  mfeObs: number | null;
  maeObs: number | null;
  // v0.2-001: the version pin rides the lot exactly like
  // strategyId — the trade inherits the entry lot's attribution
  strategyVersionId: string | null;
}

/** A closed trade's excursion: the max of the recorded observations
 * on its constituent fills (entry lot + closing fill). Null when
 * neither recorded — absent, never zero, never estimated. */
function tradeExcursion(
  lotObs: number | null,
  exitObs: number | undefined,): number | null {
  if (lotObs !== null && exitObs !== undefined) return Math.max(lotObs, exitObs);
  if (lotObs !== null) return lotObs;
  if (exitObs !== undefined) return exitObs;
  return null;
}

export function derivePositions(
  fills: Fill[],
  options: MatchOptions = {},): MatchResult {
  const instruments = options.instruments ?? new Map<string, Instrument>();
  const tzOffset = options.timezoneOffsetMinutes ?? 0;

  // group by (account, instrument), ordered by (ts, seq)
  const groups = new Map<string, Fill[]>();
  for (const f of fills) {
    const key = `${f.accountId}|${canonicalSymbol(f.instrument)}`;
    const arr = groups.get(key);
    if (arr) arr.push(f);
    else groups.set(key, [f]);
  }
  for (const arr of groups.values()) {
    arr.sort(
      (a, b) => a.ts.getTime() - b.ts.getTime() || a.seq - b.seq,);
  }

  const positions: Position[] = [];
  const trades: Trade[] = [];

  for (const [key, groupFills] of groups) {
    const [accountId, instrument] = key.split("|") as [string, string];
    const pointValue =
      instruments.get(instrument)?.pointValue ?? 1;

    let posIndex = 0;
    let direction: "long" | "short" | null = null;
    let lots: OpenLot[] = [];
    let positionId: string | null = null;
    let openedAt: Date | null = null;
    let grossAccum = 0;
    let netAccum = 0;
    let qtySum = 0; // signed
    let entryQtySum = 0; // absolute, for avg entry
    let entryNotionalSum = 0;

    const closePosition = (ts: Date, exitPrice: number) => {
      if (!positionId || !openedAt) return;
      const avgEntry = entryNotionalSum / entryQtySum;
      positions.push({
        id: positionId,
        accountId,
        instrument,
        direction: direction ?? "long",
        status: "closed",
        openedAt,
        closedAt: ts,
        qtyOpen: 0,
        avgEntry,
        avgExit: exitPrice,
        grossPnl: grossAccum,
        netPnl: netAccum,
      });
      positionId = null;
      openedAt = null;
      direction = null;
      lots = [];
      grossAccum = 0;
      netAccum = 0;
      qtySum = 0;
      entryQtySum = 0;
      entryNotionalSum = 0;
    };

    const openPosition = (
      dir: "long" | "short",
      firstFill: Fill,
      lot: OpenLot,) => {
      positionId = `pos-${key}-${posIndex++}`;
      openedAt = firstFill.ts;
      direction = dir;
      lots = [lot];
      qtySum = dir === "long" ? lot.qtyOpen : -lot.qtyOpen;
      entryQtySum = lot.qtyOpen;
      entryNotionalSum = lot.qtyOpen * lot.entryPrice;
    };

    for (const fill of groupFills) {
      const isBuy = fill.side === "buy";
      let remaining = fill.qty;
      const commissionPerUnit = fill.qty > 0 ? fill.commission / fill.qty : 0;
      const feesPerUnit = fill.qty > 0 ? fill.fees / fill.qty : 0;

      // consuming?
      const wantsLong = isBuy;
      const isConsuming =
        direction === null ||
        (direction === "long" && !wantsLong) ||
        (direction === "short" && wantsLong);

      if (isConsuming && direction !== null) {
        // close lots FIFO until this fill is consumed (or position flips)
        let exitNotionalSum = 0;
        let exitQtySum = 0;
        while (remaining > 1e-12 && lots.length > 0) {
          const lot = lots[0];
          if (!lot) break;
          const consume = Math.min(remaining, lot.qtyOpen);
          const signed =
            direction === "long" ? 1 : -1;
          const gross =
            signed * (fill.price - lot.entryPrice) * consume * pointValue;
          const allocFees =
            (lot.commissionPerUnit + lot.feesPerUnit) * consume +
            (commissionPerUnit + feesPerUnit) * consume;
          const net = gross - allocFees;

          const initialRisk =
            lot.stopPrice !== null && lot.stopPrice !== undefined
              ? Math.abs(lot.entryPrice - lot.stopPrice) * consume * pointValue
 : null;
          const rMultiple =
            initialRisk !== null && initialRisk > 0 ? net / initialRisk : null;

          const durationSecs = Math.max(
            0,
            Math.round((fill.ts.getTime() - lot.entryTs.getTime()) / 1000),);
          const local = new Date(fill.ts.getTime() + tzOffset * 60_000);

          trades.push({
            id: `trd-${trades.length}`,
            positionId: positionId!,
            accountId,
            instrument,
            direction: direction!,
            entryTs: lot.entryTs,
            exitTs: fill.ts,
            qty: consume,
            entryPrice: lot.entryPrice,
            exitPrice: fill.price,
            grossPnl: round10(gross),
            netPnl: round10(net),
            commission: round10((lot.commissionPerUnit + commissionPerUnit) * consume),
            fees: round10((lot.feesPerUnit + feesPerUnit) * consume),
            rMultiple: rMultiple === null ? null : round6(rMultiple),
            initialRisk:
              initialRisk === null ? null : round10(initialRisk),
            mfe: tradeExcursion(lot.mfeObs, fill.mfe),
            mae: tradeExcursion(lot.maeObs, fill.mae),
            durationSecs,
            localHour: local.getUTCHours(),
            dayOfWeek: local.getUTCDay(),
            strategyId: lot.strategyId,
            strategyVersionId: lot.strategyVersionId,
          });

          grossAccum += gross;
          netAccum += net;
          exitNotionalSum += consume * fill.price;
          exitQtySum += consume;

          lot.qtyOpen -= consume;
          remaining -= consume;
          if (lot.qtyOpen <= 1e-12) lots.shift();
        }
        qtySum += (isBuy ? 1 : -1) * (fill.qty - remaining);
        // avgExit uses consumed part only
        if (Math.abs(qtySum) <= 1e-12 && remaining <= 1e-12) {
          closePosition(fill.ts, exitNotionalSum / Math.max(exitQtySum, 1e-12));
        } else if (remaining > 1e-12) {
          // reversal: close at this fill price, flip with remainder
          closePosition(fill.ts, fill.price);
          const lot: OpenLot = {
            entryTs: fill.ts,
            entryPrice: fill.price,
            qtyOpen: remaining,
            commissionPerUnit,
            feesPerUnit,
            stopPrice: fill.stopPrice ?? null,
            strategyId: fill.strategyId,
            mfeObs: fill.mfe ?? null,
            maeObs: fill.mae ?? null,
            strategyVersionId: fill.strategyVersionId ?? null,
          };
          openPosition(isBuy ? "long" : "short", fill, lot);
        }
      } else if (direction !== null && !isConsuming) {
        // adding to existing position
        const lot: OpenLot = {
          entryTs: fill.ts,
          entryPrice: fill.price,
          qtyOpen: fill.qty,
          commissionPerUnit,
          feesPerUnit,
          stopPrice: fill.stopPrice ?? null,
          strategyId: fill.strategyId,
          mfeObs: fill.mfe ?? null,
          maeObs: fill.mae ?? null,
          strategyVersionId: fill.strategyVersionId ?? null,
        };
        lots.push(lot);
        qtySum += isBuy ? fill.qty : -fill.qty;
        entryQtySum += fill.qty;
        entryNotionalSum += fill.qty * fill.price;
      } else {
        // flat → open new
        const lot: OpenLot = {
          entryTs: fill.ts,
          entryPrice: fill.price,
          qtyOpen: fill.qty,
          commissionPerUnit,
          feesPerUnit,
          stopPrice: fill.stopPrice ?? null,
          strategyId: fill.strategyId,
          mfeObs: fill.mfe ?? null,
          maeObs: fill.mae ?? null,
          strategyVersionId: fill.strategyVersionId ?? null,
        };
        openPosition(isBuy ? "long" : "short", fill, lot);
      }
    }

    // any open remainder → open position record
    if (positionId && openedAt) {
      const absQty = Math.abs(qtySum);
      positions.push({
        id: positionId,
        accountId,
        instrument,
        direction: direction ?? "long",
        status: "open",
        openedAt,
        closedAt: null,
        qtyOpen: absQty,
        avgEntry: entryNotionalSum / entryQtySum,
        avgExit: null,
        grossPnl: grossAccum,
        netPnl: netAccum,
      });
    }
  }

  return { positions, trades };
}

function round10(n: number): number {
  return Math.round(n * 1e10) / 1e10;
}
function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
