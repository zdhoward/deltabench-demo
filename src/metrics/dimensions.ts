import type { Trade } from "../domain/types.js";
import { computeStats, lowSample } from "./catalog.js";
import { localParts } from "../lib/local-time.js";
import { SESSION_LABELS, SESSION_ORDER, sessionForEntry } from "./sessions.js";

/**
 * Cross-dimension explorer (scorecard CP-05): groups closed trades by
 * one dimension and hands each bucket to the canonical catalog
 * (`computeStats`) — this module only decides bucket membership, it
 * never computes a metric. Hour and weekday are the ENTRY instant in
 * each trade's OWN account timezone (`localParts`); session is the
 * fixed-UTC session attribution from `sessions.ts`. Buckets are per
 * currency: money is never summed across currencies (C4). Each bucket
 * carries the min-N badge: fewer than 3 trades = too few, fewer than
 * 30 = low sample.
 */

export const EXPLORER_DIMENSIONS = [
  "hour",
  "weekday",
  "hold",
  "symbol",
  "direction",
  "size",
  "session",
  "strategy",
] as const;
export type ExplorerDimension = (typeof EXPLORER_DIMENSIONS)[number];

export const TOO_FEW_THRESHOLD = 3;

export type SampleBadge = "too_few" | "low_sample" | null;

export function sampleBadge(count: number): SampleBadge {
  if (count < TOO_FEW_THRESHOLD) return "too_few";
  return lowSample(count) ? "low_sample" : null;
}

export interface ExplorerInput {
  trade: Trade;
  timezone: string;
  currency: string;
  strategyLabel: string | null;
}

export interface ExplorerBucket {
  key: string;
  label: string;
  count: number;
  wins: number;
  losses: number;
  netPnl: number;
  winRate: number | null;
  expectancy: number | null;
  profitFactor: number | null;
  badge: SampleBadge;
  tradeIds: string[];
}

export type ExplorerTable = Record<ExplorerDimension, ExplorerBucket[]>;

export interface ExplorerCurrency {
  currency: string;
  dimensions: ExplorerTable;
}

interface BucketId {
  key: string;
  label: string;
  order: number;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const HOLD_BUCKETS: { max: number; label: string }[] = [
  { max: 60, label: "< 1m" },
  { max: 5 * 60, label: "1–5m" },
  { max: 15 * 60, label: "5–15m" },
  { max: 60 * 60, label: "15–60m" },
  { max: 4 * 3600, label: "1–4h" },
  { max: 24 * 3600, label: "4–24h" },
  { max: Number.POSITIVE_INFINITY, label: "> 1d" },
];

export const SIZE_BUCKETS: { max: number; label: string }[] = [
  { max: 1, label: "1" },
  { max: 3, label: "2–3" },
  { max: 10, label: "4–10" },
  { max: 100, label: "11–100" },
  { max: Number.POSITIVE_INFINITY, label: "> 100" },
];

function ranged(
  value: number,
  ranges: { max: number; label: string }[],
  exclusive: boolean,): BucketId {
  const i = ranges.findIndex((r) => (exclusive ? value < r.max : value <= r.max));
  const idx = i === -1 ? ranges.length - 1 : i;
  const label = ranges[idx]?.label ?? "";
  return { key: label, label, order: idx };
}

export function bucketFor(dimension: ExplorerDimension, input: ExplorerInput): BucketId {
  const t = input.trade;
  switch (dimension) {
    case "hour": {
      const h = localParts(t.entryTs, input.timezone).hour;
      const label = `${String(h).padStart(2, "0")}:00`;
      return { key: label, label, order: h };
    }
    case "weekday": {
      const d = localParts(t.entryTs, input.timezone).dayOfWeek;
      const order = (d + 6) % 7;
      return { key: WEEKDAYS[d] ?? String(d), label: WEEKDAYS[d] ?? String(d), order };
    }
    case "hold":
      return ranged(t.durationSecs, HOLD_BUCKETS, true);
    case "size":
      return ranged(t.qty, SIZE_BUCKETS, false);
    case "symbol":
      return { key: t.instrument, label: t.instrument, order: 0 };
    case "direction":
      return t.direction === "long"
        ? { key: "long", label: "Long", order: 0 }
 : { key: "short", label: "Short", order: 1 };
    case "session": {
      const s = sessionForEntry(t.entryTs);
      return { key: s, label: SESSION_LABELS[s], order: SESSION_ORDER.indexOf(s) };
    }
    case "strategy":
      return input.strategyLabel === null
        ? { key: "none", label: "No strategy", order: 1 }
 : { key: input.strategyLabel, label: input.strategyLabel, order: 0 };
  }
}

export function exploreDimension(
  dimension: ExplorerDimension,
  rows: ExplorerInput[],): ExplorerBucket[] {
  const groups = new Map<string, { id: BucketId; trades: Trade[] }>();
  for (const row of rows) {
    const id = bucketFor(dimension, row);
    const g = groups.get(id.key) ?? { id, trades: [] };
    g.trades.push(row.trade);
    groups.set(id.key, g);
  }
  return [...groups.values()]
    .sort((a, b) => a.id.order - b.id.order || (a.id.label < b.id.label ? -1 : 1))
    .map(({ id, trades }) => {
      const s = computeStats(trades);
      return {
        key: id.key,
        label: id.label,
        count: s.count,
        wins: s.wins,
        losses: s.losses,
        netPnl: s.netPnl,
        winRate: s.winRate,
        expectancy: s.expectancyDollars,
        profitFactor:
          s.profitFactor !== null && Number.isFinite(s.profitFactor) ? s.profitFactor : null,
        badge: sampleBadge(s.count),
        tradeIds: trades.map((t) => t.id).sort(),
      };
    });
}

export function buildExplorer(rows: ExplorerInput[]): ExplorerCurrency[] {
  const byCurrency = new Map<string, ExplorerInput[]>();
  for (const row of rows) {
    const arr = byCurrency.get(row.currency) ?? [];
    arr.push(row);
    byCurrency.set(row.currency, arr);
  }
  return [...byCurrency.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([currency, list]) => ({
      currency,
      dimensions: Object.fromEntries(
        EXPLORER_DIMENSIONS.map((d) => [d, exploreDimension(d, list)]),) as ExplorerTable,
    }));
}
