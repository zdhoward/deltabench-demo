/**
 * DIVE4 §1 — file intake: CSV sniffing/parsing + JSON shape handling.
 *
 * Dates (parseDate): ISO with Z/offset, epoch s/ms, yyyy-MM-dd,
 * yyyyMMdd[;HHmmss] (IBKR Flex), yyyy.MM.dd HH:mm[:ss] (MetaTrader),
 * M/D/Y or D/M/Y with a 4- or 2-digit year (a 2-digit year is always
 * 20yy — it sits last, so it can never be read as a day or month).
 * Impossible calendar dates (Feb 30, month 13) return null; nothing is
 * rolled over. A trailing timezone abbreviation is EXPLICIT source
 * data and overrides the account timezone: fixed-offset abbreviations
 * (EST/EDT/CST/CDT/MST/MDT/PST/PDT/UTC/GMT) apply that offset as
 * written, even if it contradicts the season; the zone abbreviations
 * ET/CT read the wall time in America/New_York / America/Chicago. Any
 * other trailing letters make the value unparseable (null), so the row
 * is quarantined — never guessed.
 *
 * Tables (locateTable): a file may carry preamble lines and several
 * sections. With a locator, the header is the first row holding every
 * signature cell; the table ends at the first row whose width differs
 * from the header's (the next section title or header); repeats of the
 * header row inside the table are dropped. Without a locator the
 * DIVE4 heuristic (detectHeader) applies to the whole file.
 */

export function sniffDelimiter(content: string): "," | ";" | "\t" {
  const sample = content.split(/\r?\n/).slice(0, 20).join("\n");
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let inQuotes = false;
  for (const ch of sample) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch in counts) counts[ch]!++;
  }
  return (Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ",") as
    | ","
    | ";"
    | "\t";
}

/** RFC4180-ish CSV parse honoring quotes; handles \r\n. */
export function parseCsv(content: string, delimiter?: string): string[][] {
  const delim = delimiter ?? sniffDelimiter(content);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delim) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

/** Detect header row: first row with >=80% non-numeric cells (DIVE4 §1). */
export function detectHeader(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const row = rows[i]!;
    const nonNumeric = row.filter((c) => c !== "" && isNaN(Number(c))).length;
    if (row.length > 0 && nonNumeric / row.length >= 0.8) return i;
  }
  return 0;
}

export interface TableLocator {
  headerContains: readonly string[];
}

const normCell = (c: string) => c.trim().toLowerCase();

/** The header row holding every signature cell, or -1. */
export function findHeaderRow(rows: string[][], locator: TableLocator): number {
  const want = locator.headerContains.map(normCell);
  return rows.findIndex((r) => {
    const got = new Set(r.map(normCell));
    return want.every((w) => got.has(w));
  });
}

/** Header + data rows of one table (see module docblock). */
export function locateTable(
  rows: string[][],
  locator?: TableLocator,): { header: string[]; data: string[][] } | null {
  if (rows.length === 0) return null;
  if (!locator) {
    const idx = detectHeader(rows);
    return { header: rows[idx]!, data: rows.slice(idx + 1) };
  }
  const idx = findHeaderRow(rows, locator);
  if (idx < 0) return null;
  const header = rows[idx]!;
  const key = header.map(normCell).join("\u0000");
  const data: string[][] = [];
  for (const r of rows.slice(idx + 1)) {
    if (r.length !== header.length) break;
    if (r.map(normCell).join("\u0000") === key) continue;
    data.push(r);
  }
  return { header, data };
}

/** JSON intake: array-of-objects or single root key containing array (DIVE4 §1). */
export function parseJson(content: string): Record<string, unknown>[] {
  const parsed: unknown = JSON.parse(content);
  if (Array.isArray(parsed)) {
    return parsed.filter((x) => typeof x === "object" && x !== null) as Record<
      string,
      unknown
    >[];
  }
  if (typeof parsed === "object" && parsed !== null) {
    for (const v of Object.values(parsed)) {
      if (Array.isArray(v)) {
        return v.filter(
          (x) => typeof x === "object" && x !== null,) as Record<string, unknown>[];
      }
    }
    return [parsed as Record<string, unknown>];
  }
  throw new Error("Unsupported JSON shape: expected array of objects");
}

/** DIVE4 §1 numeric normalization: $, commas, parentheses → negative. */
export function normalizeNumber(raw: string): number | null {
  let s = raw.trim();
  if (s === "" || s === "-" || s.toLowerCase() === "n/a" || s.toLowerCase() === "null") return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/^@/, "").replace(/[$€£¥\s]/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  if (s === "") return null;
  if (s.startsWith("-")) {
    negative = true;
    s = s.slice(1);
  }
  s = s.replace(/,/g, "");
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

/**
 * DIVE4 §1 date parsing try-list. Ambiguous formats are flagged by the
 * wizard, never silent-guessed — parseDate returns {date, ambiguous}.
 */
export interface DateParseResult {
  date: Date;
  ambiguous: boolean; // e.g. D/M vs M/D confusion possible
  zone?: { offsetMinutes: number } | { timeZone: string };
}

const ZONE_ABBREVIATIONS: Record<string, { offsetMinutes: number } | { timeZone: string }> = {
  UTC: { offsetMinutes: 0 },
  GMT: { offsetMinutes: 0 },
  EST: { offsetMinutes: -300 },
  EDT: { offsetMinutes: -240 },
  CST: { offsetMinutes: -360 },
  CDT: { offsetMinutes: -300 },
  MST: { offsetMinutes: -420 },
  MDT: { offsetMinutes: -360 },
  PST: { offsetMinutes: -480 },
  PDT: { offsetMinutes: -420 },
  ET: { timeZone: "America/New_York" },
  CT: { timeZone: "America/Chicago" },
};

function utcDate(y: number, mo: number, d: number, hh: number, mm: number, ss: number): Date | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mm > 59 || ss > 59) return null;
  const date = new Date(Date.UTC(y, mo - 1, d, hh, mm, ss));
  return date.getUTCDate() === d && date.getUTCMonth() === mo - 1 ? date : null;
}

export function parseDate(
  raw: string,
  opts: { dayFirst?: boolean } = {},): DateParseResult | null {
  const s = raw.trim();
  if (s === "") return null;
  const abbr = s.match(/^(.*(?:\d|[AaPp][Mm]))\s+([A-Za-z]{2,4})$/);
  if (abbr && !/^(AM|PM)$/i.test(abbr[2]!)) {
    const zone = ZONE_ABBREVIATIONS[abbr[2]!.toUpperCase()];
    if (!zone || /(?:Z|[+-]\d{2}:?\d{2})$/i.test(abbr[1]!)) return null;
    const inner = parseDate(abbr[1]!, opts);
    if (!inner || inner.zone) return null;
    return { ...inner, zone };
  }

  // Unix epoch s/ms by magnitude (DIVE4)
  if (/^\d{10}$/.test(s)) return { date: new Date(Number(s) * 1000), ambiguous: false };
  if (/^\d{13}$/.test(s)) return { date: new Date(Number(s)), ambiguous: false };

  // ISO 8601 with explicit timezone indicator (Z or ±HH:MM)
  const iso = s.replace(" ", "T");
  if (/T\d{2}:\d{2}/.test(iso) && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso)) {
    const tIso = Date.parse(iso);
    if (!Number.isNaN(tIso)) {
      return { date: new Date(tIso), ambiguous: false };
    }
  }

  // YYYY-MM-DD[ HH:mm[:ss]] and MetaTrader YYYY.MM.DD HH:mm[:ss]
  const ymd = s.match(
    /^(\d{4})([-.])(\d{2})\2(\d{2})(?:[ T;,](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/,);
  if (ymd) {
    const [, y, , m, d, hh, mm, ss] = ymd;
    const date = utcDate(+y!, +m!, +d!, +(hh ?? "0"), +(mm ?? "0"), +(ss ?? "0"));
    return date ? { date, ambiguous: false } : null;
  }

  // IBKR Flex yyyyMMdd[;HHmmss]
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})(?:[;, ](\d{2}):?(\d{2}):?(\d{2}))?$/);
  if (compact) {
    const [, y, m, d, hh, mm, ss] = compact;
    const date = utcDate(+y!, +m!, +d!, +(hh ?? "0"), +(mm ?? "0"), +(ss ?? "0"));
    return date ? { date, ambiguous: false } : null;
  }

  // US M/D/YYYY or D/M/YYYY — ambiguous unless dayFirst forced or day >12
  const slash = s.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?:,?[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?(?:\s*(AM|am|PM|pm))?$/,);
  if (slash) {
    const a = +slash[1]!;
    const b = +slash[2]!;
    const y = slash[3]!.length === 2 ? 2000 + +slash[3]! : +slash[3]!;
    const hhRaw = +(slash[4] ?? "0");
    const mm = +(slash[5] ?? "0");
    const ss = +(slash[6] ?? "0");
    const ampm = slash[7]?.toUpperCase();
    let hh = hhRaw;
    if (ampm === "PM" && hh < 12) hh += 12;
    if (ampm === "AM" && hh === 12) hh = 0;
    const dayFirst = opts.dayFirst ?? false;
    const month = dayFirst ? b : a;
    const day = dayFirst ? a : b;
    // impossible dates are rejected, never silently rolled over
    if (hhRaw > 23 || (ampm && (hhRaw < 1 || hhRaw > 12))) return null;
    const date = utcDate(y, month, day, hh, mm, ss);
    if (!date) return null;
    const ambiguous = a <= 12 && b <= 12 && opts.dayFirst === undefined;
    return { date, ambiguous };
  }

  return null;
}

/** DIVE4 §2 side normalization map. */
const SIDE_MAP: Record<string, "buy" | "sell"> = Object.fromEntries(
  Object.entries({
    BUY: "buy", B: "buy", LONG: "buy", "1": "buy",
    "BUY TO OPEN": "buy", BTO: "buy", "BUY TO COVER": "buy", BTC_: "buy",
    SELL: "sell", S: "sell", SHORT: "sell", "-1": "sell",
    "SELL TO CLOSE": "sell", STC: "sell", "SELL SHORT": "sell", "SELL TO OPEN": "sell", STO: "sell",
  }) as [string, "buy" | "sell"][],);

export function normalizeSide(raw: string): "buy" | "sell" | null {
  return SIDE_MAP[raw.trim().toUpperCase()] ?? null;
}
