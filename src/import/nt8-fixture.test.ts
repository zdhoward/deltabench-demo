/**
 * NT8 fixture seam (SPEC D7): the committed synthetic export stages
 * through the real NT8 adapter with 0 invalid rows, resolves its
 * contracts through the seed, and derives trades whose money matches
 * the hand-checked expected-values file to the cent. If this test
 * fails, the expected values and the matcher are NOT edited — the
 * disagreement gets escalated, not patched.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stageImport, ninjaTrader8Mapping } from "./mapping.js";
import { derivePositions } from "../domain/matcher.js";
import { computeStats } from "../metrics/catalog.js";
import {
  createSeededRegistry,
  resolveInstrument,
} from "../domain/instrument-seed.js";
import type { Fill, Instrument } from "../domain/types.js";

const csv = readFileSync(
  new URL("../../fixtures/import/nt8-trades.csv", import.meta.url),
  "utf8",);
const expected = JSON.parse(
  readFileSync(
    new URL("../../fixtures/import/nt8-trades.expected.json", import.meta.url),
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

const cents = (n: number) => Math.round(n * 100);

describe("NT8 fixture (D7)", () => {
  it("stages through the NT8 adapter with 0 invalid rows", () => {
    const header = csv.split(/\r?\n/)[0]!.split(",");
    expect(new Set(header)).toEqual(
      new Set(Object.values(ninjaTrader8Mapping().columns)),);

    const staged = stageImport(csv, ninjaTrader8Mapping(), "acct-nt8");
    expect(staged.totalRows).toBe(expected.rows);
    expect(staged.validRows).toBe(expected.rows);
    expect(staged.invalidRows).toBe(0);
    expect(staged.canCommit).toBe(true);
  });

  it("derives trades matching the hand-checked expected values", () => {
    const staged = stageImport(csv, ninjaTrader8Mapping(), "acct-nt8");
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
    const actual = trades.map(key).sort();
    const want = expected.trades
      .map((t) =>
        key({
          instrument: t.instrument,
          direction: t.direction,
          qty: t.qty,
          entryPrice: t.entry,
          exitPrice: t.exit,
          netPnl: t.net,
        }),)
      .sort();
    expect(actual).toEqual(want);
  });
});
