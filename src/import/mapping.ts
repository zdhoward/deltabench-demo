import { z } from "zod";
import type { Fill } from "../domain/types.js";
import { canonicalSymbol } from "../domain/instruments.js";
import {
  parseCsv,
  parseJson,
  locateTable,
  normalizeNumber,
  parseDate,
  normalizeSide,
} from "./parser.js";
import { zonedWallTimeToUtc } from "./zone.js";

/**
 * DIVE4 §2 — mapping + staged import.
 * Targets, transforms, auto-guess, staging with quarantine, dedup keys,
 * profile header-signature matching.
 *
 * Transforms (target -> spec): qty "abs" reads a signed quantity, stores
 * its absolute value and quarantines a row whose sign contradicts its
 * side; side "qty-sign" derives the side from the quantity's sign
 * (negative = sell) for platforms with no side column; commission/fees
 * "abs" store magnitudes of costs written as negatives. An unknown spec
 * quarantines the row. `table` locates the header and section in a
 * multi-section file (parser locateTable). `skipRows` drops non-trade
 * rows (a rule matches when every `empty` column is blank, or when
 * `column` equals one of `equals`, case-insensitive); skipped rows are
 * COUNTED in skippedRows, never silently lost, and are excluded from
 * the quarantine-rate denominator.
 */

export const MappingSchema = z.object({
  format: z.enum(["csv", "json"]),
  columns: z.record(z.string()), // target -> source column/path
  transforms: z.record(z.string()).optional(), // target -> transform spec
  statics: z.record(z.string()).optional(), // target -> literal
  dateFormat: z.object({ dayFirst: z.boolean() }).optional(),
  timezoneOffsetMinutes: z.number().int().default(0),
  timeZone: z.string().optional(), // IANA zone for naive timestamps
  table: z.object({ headerContains: z.array(z.string()).min(1) }).optional(),
  skipRows: z
    .array(
      z.object({
        empty: z.array(z.string()).optional(),
        column: z.string().optional(),
        equals: z.array(z.string()).optional(),
      }),)
    .optional(),
});
export type Mapping = z.infer<typeof MappingSchema>;

/** Import engine version (MPD §4 receipt: parser/importer version).
 * Bump when staging semantics change so historical runs stay
 * explainable. Stamped on every import run at commit (slice-003). */
export const IMPORT_ENGINE_VERSION = "1.0.0";

export const REQUIRED_TARGETS = ["ts", "symbol", "side", "qty", "price"] as const;
const OPTIONAL_TARGETS = [
  "commission",
  "fees",
  "stop_price",
  "mfe",
  "mae",
  "strategy",
  "notes",
] as const;

export interface StagedRow {
  valid: boolean;
  errors: string[];
  fill: Omit<Fill, "id" | "seq"> | null;
  raw: Record<string, unknown>;
}

export interface StagedImport {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  /** non-trade rows removed by mapping.skipRows (counted, never silent) */
  skippedRows: number;
  quarantined: { rowIndex: number; reasons: string[]; raw: Record<string, unknown> }[];
  fills: Omit<Fill, "id" | "seq">[];
  /** DIVE4: proceed if >=1 valid and error rate <=10%; else mapping likely wrong */
  canCommit: boolean;
  dateRange: { min: Date | null; max: Date | null };
  symbols: string[];
}

// Row dedup keys live in ./dedup.ts (DECISIONS §5 as amended
// 2026-09-30: content + occurrence, never file position).

/** DIVE4 §2 auto-guess: header-name heuristics + value-pattern validation. */
const HEADER_HINTS: Record<string, string[]> = {
  ts: ["time", "date", "ts", "timestamp", "datetime", "executed", "fill time"],
  symbol: ["symbol", "ticker", "instrument", "sec", "asset"],
  side: ["side", "action", "type", "b/s", "buy/sell", "direction"],
  qty: ["qty", "size", "shares", "quantity", "contracts", "volume"],
  price: ["price", "fill", "avg", "avg price", "exec price", "fill price"],
  commission: ["commission", "comm", "commissions"],
  fees: ["fees", "fee", "exchange fee"],
  stop_price: ["stop", "stop price", "sl"],
  mfe: ["mfe", "max favorable", "max fav excursion", "favorable excursion"],
  mae: ["mae", "max adverse", "max adv excursion", "adverse excursion"],
  strategy: ["strategy", "setup", "playbook"],
  notes: ["notes", "note", "comment", "comments"],
};

export function autoGuessMapping(headers: string[]): Mapping {
  const columns: Record<string, string> = {};
  const used = new Set<string>();
  for (const target of [...REQUIRED_TARGETS, ...OPTIONAL_TARGETS]) {
    const hints = HEADER_HINTS[target] ?? [];
    const match = headers.find(
      (h) =>
        !used.has(h) &&
        hints.some((hint) => h.toLowerCase().trim() === hint),) ?? headers.find(
      (h) =>
        !used.has(h) &&
        hints.some((hint) => h.toLowerCase().includes(hint)),);
    if (match) {
      columns[target] = match;
      used.add(match);
    }
  }
  return {
    format: "csv",
    columns,
    timezoneOffsetMinutes: 0,
  };
}

/** Header signature for profile auto-matching (DIVE4 §3). */
export function headerSignature(headers: string[]): string {
  return headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, "")).join("|");
}

function getCell(row: Record<string, unknown>, source: string): unknown {
  if (source in row) return row[source];
  // dot-notation for nested JSON
  return source.split(".").reduce<unknown>((acc, k) => {
    if (acc && typeof acc === "object" && k in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[k];
    }
    return undefined;
  }, row);
}

export function stageImport(
  content: string,
  mapping: Mapping,
  accountId: string,): StagedImport {
  const allRows: Record<string, unknown>[] =
    mapping.format === "csv"
      ? csvToRecords(content, mapping.table)
 : parseJson(content);
  const rows = allRows.filter((row) => !isSkipped(row, mapping.skipRows));
  const skippedRows = allRows.length - rows.length;

  const staged: StagedRow[] = rows.map((row) => stageRow(row, mapping, accountId));
  const valid = staged.filter((s) => s.valid && s.fill !== null);
  const quarantined = staged
    .map((s, i) => ({
      rowIndex: i + 1,
      reasons: s.errors,
      raw: rows[i]!,
    }))
    .filter((q) => q.reasons.length > 0);

  const fills = valid.map((s) => s.fill!);
  const times = fills.map((f) => f.ts.getTime());
  const symbols = [...new Set(fills.map((f) => canonicalSymbol(f.instrument)))];
  const invalidRows = quarantined.length;

  return {
    totalRows: allRows.length,
    validRows: valid.length,
    invalidRows,
    skippedRows,
    quarantined,
    fills,
    canCommit: valid.length > 0 && invalidRows / Math.max(rows.length, 1) <= 0.1,
    dateRange: {
      min: times.length ? new Date(Math.min(...times)) : null,
      max: times.length ? new Date(Math.max(...times)) : null,
    },
    symbols,
  };
}

function isSkipped(
  row: Record<string, unknown>,
  rules: Mapping["skipRows"],): boolean {
  if (!rules) return false;
  const cell = (c: string) => String(getCell(row, c) ?? "").trim();
  return rules.some((rule) => {
    const emptyOk = rule.empty ? rule.empty.every((c) => cell(c) === "") : true;
    const equalsOk =
      rule.column !== undefined && rule.equals
        ? rule.equals.some((v) => v.trim().toLowerCase() === cell(rule.column!).toLowerCase())
 : true;
    return (rule.empty !== undefined || rule.equals !== undefined) && emptyOk && equalsOk;
  });
}

function csvToRecords(
  content: string,
  table?: Mapping["table"],): Record<string, unknown>[] {
  const located = locateTable(parseCsv(content.replace(/^\uFEFF/, "")), table);
  if (!located) return [];
  const headers = located.header;
  return located.data.map((r) => {
    const rec: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      if (h !== "") rec[h] = r[i] ?? "";
    });
    return rec;
  });
}

function stageRow(
  row: Record<string, unknown>,
  mapping: Mapping,
  accountId: string,): StagedRow {
  const errors: string[] = [];
  const spec: Record<string, string> = { ...mapping.columns, ...mapping.statics };

  const tsRaw = String(getCell(row, spec["ts"] ?? "") ?? "");
  const dateParsed = parseDate(tsRaw, mapping.dateFormat);
  if (!dateParsed) errors.push(`unparseable timestamp: "${tsRaw}"`);

  const symbolRaw = String(getCell(row, spec["symbol"] ?? "") ?? "").trim();
  if (!symbolRaw) errors.push("missing symbol");

  const tf = mapping.transforms ?? {};
  for (const [target, t] of Object.entries(tf)) {
    const known =
      (target === "qty" && t === "abs") ||
      (target === "side" && t === "qty-sign") ||
      ((target === "commission" || target === "fees") && t === "abs");
    if (!known) errors.push(`unknown transform: ${target}="${t}"`);
  }

  const qtyRaw = String(getCell(row, spec["qty"] ?? "") ?? "");
  const signedQty = normalizeNumber(qtyRaw);
  const sideRaw = String(getCell(row, spec["side"] ?? "") ?? "");
  let side: "buy" | "sell" | null;
  if (tf["side"] === "qty-sign") {
    side = signedQty === null || signedQty === 0 ? null : signedQty < 0 ? "sell" : "buy";
    if (!side) errors.push(`no side from qty sign: "${qtyRaw}"`);
  } else {
    side = normalizeSide(sideRaw);
    if (!side) errors.push(`unknown side: "${sideRaw}"`);
  }

  const signedInput = tf["qty"] === "abs" || tf["side"] === "qty-sign";
  const qty = signedInput && signedQty !== null ? Math.abs(signedQty) : signedQty;
  if (qty === null || qty <= 0) errors.push(`invalid qty: "${qtyRaw}"`);
  if (
    tf["qty"] === "abs" &&
    tf["side"] !== "qty-sign" &&
    side &&
    signedQty !== null &&
    signedQty !== 0 &&
    (signedQty < 0) !== (side === "sell")) {
    errors.push(`qty sign contradicts side: "${qtyRaw}" ${side}`);
  }

  const price = normalizeNumber(String(getCell(row, spec["price"] ?? "") ?? ""));
  if (price === null || price <= 0) errors.push(`invalid price: "${getCell(row, spec["price"] ?? "") ?? ""}"`);

  const commissionRaw = spec["commission"]
    ? (normalizeNumber(String(getCell(row, spec["commission"]) ?? "0")) ?? 0)
 : 0;
  const feesRaw = spec["fees"]
    ? (normalizeNumber(String(getCell(row, spec["fees"]) ?? "0")) ?? 0)
 : 0;
  const commission = tf["commission"] === "abs" ? Math.abs(commissionRaw) : commissionRaw;
  const fees = tf["fees"] === "abs" ? Math.abs(feesRaw) : feesRaw;
  const stopRaw = spec["stop_price"]
    ? normalizeNumber(String(getCell(row, spec["stop_price"]) ?? ""))
 : null;
  // Optional excursions (v0.2-005): an empty or unparseable cell in a
  // mapped column is NOT RECORDED for that fill (undefined) — the
  // same lenient contract as stop_price. A recorded value is stored
  // verbatim; the trade aggregates at derivation. Never zero-filled.
  const mfe = spec["mfe"]
    ? normalizeNumber(String(getCell(row, spec["mfe"]) ?? ""))
 : null;
  const mae = spec["mae"]
    ? normalizeNumber(String(getCell(row, spec["mae"]) ?? ""))
 : null;

  if (errors.length > 0) return { valid: false, errors, fill: null, raw: row };

  // zone-aware naive timestamps: with mapping.timeZone set and no
  // explicit offset in the raw value, the parsed wall time is read in
  // that IANA zone (DST-correct). The legacy timezoneOffsetMinutes
  // path is untouched, so existing callers stay byte-identical.
  const hasExplicitOffset = /(?:[Zz]|[+-]\d{2}:?\d{2})$/.test(tsRaw.trim());
  let ts: Date;
  const zone = dateParsed!.zone;
  if (zone && "timeZone" in zone) {
    ts = zonedWallTimeToUtc(dateParsed!.date, zone.timeZone);
  } else if (zone) {
    ts = new Date(dateParsed!.date.getTime() - zone.offsetMinutes * 60_000);
  } else if (mapping.timeZone && !hasExplicitOffset) {
    ts = zonedWallTimeToUtc(dateParsed!.date, mapping.timeZone);
  } else if (mapping.timeZone && hasExplicitOffset) {
    ts = dateParsed!.date;
  } else {
    ts = new Date(
      dateParsed!.date.getTime() - mapping.timezoneOffsetMinutes * 60_000,);
  }
  const fill: Omit<Fill, "id" | "seq"> = {
    accountId,
    instrument: canonicalSymbol(symbolRaw),
    ts,
    side: side!,
    qty: qty!,
    price: price!,
    commission,
    fees,
    stopPrice: stopRaw !== null && stopRaw > 0 ? stopRaw : undefined,
    mfe: mfe !== null && mfe > 0 ? mfe : undefined,
    mae: mae !== null && mae > 0 ? mae : undefined,
    strategyId: null,
    strategyVersionId: null,
    source: "import",
  };
  return { valid: true, errors: [], fill, raw: row };
}

/** DIVE4 §3 prebuilt adapter: NinjaTrader 8 Trade export. */
export function ninjaTrader8Mapping(): Mapping {
  return {
    format: "csv",
    columns: {
      ts: "Time",
      symbol: "Instrument",
      side: "Action",
      qty: "Quantity",
      price: "Price",
      commission: "Commission",
    },
    timezoneOffsetMinutes: 0,
  };
}
