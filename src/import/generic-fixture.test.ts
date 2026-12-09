/**
 * Generic day-first fixture seam (SPEC F3 check 2): the wizard mapping
 * with dayFirst and the account timezone produces the planner's
 * hand-checked values. If the engine disagrees, the expected values
 * and the matcher are NOT edited — the disagreement gets escalated.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  guessColumns,
  readCsvHeadersAndRows,
} from "./analyze.js";
import { stageImport, type Mapping } from "./mapping.js";
import { derivePositions } from "../domain/matcher.js";
import { computeStats } from "../metrics/catalog.js";
import {
  createSeededRegistry,
  resolveInstrument,
} from "../domain/instrument-seed.js";
import type { Fill, Instrument } from "../domain/types.js";

const csv = readFileSync(
  new URL("../../fixtures/import/generic-dmy.csv", import.meta.url),
  "utf8",);
const expected = JSON.parse(
  readFileSync(
    new URL("../../fixtures/import/generic-dmy.expected.json", import.meta.url),
    "utf8",),) as {
  rows: number;
  tradeCount: number;
  grossPnl: number;
  commissionTotal: number;
  netPnl: number;
  trades: {
    instrument: string;
    direction: "long" | "short";
    qty: number;
    entry: number;
    exit: number;
    gross: number;
    net: number;
  }[];
};

describe("generic-dmy fixture (F3 check 2)", () => {
  it("stages with the guessed day-first mapping and matches the expected values", () => {
    const { headers, rows } = readCsvHeadersAndRows(csv);
    const guesses = guessColumns(headers, rows);
    const columns: Record<string, string> = {};
    for (const [target, guess] of Object.entries(guesses)) {
      if (guess) columns[target] = guess.column;
    }
    const mapping: Mapping = {
      format: "csv",
      columns,
      dateFormat: { dayFirst: true },
      timeZone: "America/New_York",
      timezoneOffsetMinutes: 0,
    };

    const staged = stageImport(csv, mapping, "acct-generic");
    expect(staged.totalRows).toBe(expected.rows);
    expect(staged.validRows).toBe(expected.rows);
    expect(staged.invalidRows).toBe(0);
    expect(staged.canCommit).toBe(true);

    const registry = createSeededRegistry();
    const fills: Fill[] = staged.fills.map((f, i) => ({
      ...f,
      instrument: resolveInstrument(registry, f.instrument).symbol,
      id: `fill-${i}`,
      seq: i,
    }));
    const instruments = new Map<string, Instrument>();
    for (const f of fills) {
      instruments.set(f.instrument, resolveInstrument(registry, f.instrument));
    }
    const { trades } = derivePositions(fills, { instruments });

    const cents = (n: number) => Math.round(n * 100);
    expect(trades).toHaveLength(expected.tradeCount);
    expect(cents(computeStats(trades).netPnl)).toBe(cents(expected.netPnl));
    expect(cents(trades.reduce((s, t) => s + t.grossPnl, 0))).toBe(
      cents(expected.grossPnl),);
    expect(cents(trades.reduce((s, t) => s + t.commission, 0))).toBe(
      cents(expected.commissionTotal),);

    const key = (t: {
      instrument: string;
      direction: string;
      qty: number;
      entryPrice: number;
      exitPrice: number;
      netPnl: number;
    }) =>
      `${t.instrument}|${t.direction}|${t.qty}|${t.entryPrice}|${t.exitPrice}|${cents(t.netPnl)}`;
    expect(trades.map(key).sort()).toEqual(
      expected.trades
        .map((t) =>
          key({
            instrument: t.instrument,
            direction: t.direction,
            qty: t.qty,
            entryPrice: t.entry,
            exitPrice: t.exit,
            netPnl: t.net,
          }),)
        .sort(),);
  });
});
