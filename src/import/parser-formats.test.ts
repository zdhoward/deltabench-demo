/**
 * Shared parser capabilities for broker exports: extra date shapes,
 * timezone abbreviations, decorated prices, table location in
 * multi-section files, signed quantities and counted row skips. Every
 * capability has a failing input that returns null / quarantines.
 */
import { describe, expect, it } from "vitest";
import { locateTable, normalizeNumber, parseCsv, parseDate } from "./parser.js";
import { stageImport, type Mapping } from "./mapping.js";

const iso = (raw: string, dayFirst?: boolean) =>
  parseDate(raw, dayFirst === undefined ? {} : { dayFirst })?.date.toISOString() ?? null;

describe("parseDate formats", () => {
  it("reads IBKR yyyyMMdd;HHmmss and yyyyMMdd", () => {
    expect(iso("20250115;093102")).toBe("2025-01-15T09:31:02.000Z");
    expect(iso("20250115")).toBe("2025-01-15T00:00:00.000Z");
    expect(iso("20250230;093102")).toBeNull();
    expect(iso("20251301")).toBeNull();
  });

  it("reads MetaTrader yyyy.MM.dd HH:mm[:ss]", () => {
    expect(iso("2025.01.15 09:31")).toBe("2025-01-15T09:31:00.000Z");
    expect(iso("2025.01.15 09:31:02")).toBe("2025-01-15T09:31:02.000Z");
    expect(iso("2025.02.30 09:31")).toBeNull();
    expect(iso("2025.01-15 09:31")).toBeNull();
  });

  it("reads 2-digit years as 20yy and keeps day/month ambiguity flagged", () => {
    expect(iso("1/15/25 09:31:02")).toBe("2025-01-15T09:31:02.000Z");
    expect(iso("15/01/25", true)).toBe("2025-01-15T00:00:00.000Z");
    expect(parseDate("01/02/25")?.ambiguous).toBe(true);
    expect(iso("1/15/250")).toBeNull();
  });

  it("no longer drops a time after an unknown separator", () => {
    expect(iso("2025-01-15;09:31:02")).toBe("2025-01-15T09:31:02.000Z");
    expect(iso("2025-01-15 09:31:02 junk")).toBeNull();
  });

  it("carries a trailing timezone abbreviation as an explicit zone", () => {
    expect(parseDate("01/15/2025 09:31:02 EST")?.zone).toEqual({ offsetMinutes: -300 });
    expect(parseDate("07/21/2025 2:30:00 PM EDT")?.zone).toEqual({ offsetMinutes: -240 });
    expect(parseDate("01/15/2025 09:31:02 ET")?.zone).toEqual({ timeZone: "America/New_York" });
    expect(parseDate("01/15/2025 09:31:02 PM")?.zone).toBeUndefined();
    expect(parseDate("01/15/2025 09:31:02 XYZ")).toBeNull();
    expect(parseDate("2025-01-15T09:31:02Z EST")).toBeNull();
  });
});

describe("normalizeNumber decorations", () => {
  it("strips a leading @, currency symbols and +", () => {
    expect(normalizeNumber("@42.10")).toBe(42.1);
    expect(normalizeNumber("£12.50")).toBe(12.5);
    expect(normalizeNumber("€7")).toBe(7);
    expect(normalizeNumber("+100")).toBe(100);
    expect(normalizeNumber("@")).toBeNull();
    expect(normalizeNumber("@abc")).toBeNull();
  });
});

describe("locateTable", () => {
  const rows = parseCsv(
    ["Statement for X", "", "A,B", "1,2", "", "Trades", ",T,Sym,Q", ",1,ZZ,1", ",T,Sym,Q", ",2,ZZ,2", "Next", "x,y"].join("\n"),);

  it("finds the header by signature, drops repeated headers and ends at a width change", () => {
    const t = locateTable(rows, { headerContains: ["T", "Sym", "Q"] })!;
    expect(t.header).toEqual(["", "T", "Sym", "Q"]);
    expect(t.data).toEqual([["", "1", "ZZ", "1"], ["", "2", "ZZ", "2"]]);
  });

  it("returns null when the signature is absent; heuristic without a locator", () => {
    expect(locateTable(rows, { headerContains: ["Nope"] })).toBeNull();
    expect(locateTable(parseCsv("h1,h2\n1,2"))?.header).toEqual(["h1", "h2"]);
  });
});

const base = (over: Partial<Mapping> = {}): Mapping => ({
  format: "csv",
  columns: { ts: "Time", symbol: "Sym", side: "Side", qty: "Qty", price: "Price", commission: "Comm" },
  dateFormat: { dayFirst: false },
  timeZone: "America/New_York",
  timezoneOffsetMinutes: 0,
  ...over,
});

const HEAD = "Time,Sym,Side,Qty,Price,Comm";

describe("stageImport options", () => {
  it("derives side from the qty sign and absolute-values it", () => {
    const csv = [HEAD, "2025-01-15 09:31,ZZ,,+3,10,0", "2025-01-15 09:32,ZZ,,-3,11,0", "2025-01-15 09:33,ZZ,,0,11,0"].join("\n");
    const s = stageImport(csv, base({ transforms: { side: "qty-sign" } }), "a");
    expect(s.fills.map((f) => [f.side, f.qty])).toEqual([["buy", 3], ["sell", 3]]);
    expect(s.quarantined[0]!.reasons.join()).toMatch(/qty sign/);
  });

  it("abs qty keeps the side column and quarantines a contradicting sign", () => {
    const csv = [HEAD, "2025-01-15 09:31,ZZ,BUY,5,10,-1", "2025-01-15 09:32,ZZ,SELL,-5,11,-1", "2025-01-15 09:33,ZZ,BUY,-5,11,-1"].join("\n");
    const s = stageImport(csv, base({ transforms: { qty: "abs", commission: "abs" } }), "a");
    expect(s.fills.map((f) => [f.side, f.qty, f.commission])).toEqual([["buy", 5, 1], ["sell", 5, 1]]);
    expect(s.quarantined[0]!.reasons.join()).toMatch(/contradicts/);
  });

  it("an unknown transform quarantines instead of guessing", () => {
    const csv = [HEAD, "2025-01-15 09:31,ZZ,BUY,5,10,0"].join("\n");
    const s = stageImport(csv, base({ transforms: { qty: "double" } }), "a");
    expect(s.validRows).toBe(0);
    expect(s.quarantined[0]!.reasons.join()).toMatch(/unknown transform/);
  });

  it("applies an explicit EST abbreviation over the mapping zone; unknown ones quarantine", () => {
    const csv = [HEAD, "01/15/2025 09:31:02 EST,ZZ,BUY,1,10,0", "01/15/2025 09:31:02 QQT,ZZ,BUY,1,10,0"].join("\n");
    const s = stageImport(csv, base({ timeZone: "Asia/Tokyo" }), "a");
    expect(s.fills[0]!.ts.toISOString()).toBe("2025-01-15T14:31:02.000Z");
    expect(s.quarantined[0]!.reasons.join()).toMatch(/unparseable timestamp/);
  });

  it("counts skipped non-trade rows and leaves them out of the quarantine rate", () => {
    const lines = [`${HEAD},Status`];
    for (let i = 0; i < 9; i++) lines.push("2025-01-15 09:31,ZZ,BUY,1,10,0,Filled");
    lines.push(",ZZ,BUY,1,,0,Cancelled", ",ZZ,DIV,,,0,Filled", "2025-01-15 09:31,ZZ,BUY,1,10,0,Rejected");
    const csv = lines.join("\n");
    const s = stageImport(
      csv,
      base({ skipRows: [{ column: "Status", equals: ["cancelled", "REJECTED"] }, { empty: ["Qty", "Price"] }] }),
      "a",);
    expect(s.skippedRows).toBe(3);
    expect(s.totalRows).toBe(12);
    expect(s.invalidRows).toBe(0);
    expect(s.canCommit).toBe(true);
    const noSkip = stageImport(csv, base(), "a");
    expect(noSkip.skippedRows).toBe(0);
    expect(noSkip.invalidRows).toBe(2);
    expect(noSkip.canCommit).toBe(false);
  });

  it("reads the located table of a multi-section file", () => {
    const csv = ["Report", "A,B", "1,2", HEAD, "2025-01-15 09:31,ZZ,BUY,1,10,0", "Totals,1"].join("\n");
    const s = stageImport(csv, base({ table: { headerContains: ["Time", "Sym", "Qty"] } }), "a");
    expect(s.totalRows).toBe(1);
    expect(s.validRows).toBe(1);
  });
});
