/**
 * Pure import-analysis helpers (SPEC F3): NT8 auto-detection, per-
 * target column guesses with confidence, date-order detection and
 * sample rows — everything the preview and the mapping wizard need,
 * with no DB and no writes.
 */
import {
  ninjaTrader8Mapping,
  autoGuessMapping,
  type Mapping,
} from "./mapping.js";
import { parseCsv, locateTable, parseDate, normalizeSide, normalizeNumber } from "./parser.js";
import { InconsistentDatesError } from "./errors.js";
import { presetTableIn } from "./presets.js";

export interface HeadersAndRows {
  headers: string[];
  rows: Record<string, string>[];
}

/** Parse CSV text into headers + row records, stripping a UTF-8 BOM.
 * A file holding a preset's header row anywhere (preamble lines,
 * several sections) is read at that table; others use detectHeader. */
export function readCsvHeadersAndRows(content: string): HeadersAndRows {
  const cleaned = content.replace(/^\uFEFF/, "");
  const rows = parseCsv(cleaned);
  const located = locateTable(rows, presetTableIn(rows) ?? undefined);
  if (!located) return { headers: [], rows: [] };
  const headers = located.header.map((h) => h.trim());
  const dataRows = located.data;
  return {
    headers,
    rows: dataRows.map((r) => {
      const rec: Record<string, string> = {};
      headers.forEach((h, i) => {
        if (h !== "") rec[h] = r[i] ?? "";
      });
      return rec;
    }),
  };
}

/** Order-insensitive header-set match against the NT8 adapter. */
export function isNt8Headers(headers: string[]): boolean {
  const expected = new Set(
    Object.values(ninjaTrader8Mapping().columns).map((h) => h.trim()),);
  const got = new Set(headers.map((h) => h.trim()));
  if (got.size !== expected.size) return false;
  for (const h of expected) {
    if (!got.has(h)) return false;
  }
  return true;
}

/** NT8 exports US month-first dates by default; a day-first file is
 * detected (or overridden) as a whole. The timezone is the account's
 * (or the user's override). */
export function nt8Mapping(timeZone: string, dayFirst = false): Mapping {
  return {
    ...ninjaTrader8Mapping(),
    dateFormat: { dayFirst },
    timeZone,
  };
}

const HINTS: Record<string, string[]> = {
  ts: ["time", "date", "ts", "timestamp", "datetime", "executed", "fill time"],
  symbol: ["symbol", "ticker", "instrument", "sec", "asset"],
  side: ["side", "action", "type", "b/s", "buy/sell", "direction"],
  qty: ["qty", "size", "shares", "quantity", "contracts", "volume"],
  price: ["price", "fill", "avg", "avg price", "exec price", "fill price"],
  commission: ["commission", "comm", "commissions"],
  fees: ["fees", "fee", "exchange fee"],
  stop_price: ["stop", "stop price", "sl"],
};

function parsesFor(target: string, value: string): boolean {
  const s = value.trim();
  if (s === "") return false;
  switch (target) {
    case "ts":
      // a timestamp "parses" in either day/month order — the wizard
      // asks the user about order afterwards
      return (
        parseDate(s) !== null || parseDate(s, { dayFirst: true }) !== null);
    case "symbol":
      return s !== "";
    case "side":
      return normalizeSide(s) !== null;
    default:
      return (normalizeNumber(s) ?? 0) > 0;
  }
}

export interface ColumnGuess {
  column: string;
  confidence: number;
  basis: "exact" | "partial";
}

/** Per-target guesses with confidence: exact header match ×1.0 or
 * partial ×0.8, times the parse rate over the first 20 non-empty
 * values in that column. */
export function guessColumns(
  headers: string[],
  rows: Record<string, string>[],): Record<string, ColumnGuess | undefined> {
  const guessed = autoGuessMapping(headers).columns;
  const out: Record<string, ColumnGuess | undefined> = {};
  for (const [target, column] of Object.entries(guessed)) {
    if (!column) continue;
    const hints = HINTS[target] ?? [];
    const basis: "exact" | "partial" = hints.includes(
      column.toLowerCase().trim(),)
      ? "exact"
 : "partial";
    const values = rows
      .map((r) => r[column] ?? "")
      .filter((v) => v.trim() !== "")
      .slice(0, 20);
    const ok = values.filter((v) => parsesFor(target, v)).length;
    const rate = values.length === 0 ? 0 : ok / values.length;
    const base = basis === "exact" ? 1.0 : 0.8;
    out[target] = {
      column,
      confidence: Math.round(base * rate * 100) / 100,
      basis,
    };
  }
  return out;
}

export type DateOrder =
  | "dayFirst"
  | "monthFirst"
  | "ambiguous"
  | "inconsistent"
  | "n/a";

/** Detect day/month order from slash-format values: any first part
 * >12 proves day-first, any second part >12 proves month-first, both
 * is INCONSISTENT (a mixed file the user must fix or override),
 * neither is ambiguous, no slash dates is n/a. */
export function detectDateOrder(values: string[]): DateOrder {
  let dayFirst = false;
  let monthFirst = false;
  let sawSlashDate = false;
  for (const raw of values) {
    const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/);
    if (!m) continue;
    sawSlashDate = true;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  if (!sawSlashDate) return "n/a";
  if (dayFirst && monthFirst) return "inconsistent";
  if (dayFirst) return "dayFirst";
  if (monthFirst) return "monthFirst";
  return "ambiguous";
}

/** NT8 date order: month-first by default, whole-file day-first when
 * detected, a clear error on a mixed file, override always wins. */
export function resolveNt8DateOrder(
  values: string[],
  override?: "dayFirst" | "monthFirst",): { detected: DateOrder; applied: "dayFirst" | "monthFirst" } {
  const detected = detectDateOrder(values);
  if (override) return { detected, applied: override };
  if (detected === "inconsistent") {
    throw new InconsistentDatesError(
      "some rows are day-first and others month-first",);
  }
  return { detected, applied: detected === "dayFirst" ? "dayFirst" : "monthFirst" };
}

export function sampleRows(
  rows: Record<string, string>[],
  n = 5,): Record<string, string>[] {
  return rows.slice(0, n);
}
