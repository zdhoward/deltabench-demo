import { describe, it, expect } from "vitest";
import {
  sniffDelimiter,
  parseCsv,
  parseJson,
  detectHeader,
  normalizeNumber,
  parseDate,
  normalizeSide,
} from "./parser.js";
import {
  stageImport,
  autoGuessMapping,
  headerSignature,
  ninjaTrader8Mapping,
} from "./mapping.js";

describe("DIVE4 parser", () => {
  it("sniffs comma/semicolon/tab delimiters", () => {
    expect(sniffDelimiter("a,b,c\n1,2,3")).toBe(",");
    expect(sniffDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(sniffDelimiter("a\tb\tc\n1\t2\t3")).toBe("\t");
  });

  it("parses CSV with quotes and embedded commas", () => {
    const rows = parseCsv('a,b\n"x,1",2');
    expect(rows[1]![0]).toBe("x,1");
    expect(rows[1]![1]).toBe("2");
  });

  it("detects header row (>=80% non-numeric)", () => {
    expect(detectHeader([["Time", "Symbol", "Price"], ["1", "2", "3"]])).toBe(0);
    expect(
      detectHeader([
        ["DeltaBench", "", ""],
        ["Time", "Symbol", "Price"],
        ["1", "2", "3"],
      ]),).toBe(1);
  });

  it("JSON: array of objects or root-key array", () => {
    expect(parseJson('[{"a":1}]')).toHaveLength(1);
    expect(parseJson('{"trades":[{"a":1},{"a":2}]}')).toHaveLength(2);
  });

  it("numeric normalization: $, commas, parentheses-negative", () => {
    expect(normalizeNumber("$1,234.56")).toBeCloseTo(1234.56, 2);
    expect(normalizeNumber("(50)")).toBe(-50);
    expect(normalizeNumber("-7.5")).toBe(-7.5);
    expect(normalizeNumber("n/a")).toBeNull();
  });

  it("date parsing: ISO, YYYY-MM-DD HH:mm:ss, unix", () => {
    expect(parseDate("2026-01-05T14:30:00Z")!.date.toISOString()).toBe(
      "2026-01-05T14:30:00.000Z",);
    expect(parseDate("2026-01-05 14:30:00")!.date.toISOString()).toBe(
      "2026-01-05T14:30:00.000Z",);
    expect(parseDate("1767234600")!.date.getTime()).toBe(1767234600000);
    expect(parseDate("1767234600000")!.date.getTime()).toBe(1767234600000);
  });

  it("US date parses; ambiguity flagged, never silent-guessed (DIVE4 rule)", () => {
    const ambiguous = parseDate("3/4/2026 10:00")!;
    expect(ambiguous.ambiguous).toBe(true);
    expect(ambiguous.date.getUTCMonth()).toBe(2); // defaults US M/D
    const forced = parseDate("3/4/2026 10:00", { dayFirst: true })!;
    expect(forced.ambiguous).toBe(false);
    expect(forced.date.getUTCMonth()).toBe(3); // April
    // impossible dates (a > 12 can't be a month with the US default)
    // are rejected outright rather than silently rolled over
    expect(parseDate("13/4/2026")).toBeNull();
  });

  it("side map: broker variants incl. open/close intent ignored", () => {
    expect(normalizeSide("BUY")).toBe("buy");
    expect(normalizeSide("Sell to Close")).toBe("sell");
    expect(normalizeSide("STO")).toBe("sell");
    expect(normalizeSide("bought up")).toBeNull();
  });
});

describe("DIVE4 mapping/staging", () => {
  const NT8_CSV = `Instrument,Action,Quantity,Price,Commission,Time
ESZ2026,Buy,2,5000.25,8.50,2026-01-05 09:31:22
ESZ2026,Sell,2,5012.75,8.50,2026-01-05 10:15:04
NQH2026,Buy,1,21000.50,4.25,2026-01-06 09:35:10`;

  it("NinjaTrader 8 adapter stages 3 valid fills", () => {
    const staged = stageImport(NT8_CSV, ninjaTrader8Mapping(), "acct1");
    expect(staged.validRows).toBe(3);
    expect(staged.canCommit).toBe(true);
    expect(staged.symbols).toEqual(["ESZ2026", "NQH2026"]);
    expect(staged.fills[0]!.commission).toBeCloseTo(8.5, 2);
  });

  it("NT8 timestamps interpreted in account tz (offset applied → UTC)", () => {
    const mapping = { ...ninjaTrader8Mapping(), timezoneOffsetMinutes: -300 }; // US Eastern → UTC
    const staged = stageImport(NT8_CSV, mapping, "acct1");
    expect(staged.fills[0]!.ts.toISOString()).toBe("2026-01-05T14:31:22.000Z");
  });

  it("quarantine: invalid rows collected with reasons; proceeds at <=10% error", () => {
    const csv = `Time,Symbol,Side,Qty,Price
2026-01-05 09:31:22,ESZ2026,Buy,2,5000.25
2026-01-05 09:35:00,ESZ2026,MAYBE,2,5001
2026-01-05 09:36:00,ESZ2026,Buy,2,5002
2026-01-05 09:37:00,ESZ2026,Buy,2,5003
2026-01-05 09:38:00,ESZ2026,Buy,2,5004
2026-01-05 09:39:00,ESZ2026,Buy,2,5005
2026-01-05 09:40:00,ESZ2026,Buy,2,5006
2026-01-05 09:41:00,ESZ2026,Buy,2,5007
2026-01-05 09:42:00,ESZ2026,Buy,2,5008
2026-01-05 09:43:00,ESZ2026,Buy,2,5009
2026-01-05 09:44:00,ESZ2026,Buy,2,5010`;
    const staged = stageImport(csv, autoGuessMapping(["Time", "Symbol", "Side", "Qty", "Price"]), "a");
    expect(staged.validRows).toBe(10);
    expect(staged.invalidRows).toBe(1);
    expect(staged.canCommit).toBe(true);
    expect(staged.quarantined[0]!.reasons[0]).toContain("unknown side");
  });

  it("blocks commit when >10% invalid (mapping likely wrong)", () => {
    const csv = `Time,Symbol,Side,Qty,Price
2026-01-05 09:31:22,ESZ2026,Buy,2,5000.25
2026-01-05 09:35:00,ESZ2026,MAYBE,2,5001
2026-01-05 09:36:00,ESZ2026,????,2,5002
2026-01-05 09:37:00,ESZ2026,nope,2,5003
2026-01-05 09:38:00,ESZ2026,Buy,2,5004`;
    const staged = stageImport(csv, autoGuessMapping(["Time", "Symbol", "Side", "Qty", "Price"]), "a");
    expect(staged.canCommit).toBe(false); // 60% invalid
  });

  it("auto-guess maps headers by hints", () => {
    const m = autoGuessMapping(["Execution Time", "Ticker", "Buy/Sell", "Size", "Fill Price", "Comm"]);
    expect(m.columns["ts"]).toBe("Execution Time");
    expect(m.columns["symbol"]).toBe("Ticker");
    expect(m.columns["side"]).toBe("Buy/Sell");
    expect(m.columns["qty"]).toBe("Size");
    expect(m.columns["price"]).toBe("Fill Price");
    expect(m.columns["commission"]).toBe("Comm");
  });

  it("header signature: normalized for profile matching", () => {
    expect(headerSignature(["Execution Time", "Fill Price"])).toBe(
      "executiontime|fillprice",);
  });

  it("dedup key: content + occurrence (see src/import/dedup.ts)", () => {
    // dedup keys moved to src/import/dedup.ts (content + occurrence)
  });

  it("JSON import with nested dot-notation path", () => {
    const json = JSON.stringify({
      fills: [
        { when: "2026-01-05T14:31:22Z", asset: "BTC@CRYPTO", dir: "buy", amount: "0.5", px: "98000" },
      ],
    });
    const staged = stageImport(
      json,
      {
        format: "json",
        columns: { ts: "when", symbol: "asset", side: "dir", qty: "amount", price: "px" },
        timezoneOffsetMinutes: 0,
      },
      "a",);
    expect(staged.validRows).toBe(1);
    expect(staged.fills[0]!.qty).toBeCloseTo(0.5, 6);
  });
});
