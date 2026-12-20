/**
 * Import presets (SPEC F3, CP-01): every shipped preset stages its
 * synthetic fixture through the shared stageImport path with zero
 * quarantined rows, and header detection picks it — or nothing.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readCsvHeadersAndRows } from "./analyze.js";
import { REQUIRED_TARGETS, ninjaTrader8Mapping, stageImport } from "./mapping.js";
import {
  IMPORT_PRESETS,
  detectPreset,
  presetById,
  presetForMapping,
  presetMapping,
  presetWizardMapping,
} from "./presets.js";

const fixture = (name: string) =>
  readFileSync(new URL(`../../fixtures/import/presets/${name}.csv`, import.meta.url), "utf8");

const FIXTURES: Record<string, string> = {
  "tradovate-orders": "tradovate-orders",
  "schwab-transactions": "schwab-transactions",
  "ibkr-flex-trades": "ibkr-flex-trades",
  "thinkorswim-trade-history": "thinkorswim-trade-history",
  "webull-orders": "webull-orders",
};

const EXPECTED: Record<string, { symbols: string[]; sides: string[]; skipped: number; first: { qty: number; price: number; iso: string } }> = {
  "ibkr-flex-trades": {
    symbols: ["ZZTA", "QQXB"],
    sides: ["buy", "sell", "sell", "buy"],
    skipped: 0,
    first: { qty: 100, price: 42.1, iso: "2025-01-15T14:31:02.000Z" },
  },
  "thinkorswim-trade-history": {
    symbols: ["ZZTA", "QQXB"],
    sides: ["buy", "sell", "sell", "buy"],
    skipped: 0,
    first: { qty: 100, price: 42.1, iso: "2025-01-15T14:31:02.000Z" },
  },
  "webull-orders": {
    symbols: ["ZZTA", "QQXB"],
    sides: ["buy", "sell", "sell", "buy"],
    skipped: 1,
    first: { qty: 100, price: 42.1, iso: "2025-01-15T14:31:02.000Z" },
  },
  "tradovate-orders": {
    symbols: ["MES", "MNQ"],
    sides: ["buy", "sell", "sell", "buy"],
    skipped: 1,
    first: { qty: 2, price: 5000.25, iso: "2025-01-15T14:31:02.000Z" },
  },
  "schwab-transactions": {
    symbols: ["ZZTA", "QQXB"],
    sides: ["buy", "sell", "sell", "buy"],
    skipped: 1,
    first: { qty: 100, price: 42.1, iso: "2025-01-15T05:00:00.000Z" },
  },
};

describe("import presets", () => {
  it("every shipped preset has a fixture", () => {
    expect(IMPORT_PRESETS.map((p) => p.id).sort()).toEqual(Object.keys(FIXTURES).sort());
  });

  for (const preset of IMPORT_PRESETS) {
    describe(preset.name, () => {
      const csv = fixture(FIXTURES[preset.id]!);
      const { headers } = readCsvHeadersAndRows(csv);

      it("maps every required target to a real header", () => {
        for (const t of REQUIRED_TARGETS) {
          expect(headers).toContain(preset.columns[t]);
        }
      });

      it("is auto-detected from its headers", () => {
        expect(detectPreset(headers)?.id).toBe(preset.id);
      });

      it("stages with no quarantined rows and plausible fills", () => {
        const staged = stageImport(csv, presetMapping(preset, "America/New_York"), "acct-preset");
        const want = EXPECTED[preset.id]!;
        expect(staged.invalidRows).toBe(0);
        expect(staged.skippedRows).toBe(want.skipped);
        expect(staged.validRows + staged.skippedRows).toBe(staged.totalRows);
        expect(staged.canCommit).toBe(true);
        expect(staged.fills.map((f) => f.side)).toEqual(want.sides);
        expect(staged.symbols.length).toBe(want.symbols.length);
        const first = staged.fills[0]!;
        expect(first.qty).toBe(want.first.qty);
        expect(first.price).toBe(want.first.price);
        expect(first.ts.toISOString()).toBe(want.first.iso);
        expect(staged.fills.map((f) => f.qty).every((q) => q === staged.fills[0]!.qty || q > 0)).toBe(true);
        for (const f of staged.fills) {
          expect(f.commission).toBeGreaterThanOrEqual(0);
          expect(f.qty).toBeGreaterThan(0);
          expect(f.price).toBeGreaterThan(0);
        }
      });

      it("wizard mapping carries the same columns and date order", () => {
        const w = presetWizardMapping(preset, "UTC");
        expect(w.columns).toEqual(presetMapping(preset, "UTC").columns);
        expect(w.dayFirst).toBe(preset.dayFirst);
        expect(presetById(preset.id)).toBe(preset);
      });
    });
  }

  it("Webull reads an explicit EDT abbreviation over the account zone", () => {
    const staged = stageImport(fixture("webull-orders"), presetMapping(presetById("webull-orders")!, "Asia/Tokyo"), "a");
    expect(staged.fills[2]!.ts.toISOString()).toBe("2025-07-21T18:30:00.000Z");
    expect(staged.fills[2]!.qty).toBe(50);
  });

  it("IBKR keeps only the trades section and stores commissions as costs", () => {
    const staged = stageImport(fixture("ibkr-flex-trades"), presetMapping(presetById("ibkr-flex-trades")!, "America/New_York"), "a");
    expect(staged.totalRows).toBe(4);
    expect(staged.fills.map((f) => f.qty)).toEqual([100, 100, 50, 50]);
    expect(staged.fills[1]!.commission).toBe(1.02);
  });

  it("presetForMapping matches only an unchanged preset mapping", () => {
    const { headers } = readCsvHeadersAndRows(fixture("ibkr-flex-trades"));
    const preset = presetById("ibkr-flex-trades")!;
    expect(presetForMapping(headers, { ...preset.columns })?.id).toBe("ibkr-flex-trades");
    expect(presetForMapping(headers, { ...preset.columns, commission: undefined })).toBeNull();
    expect(presetForMapping(headers, { ...preset.columns, price: "Quantity" })).toBeNull();
  });

  it("without the preset's skip rules a non-trade row is quarantined, not dropped", () => {
    const preset = presetById("schwab-transactions")!;
    const { skipRows: _s, ...bare } = presetMapping(preset, "UTC");
    const staged = stageImport(fixture("schwab-transactions"), bare, "a");
    expect(staged.invalidRows).toBe(1);
    expect(staged.skippedRows).toBe(0);
  });

  it("returns none for an unrecognised file", () => {
    expect(detectPreset(readCsvHeadersAndRows(fixture("unknown-broker")).headers)).toBeNull();
    expect(detectPreset([])).toBeNull();
  });

  it("does not claim NinjaTrader 8 files, which the server handles itself", () => {
    expect(detectPreset(Object.values(ninjaTrader8Mapping().columns))).toBeNull();
  });
});
