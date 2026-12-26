/**
 * Trade review view model: pure functions over the fills, trades and
 * daily bars the engines already produced. The fills ladder folds the
 * fills into a running signed position and the matcher's per-trade net
 * P&L into a running realized total, so no P&L formula lives here.
 * Excursion from daily bars is offered only where the bars can show the
 * trade's whole window; otherwise the reason is returned instead.
 */
import type { BacktestBar } from "../../backtest/engine.js";
import type { Fill, Position, Trade } from "../../domain/types.js";
import { localParts } from "../../lib/local-time.js";
import { pipDistance } from "../../forex/pips.js";

export interface LadderFill {
  id: string;
  ts: Date;
  side: "buy" | "sell";
  qty: number;
  price: number;
  commission: number;
  fees: number;
}

export interface LadderTrade {
  id: string;
  exitTs: Date;
  netPnl: number;
}

export interface LadderRow extends LadderFill {
  position: number;
  realized: number;
  closedTradeIds: string[];
}

function roundTo(n: number, places: number): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

export function signedQty(fill: Pick<LadderFill, "side" | "qty">): number {
  return fill.side === "buy" ? fill.qty : -fill.qty;
}

export function fillLadder(
  fills: readonly LadderFill[],
  openingPosition: number,
  positionTrades: readonly LadderTrade[],
): LadderRow[] {
  const ordered = [...fills].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  const pending = [...positionTrades].sort(
    (a, b) => a.exitTs.getTime() - b.exitTs.getTime(),
  );
  let position = openingPosition;
  let realized = 0;
  let cursor = 0;
  return ordered.map((fill) => {
    position = roundTo(position + signedQty(fill), 9);
    const closed: string[] = [];
    while (cursor < pending.length) {
      const trade = pending[cursor];
      if (trade === undefined || trade.exitTs.getTime() > fill.ts.getTime()) break;
      realized += trade.netPnl;
      closed.push(trade.id);
      cursor++;
    }
    return { ...fill, position, realized: roundTo(realized, 2), closedTradeIds: closed };
  });
}

export function neighbours(
  orderedIds: readonly string[],
  tradeId: string,
): { prev: string | null; next: string | null } {
  const i = orderedIds.indexOf(tradeId);
  if (i === -1) return { prev: null, next: null };
  return {
    prev: i > 0 ? (orderedIds[i - 1] ?? null) : null,
    next: i < orderedIds.length - 1 ? (orderedIds[i + 1] ?? null) : null,
  };
}

export function orderedTradeIds(trades: readonly Pick<Trade, "id" | "exitTs">[]): string[] {
  return [...trades]
    .sort((a, b) => a.exitTs.getTime() - b.exitTs.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((t) => t.id);
}

export function positionFills(
  fills: readonly Fill[],
  position: Pick<Position, "instrument" | "openedAt" | "closedAt">,
): Fill[] {
  const from = position.openedAt.getTime();
  const to = position.closedAt?.getTime() ?? Number.POSITIVE_INFINITY;
  return fills.filter((f) => {
    const ms = f.ts.getTime();
    return f.instrument === position.instrument && ms >= from && ms <= to;
  });
}

export function fillRole(fillTs: Date, trade: Pick<Trade, "entryTs" | "exitTs">): string {
  const ms = fillTs.getTime();
  const entry = ms === trade.entryTs.getTime();
  const exit = ms === trade.exitTs.getTime();
  if (entry && exit) return "entry, exit";
  if (entry) return "entry";
  if (exit) return "exit";
  return "";
}

export function signedPips(
  trade: Pick<Trade, "entryPrice" | "exitPrice" | "direction" | "instrument">,
): number | null {
  const raw = pipDistance(trade.entryPrice, trade.exitPrice, trade.instrument.replace("@FX", ""));
  if (raw === null) return null;
  const favourable =
    trade.direction === "long" ? trade.exitPrice >= trade.entryPrice : trade.exitPrice <= trade.entryPrice;
  return favourable ? raw : -raw;
}

export function localStamp(ts: Date, timeZone: string): { date: string; time: string } {
  const p = localParts(ts, timeZone);
  return {
    date: p.date,
    time: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`,
  };
}

function shiftIsoDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function chartWindow(
  entryLocalDate: string,
  exitLocalDate: string,
  padDays = 10,
): { from: string; to: string } {
  return { from: shiftIsoDate(entryLocalDate, -padDays), to: shiftIsoDate(exitLocalDate, padDays) };
}

/** Bars for the trade's days plus padding, or none when they do not contain its entry and exit. */
export function tradeChartBars(
  trade: Pick<Trade, "entryPrice" | "exitPrice">,
  bars: readonly BacktestBar[] | null,
  entryLocalDate: string,
  exitLocalDate: string,
): BacktestBar[] {
  if (bars === null) return [];
  const { from, to } = chartWindow(entryLocalDate, exitLocalDate, 21);
  const shown = bars.filter((b) => b.date >= from && b.date <= to);
  const holds = (date: string, price: number) =>
    shown.some((b) => b.date === date && price >= b.low && price <= b.high);
  return holds(entryLocalDate, trade.entryPrice) && holds(exitLocalDate, trade.exitPrice) ? shown : [];
}

export function expectedTradingDays(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00Z`).getTime();
  const e = new Date(`${end}T00:00:00Z`).getTime();
  let count = 0;
  for (let t = s; t <= e; t += 86_400_000) {
    const dow = new Date(t).getUTCDay();
    if (dow !== 0 && dow !== 6) count++;
  }
  return count;
}

export type DailyExcursion =
  | {
      kind: "computed";
      mfe: number;
      mae: number;
      barsFound: number;
      expectedTradingDays: number;
      gaps: number;
    }
  | { kind: "unavailable"; reason: string };

export function dailyExcursion(
  trade: Pick<Trade, "direction" | "entryPrice" | "exitPrice">,
  entryLocalDate: string,
  exitLocalDate: string,
  bars: readonly BacktestBar[] | null,
): DailyExcursion {
  if (entryLocalDate === exitLocalDate) {
    return {
      kind: "unavailable",
      reason:
        "This trade opened and closed on one day, and the demo has daily bars only, so the price path between entry and exit is not known.",
    };
  }
  if (bars === null || bars.length === 0) {
    return { kind: "unavailable", reason: "The demo has no daily bars for this instrument, so no excursion is computed." };
  }
  const inWindow = bars.filter((b) => b.date >= entryLocalDate && b.date <= exitLocalDate);
  const entryBar = inWindow.find((b) => b.date === entryLocalDate);
  const exitBar = inWindow.find((b) => b.date === exitLocalDate);
  if (entryBar === undefined || exitBar === undefined) {
    return {
      kind: "unavailable",
      reason: "The demo's daily bars do not cover both the entry day and the exit day, so no excursion is computed.",
    };
  }
  const inside = (price: number, bar: BacktestBar) => price >= bar.low && price <= bar.high;
  if (!inside(trade.entryPrice, entryBar) || !inside(trade.exitPrice, exitBar)) {
    return {
      kind: "unavailable",
      reason:
        "The fill prices fall outside the demo's synthetic daily bars for those days, so the bars do not describe this trade and no excursion is computed.",
    };
  }
  const maxHigh = Math.max(...inWindow.map((b) => b.high));
  const minLow = Math.min(...inWindow.map((b) => b.low));
  const long = trade.direction === "long";
  const expected = expectedTradingDays(entryLocalDate, exitLocalDate);
  return {
    kind: "computed",
    mfe: roundTo(long ? maxHigh - trade.entryPrice : trade.entryPrice - minLow, 6),
    mae: roundTo(long ? trade.entryPrice - minLow : maxHigh - trade.entryPrice, 6),
    barsFound: inWindow.length,
    expectedTradingDays: expected,
    gaps: Math.max(0, expected - inWindow.length),
  };
}
