/**
 * Signal tester engine (v0.3 slice-04): the core proofs —
 * reproducibility (same config → byte-identical outputs), the
 * exclusions law (incomplete forward windows excluded WITH counts,
 * never zero-filled), bucket definitions recorded in the receipt,
 * honest EOD semantics, and the information-content law (outputs
 * vocabulary carries no profitability framing — the banned-word
 * law, ADR 0004).
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_HORIZONS,
  configHash,
  runSignalTest,
  type TestConfig,
  type TesterBar,
} from "./tester-engine.js";

const CONFIG: TestConfig = {
  definitionId: "def-1",
  versionId: "ver-1",
  versionNumber: 1,
  datasetId: "ds-1",
  datasetVersionId: "dsv-1",
  datasetFingerprint: "fp-abc",
  symbol: "ES",
  from: null,
  to: null,
  horizons: [...DEFAULT_HORIZONS],
};

/** close_above_sma(2): fires from bar index 1 whenever close >
 * SMA(2) — persistent conditions fire many times; that is honest
 * replay. */
const CONDITION = { indicator: "close_above_sma", params: { period: 2 } };

/** 10 daily bars, rising closes with one gap date to test exclusions. */
const BARS: TesterBar[] = [
  { date: "2026-01-01", open: 100, high: 101, low: 99, close: 100, volume: 10 },
  { date: "2026-01-02", open: 100, high: 102, low: 100, close: 101, volume: 10 },
  { date: "2026-01-05", open: 101, high: 103, low: 101, close: 102, volume: 10 }, // gap: 03/04 weekend
  { date: "2026-01-06", open: 102, high: 104, low: 102, close: 103, volume: 10 },
  { date: "2026-01-07", open: 103, high: 105, low: 103, close: 104, volume: 10 },
  { date: "2026-01-08", open: 104, high: 106, low: 104, close: 105, volume: 10 },
  { date: "2026-01-09", open: 105, high: 107, low: 105, close: 106, volume: 10 },
  { date: "2026-01-12", open: 106, high: 108, low: 106, close: 107, volume: 10 },
  { date: "2026-01-13", open: 107, high: 109, low: 107, close: 108, volume: 10 },
  { date: "2026-01-14", open: 108, high: 110, low: 108, close: 109, volume: 10 },
];

describe("runSignalTest — reproducibility (the core proof)", () => {
  it("the same config produces byte-identical outputs and receipt", () => {
    const a = runSignalTest(BARS, CONDITION, CONFIG);
    const b = runSignalTest(BARS, CONDITION, CONFIG);
    expect(JSON.stringify(a.outputs)).toBe(JSON.stringify(b.outputs));
    expect(a.receipt.configHash).toBe(b.receipt.configHash);
    expect(configHash(CONFIG)).toBe(a.receipt.configHash);
  });

  it("a different range is a different config hash", () => {
    const other = { ...CONFIG, from: "2026-01-06" };
    expect(configHash(other)).not.toBe(configHash(CONFIG));
  });
});

describe("runSignalTest — replay and outputs", () => {
  const result = runSignalTest(BARS, CONDITION, CONFIG);

  it("fires on every qualifying bar after warmup (honest persistent-condition replay)", () => {
    // SMA(2) needs 2 bars → bars 1..9 evaluable; all closes rise → all 9 fire
    expect(result.outputs.eventCount).toBe(9);
    expect(result.receipt.insufficientDataSkipped).toBe(1);
    expect(result.receipt.evaluatedEvents).toBe(9);
  });

  it("horizon stats are information content: hit rate, forward returns, excursions", () => {
    const h1 = result.outputs.byHorizon["1"]!;
    // 8 complete 1-bar windows (the last event's window overruns — excluded)
    expect(h1.n).toBe(8);
    expect(result.receipt.excludedByHorizon["1"]).toBe(1);
    // every forward return is +1/100 = 0.01 on rising closes
    expect(h1.meanForwardReturn).toBeGreaterThan(0.009); // ~1-point increments on rising closes
    expect(h1.hitRate).toBe(1);
    expect(h1.meanFavorableExcursion).toBeGreaterThan(0);
    expect(h1.meanAdverseExcursion).toBeGreaterThan(-0.01);
    expect(h1.distribution.reduce((a, b) => a + b.count, 0)).toBe(8);
  });

  it("the 20-bar horizon excludes all events (dataset end) — counted, never zero-filled", () => {
    expect(result.outputs.byHorizon["20"]!.n).toBe(0);
    expect(result.receipt.excludedByHorizon["20"]).toBe(9);
  });

  it("EOD horizon = the next calendar day's last bar (equals 1-bar on EOD data — stated in the receipt)", () => {
    const eod = result.outputs.byHorizon["eod"]!;
    expect(eod.n).toBe(result.outputs.byHorizon["1"]!.n);
    expect(result.receipt.horizonSemantics.eod).toContain("equals the 1-bar horizon on end-of-day data");
  });

  it("bucket definitions are recorded verbatim in the receipt", () => {
    expect(result.receipt.bucketDefinitions.atrTerciles).toContain("ATR(14)/close");
    expect(result.receipt.bucketDefinitions.trendRange).toContain("200-bar");
    expect(result.receipt.distributionBins.length).toBe(6);
    expect(result.receipt.engineVersion).toBe("1.0.0");
  });

  it("ATR terciles: stats over TESTED events only (exclusions honored, D8)", () => {
    const t = result.outputs.atrTerciles!;
    // the bucket stats use the first horizon's COMPLETE returns (8 of 9 —
    // the trailing event's window overruns and is excluded, never zero-filled)
    expect(t.low.n + t.mid.n + t.high.n).toBe(result.outputs.byHorizon["1"]!.n);
    expect(Math.abs(t.low.n - t.high.n)).toBeLessThanOrEqual(1);
  });

  it("the outputs vocabulary carries NO profitability framing (ADR 0004 banned-word law)", () => {
    const serial = JSON.stringify(result);
    for (const banned of ["profit", "P&L", "\"win", "edge", "currency", "verdict", "score"]) {
      expect(serial.includes(banned)).toBe(false);
    }
    // the sanctioned terms ARE the vocabulary
    expect(serial).toContain("hitRate");
    expect(serial).toContain("ForwardReturn");
  });
});

describe("runSignalTest — honest refusals", () => {
  it("a version whose triggerConditions do not parse refuses replay (no guessing)", () => {
    expect(() => runSignalTest(BARS, { nonsense: true }, CONFIG)).toThrow(/do not parse/);
  });

  it("zero events in range is an honest zero — no invented distributions", () => {
    const r = runSignalTest(BARS, { indicator: "close_above_sma", params: { period: 2 } }, {
      ...CONFIG,
      from: "2027-01-01",
      to: "2027-12-31",
    });
    expect(r.outputs.eventCount).toBe(0);
    expect(r.outputs.byHorizon["1"]!.n).toBe(0);
    expect(r.receipt.excludedByHorizon["1"]).toBe(0);
  });
});
