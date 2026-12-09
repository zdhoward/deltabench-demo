/**
 * DIVE4 §1 — file intake: CSV sniffing/parsing + JSON shape handling.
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
  s = s.replace(/[$\s]/g, "");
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
}

export function parseDate(
  raw: string,
  opts: { dayFirst?: boolean } = {},): DateParseResult | null {
  const s = raw.trim();
  if (s === "") return null;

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

  // YYYY-MM-DD[ HH:mm[:ss]]
  const ymd = s.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/,);
  if (ymd) {
    const [, y, m, d, hh, mm, ss] = ymd;
    return {
      date: new Date(
        Date.UTC(+y!, +m! - 1, +d!, +(hh ?? "0"), +(mm ?? "0"), +(ss ?? "0")),),
      ambiguous: false,
    };
  }

  // US M/D/YYYY or D/M/YYYY — ambiguous unless dayFirst forced or day >12
  const slash = s.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?(?:\s*(AM|am|PM|pm))?$/,);
  if (slash) {
    const a = +slash[1]!;
    const b = +slash[2]!;
    const y = +slash[3]!;
    const hhRaw = +slash[4]!;
    const mm = +(slash[5] ?? "0");
    const ss = +(slash[6] ?? "0");
    const ampm = slash[7]?.toUpperCase();
    let hh = hhRaw;
    if (ampm === "PM" && hh < 12) hh += 12;
    if (ampm === "AM" && hh === 12) hh = 0;
    const dayFirst = opts.dayFirst ?? (b > 12 && a <= 12); // b>12 forces D/M
    const month = dayFirst ? b : a;
    const day = dayFirst ? a : b;
    // impossible dates are rejected, never silently rolled over
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const ambiguous = a <= 12 && b <= 12 && opts.dayFirst === undefined;
    return {
      date: new Date(Date.UTC(y, month - 1, day, hh, mm, ss)),
      ambiguous,
    };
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
