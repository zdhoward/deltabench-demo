/** Pure filtering, sorting, totals and CSV cells for the Trade Ledger. */
import type { TradeColumnId, TradeFilters, TradeSort } from "./table-state.js";

export interface LedgerRow {
  id: string;
  instrument: string;
  assetClass: string;
  currency: string;
  direction: "long" | "short";
  localDate: string;
  exitMs: number;
  netPnl: number;
  tags: readonly string[];
}

export function matchesFilters(row: LedgerRow, f: TradeFilters): boolean {
  if (f.from && row.localDate < f.from) return false;
  if (f.to && row.localDate > f.to) return false;
  if (f.instrument && row.instrument !== f.instrument) return false;
  if (f.assetClass && row.assetClass !== f.assetClass) return false;
  if (f.direction && row.direction !== f.direction) return false;
  if (f.outcome === "win" && !(row.netPnl > 0)) return false;
  if (f.outcome === "loss" && !(row.netPnl < 0)) return false;
  if (f.outcome === "breakeven" && row.netPnl !== 0) return false;
  if (f.tag && !row.tags.includes(f.tag)) return false;
  const q = f.q.trim().toLowerCase();
  if (q) {
    const hay = [row.instrument, row.localDate, row.direction, ...row.tags]
      .join(" ")
      .toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

export function sortRows<T extends LedgerRow>(rows: readonly T[], sort: TradeSort): T[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return rows.toSorted((a, b) => {
    const d = sort.key === "pnl" ? a.netPnl - b.netPnl : a.exitMs - b.exitMs;
    return d !== 0 ? sign * d : a.id.localeCompare(b.id);
  });
}

export function filterAndSort<T extends LedgerRow>(
  rows: readonly T[],
  filters: TradeFilters,
  sort: TradeSort,
): T[] {
  return sortRows(
    rows.filter((r) => matchesFilters(r, filters)),
    sort,
  );
}

/** Net P&L per currency, never summed across currencies. */
export function netByCurrency(rows: readonly LedgerRow[]): { currency: string; net: number }[] {
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(r.currency, (totals.get(r.currency) ?? 0) + r.netPnl);
  return [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([currency, net]) => ({ currency, net }));
}

export function formatDuration(secs: number): string {
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** CSV header names per visible column; R / Pips exports both raw values. */
export const CSV_HEADERS: Record<TradeColumnId, readonly string[]> = {
  date: ["LocalDate"],
  instrument: ["Instrument"],
  direction: ["Direction"],
  qty: ["Qty"],
  entry: ["EntryPrice"],
  exit: ["ExitPrice"],
  r: ["RMultiple", "Pips"],
  pnl: ["NetPnl", "Currency"],
  duration: ["DurationSecs"],
  tags: ["Tags"],
};

export function csvHeader(columns: readonly TradeColumnId[]): string[] {
  return columns.flatMap((c) => CSV_HEADERS[c]);
}
