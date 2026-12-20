/**
 * Named import presets (SPEC F3, scorecard CP-01): "where is this file
 * from?" as DATA, not adapters. A preset is a header signature for
 * auto-detection plus a column mapping in the wizard's shape; it feeds
 * the same stageImport path the wizard does. Detection only suggests —
 * the UI asks the user before applying a preset.
 *
 * A preset may also carry staging options (mapping.ts docblock):
 * `transforms` for signed quantities/costs, `table` to find the header
 * in a multi-section file, `skipRows` for non-trade rows. The server
 * applies them only when the submitted columns are exactly the
 * detected preset's (presetForMapping), and records the preset id as
 * the run's source format. Shipped presets are limited to exports
 * whose headers were verified against public documentation.
 */
import type { Mapping } from "./mapping.js";
import { findHeaderRow, type TableLocator } from "./parser.js";

export type PresetTarget =
  | "ts"
  | "symbol"
  | "side"
  | "qty"
  | "price"
  | "commission"
  | "fees"
  | "stop_price";

export interface ImportPreset {
  id: string;
  name: string;
  source: string;
  signature: readonly string[];
  columns: Readonly<Partial<Record<PresetTarget, string>>>;
  dayFirst: boolean;
  transforms?: Readonly<Record<string, string>>;
  table?: { headerContains: readonly string[] };
  skipRows?: readonly { empty?: readonly string[]; column?: string; equals?: readonly string[] }[];
}

export const IMPORT_PRESETS: readonly ImportPreset[] = [
  {
    id: "tradovate-orders",
    name: "Tradovate (Orders export)",
    source: "Tradovate › Orders › Export CSV",
    signature: ["B/S", "Contract", "avgPrice", "filledQty", "Fill Time"],
    columns: {
      ts: "Fill Time",
      symbol: "Contract",
      side: "B/S",
      qty: "filledQty",
      price: "avgPrice",
    },
    dayFirst: false,
    skipRows: [{ empty: ["avgPrice"] }],
  },
  {
    id: "schwab-transactions",
    name: "Charles Schwab (Transactions export)",
    source: "Schwab › History › Transactions › Export",
    signature: ["Date", "Action", "Symbol", "Description", "Quantity", "Price", "Fees & Comm", "Amount"],
    columns: {
      ts: "Date",
      symbol: "Symbol",
      side: "Action",
      qty: "Quantity",
      price: "Price",
      commission: "Fees & Comm",
    },
    dayFirst: false,
    skipRows: [{ empty: ["Quantity", "Price"] }],
  },
  {
    id: "ibkr-flex-trades",
    name: "Interactive Brokers (Flex Query trades, CSV)",
    source: "IBKR Portal › Performance & Reports › Flex Queries › Trades section, CSV",
    signature: ["Symbol", "DateTime", "Quantity", "TradePrice", "IBCommission", "Buy/Sell"],
    columns: {
      ts: "DateTime",
      symbol: "Symbol",
      side: "Buy/Sell",
      qty: "Quantity",
      price: "TradePrice",
      commission: "IBCommission",
    },
    dayFirst: false,
    transforms: { qty: "abs", commission: "abs" },
    table: { headerContains: ["Symbol", "DateTime", "Quantity", "TradePrice", "IBCommission", "Buy/Sell"] },
  },
  {
    id: "thinkorswim-trade-history",
    name: "thinkorswim (Account Statement, Trade History)",
    source: "thinkorswim › Monitor › Account Statement › Export to File",
    signature: ["Exec Time", "Spread", "Side", "Qty", "Symbol", "Price", "Net Price"],
    columns: {
      ts: "Exec Time",
      symbol: "Symbol",
      side: "Side",
      qty: "Qty",
      price: "Price",
    },
    dayFirst: false,
    transforms: { qty: "abs" },
    table: { headerContains: ["Exec Time", "Spread", "Side", "Qty", "Symbol", "Price", "Net Price"] },
  },
  {
    id: "webull-orders",
    name: "Webull (Orders Records)",
    source: "Webull › Orders › Export (Webull_Orders_Records.csv)",
    signature: ["Symbol", "Side", "Filled", "Avg Price", "Filled Time"],
    columns: {
      ts: "Filled Time",
      symbol: "Symbol",
      side: "Side",
      qty: "Filled",
      price: "Avg Price",
    },
    dayFirst: false,
    skipRows: [{ empty: ["Avg Price"] }, { empty: ["Filled Time"] }],
  },
];

const norm = (h: string) => h.trim().toLowerCase();

/** The table locator of the first preset whose header row appears in
 * the parsed rows (used to read multi-section files before mapping). */
export function presetTableIn(rows: string[][]): TableLocator | null {
  for (const p of IMPORT_PRESETS) {
    if (p.table && findHeaderRow(rows, p.table) >= 0) return p.table;
  }
  return null;
}

/** The detected preset when the submitted columns are exactly its
 * columns (the user applied it unchanged); otherwise null. */
export function presetForMapping(
  headers: readonly string[],
  columns: Readonly<Record<string, string | undefined>>,): ImportPreset | null {
  const preset = detectPreset(headers);
  if (!preset) return null;
  const a = Object.entries(preset.columns).filter(([, v]) => v);
  const b = Object.entries(columns).filter(([, v]) => v);
  if (a.length !== b.length) return null;
  return a.every(([k, v]) => columns[k] === v) ? preset : null;
}

/** The preset whose whole signature appears in the headers (order-
 * insensitive); the longest signature wins a tie; null when none fits. */
export function detectPreset(headers: readonly string[]): ImportPreset | null {
  const got = new Set(headers.map(norm));
  const hits = IMPORT_PRESETS.filter((p) => p.signature.every((h) => got.has(norm(h))));
  hits.sort((a, b) => b.signature.length - a.signature.length);
  return hits[0] ?? null;
}

export function presetById(id: string): ImportPreset | null {
  return IMPORT_PRESETS.find((p) => p.id === id) ?? null;
}

/** The wizard-shaped mapping a preset stands for. */
export function presetWizardMapping(
  preset: ImportPreset,
  timeZone: string,): { columns: Record<string, string>; dayFirst: boolean; timeZone: string } {
  return { columns: { ...preset.columns }, dayFirst: preset.dayFirst, timeZone };
}

/** The staging Mapping, identical to what the server builds from the
 * wizard mapping (src/repo/imports.ts toMapping). */
export function presetMapping(preset: ImportPreset, timeZone: string): Mapping {
  return withPresetOptions(
    {
      format: "csv",
      columns: { ...preset.columns },
      dateFormat: { dayFirst: preset.dayFirst },
      timeZone,
      timezoneOffsetMinutes: 0,
    },
    preset,);
}

/** A mapping with the preset's staging options layered on. */
export function withPresetOptions(mapping: Mapping, preset: ImportPreset): Mapping {
  return {
    ...mapping,
    ...(preset.transforms ? { transforms: { ...preset.transforms } } : {}),
    ...(preset.table ? { table: { headerContains: [...preset.table.headerContains] } } : {}),
    ...(preset.skipRows
      ? {
          skipRows: preset.skipRows.map((r) => ({
            ...(r.empty ? { empty: [...r.empty] } : {}),
            ...(r.column !== undefined ? { column: r.column } : {}),
            ...(r.equals ? { equals: [...r.equals] } : {}),
          })),
        }
 : {}),
  };
}
