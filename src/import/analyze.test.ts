import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  detectDateOrder,
  guessColumns,
  isNt8Headers,
  nt8Mapping,
  readCsvHeadersAndRows,
  resolveNt8DateOrder,
  sampleRows,
} from "./analyze.js";
import { InconsistentDatesError } from "./errors.js";
import { stageImport } from "./mapping.js";

const fixtureDir = new URL("../../fixtures/import/", import.meta.url);

function readFixture(name: string): string {
  return readFileSync(new URL(name, fixtureDir), "utf8");
}

describe("readCsvHeadersAndRows", () => {
  it("parses headers and rows, stripping a BOM", () => {
    const { headers, rows } = readCsvHeadersAndRows(
      "\uFEFFA,B\n1,2\n",);
    expect(headers).toEqual(["A", "B"]);
    expect(rows[0]).toEqual({ A: "1", B: "2" });
  });
});

describe("isNt8Headers", () => {
  it("matches the NT8 header set in any order", () => {
    const { headers } = readCsvHeadersAndRows(readFixture("nt8-trades.csv"));
    expect(isNt8Headers([...headers].reverse())).toBe(true);
  });

  it("fails when a header is missing or extra", () => {
    const { headers } = readCsvHeadersAndRows(readFixture("nt8-trades.csv"));
    expect(isNt8Headers(headers.slice(1))).toBe(false);
    expect(isNt8Headers([...headers, "Extra"])).toBe(false);
  });
});

describe("nt8Mapping", () => {
  it("stages the NT8 fixture in the account's timezone", () => {
    const staged = stageImport(
      readFixture("nt8-trades.csv"),
      nt8Mapping("America/New_York"),
      "acct-nt8",);
    expect(staged.validRows).toBe(13);
    expect(staged.fills[0]!.ts.toISOString()).toBe("2025-10-01T13:31:05.000Z");
  });

  it("stages the bad-rows fixture with quarantine and canCommit false", () => {
    const staged = stageImport(
      readFixture("nt8-bad-rows.csv"),
      nt8Mapping("America/New_York"),
      "acct-nt8",);
    expect(staged.totalRows).toBe(10);
    expect(staged.invalidRows).toBe(2);
    expect(staged.canCommit).toBe(false);
    const reasons = staged.quarantined.map((q) => q.reasons.join("; "));
    expect(reasons.some((r) => r.includes('unknown side: "Hold"'))).toBe(true);
    expect(reasons.some((r) => r.includes('invalid price: "abc"'))).toBe(true);
    const rowNumbers = staged.quarantined.map((q) => q.rowIndex).sort();
    expect(rowNumbers).toEqual([3, 5]);
  });
});

describe("guessColumns", () => {
  it("guesses the generic-dmy columns with confidence", () => {
    const content = readFixture("generic-dmy.csv");
    const { headers, rows } = readCsvHeadersAndRows(content);
    const guesses = guessColumns(headers, rows);
    expect(guesses.ts).toMatchObject({ column: "Date Time", basis: "partial" });
    expect(guesses.symbol).toMatchObject({ column: "Ticker" });
    expect(guesses.side).toMatchObject({ column: "B/S" });
    expect(guesses.qty).toMatchObject({ column: "Contracts" });
    expect(guesses.price).toMatchObject({ column: "Fill Price" });
    expect(guesses.commission).toMatchObject({ column: "Comm" });
    for (const target of ["ts", "symbol", "side", "qty", "price"]) {
      expect(guesses[target]!.confidence).toBeGreaterThanOrEqual(0.8);
    }
  });
});

describe("detectDateOrder", () => {
  it("detects day-first from a >12 first part", () => {
    expect(
      detectDateOrder(["01/10/2025 09:31:05", "13/10/2025 10:00:00"]),).toBe("dayFirst");
  });

  it("detects month-first, ambiguity, inconsistency, and no slash dates", () => {
    expect(detectDateOrder(["10/13/2025 10:00:00"])).toBe("monthFirst");
    expect(detectDateOrder(["01/02/2025 10:00:00"])).toBe("ambiguous");
    expect(detectDateOrder(["2025-10-01 10:00:00"])).toBe("n/a");
    // a mixed file is inconsistent, not ambiguous
    expect(
      detectDateOrder(["13/10/2025 10:00:00", "10/13/2025 10:00:00"]),).toBe("inconsistent");
    // day-first with one unambiguous proof row is day-first
    expect(detectDateOrder(["13/10/2025 10:00:00", "01/10/2025 10:00:00"])).toBe(
      "dayFirst",);
  });

  it("resolveNt8DateOrder covers every branch", () => {
    // override wins, even on an inconsistent file
    expect(
      resolveNt8DateOrder(["13/10/2025", "10/13/2025"], "monthFirst"),).toEqual({ detected: "inconsistent", applied: "monthFirst" });
    expect(resolveNt8DateOrder(["13/10/2025"], "dayFirst")).toEqual({
      detected: "dayFirst",
      applied: "dayFirst",
    });
    // detected day-first applies
    expect(resolveNt8DateOrder(["13/10/2025", "01/10/2025"], undefined)).toEqual({
      detected: "dayFirst",
      applied: "dayFirst",
    });
    // ambiguous / n/a default month-first
    expect(resolveNt8DateOrder(["01/10/2025"], undefined)).toEqual({
      detected: "ambiguous",
      applied: "monthFirst",
    });
    // inconsistent without an override throws
    expect(() =>
      resolveNt8DateOrder(["13/10/2025", "10/13/2025"], undefined),).toThrowError(InconsistentDatesError);
  });

  it("nt8Mapping takes the date order", () => {
    const dayFirst = nt8Mapping("America/New_York", true);
    expect(dayFirst.dateFormat?.dayFirst).toBe(true);
    const staged = stageImport(
      "Instrument,Action,Quantity,Price,Commission,Time\nES 12-25,Buy,1,6000.00,2.04,13/10/2025 9:31:05 AM\n",
      dayFirst,
      "acct",);
    expect(staged.validRows).toBe(1);
    expect(staged.fills[0]!.ts.toISOString()).toBe("2025-10-13T13:31:05.000Z");
  });
});

describe("sampleRows", () => {
  it("returns the first n rows", () => {
    const rows = [{ a: "1" }, { a: "2" }, { a: "3" }];
    expect(sampleRows(rows, 2)).toHaveLength(2);
  });
});
