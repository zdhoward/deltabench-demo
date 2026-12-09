/**
 * Exposure engine pins ( the audit's
 * §6: one exposure engine over the derived position data).
 *
 * The binding laws pinned here: per-currency NEVER blended; value
 * computed from imported data only (qty × last fill ×
 * pointValue — no fabricated market values); concentration warns
 * exactly at the ≥50%-of-gross line; zero open positions = the
 * honest empty.
 */
import { describe, expect, it } from "vitest";
import {
  computeExposure,
  type ExposurePositionInput,
} from "./compute.js";

function pos(overrides: Partial<ExposurePositionInput>): ExposurePositionInput {
  return {
    positionId: "pos-1",
    accountId: "acct-usd",
    accountName: "USD Acct",
    currency: "USD",
    instrument: "ES@CME",
    assetClass: "futures",
    direction: "long",
    qtyOpen: 2,
    avgEntry: 6000,
    lastPrice: 6050,
    pointValue: 50,
    ...overrides,
  };
}

describe("computeExposure (v1.0-04)", () => {
  it("computes long exposure with the pointValue multiplier and the at-last-fill price", () => {
    // 2 ES long @ 6050 last, pointValue 50 → 605,000
    const [usd] = computeExposure([pos({})]);
    expect(usd!.currency).toBe("USD");
    expect(usd!.long).toBe(605_000);
    expect(usd!.short).toBe(0);
    expect(usd!.gross).toBe(605_000);
    expect(usd!.net).toBe(605_000);
    expect(usd!.symbols).toHaveLength(1);
    expect(usd!.symbols[0]).toMatchObject({
      instrument: "ES@CME",
      side: "long",
      qty: 2,
      valueAtLast: 605_000,
      costBasis: 600_000, // 2 × 6000 × 50
    });
  });

  it("nets long and short at the currency level — gross sums, net subtracts", () => {
    const [usd] = computeExposure([
      pos({ instrument: "ES@CME", direction: "long", qtyOpen: 1, lastPrice: 6000 }),
      pos({
        instrument: "NQ@CME",
        direction: "short",
        qtyOpen: 2,
        lastPrice: 21000,
        pointValue: 20,
        avgEntry: 20900,
      }),
    ]);
    // long: 1×6000×50 = 300,000; short: 2×21000×20 = 840,000
    expect(usd!.long).toBe(300_000);
    expect(usd!.short).toBe(840_000);
    expect(usd!.gross).toBe(1_140_000);
    expect(usd!.net).toBe(300_000 - 840_000);
  });

  it("NEVER blends currencies — USD and CAD render as separate sections", () => {
    const out = computeExposure([
      pos({ currency: "USD", qtyOpen: 1, lastPrice: 6000 }),
      pos({
        currency: "CAD",
        accountId: "acct-cad",
        instrument: "XYZ@TSX",
        assetClass: "stocks",
        pointValue: 1,
        qtyOpen: 100,
        avgEntry: 50,
        lastPrice: 55,
      }),
    ]);
    expect(out!.map((c) => c.currency).sort()).toEqual(["CAD", "USD"]);
    const cad = out.find((c) => c.currency === "CAD");
    const usd = out.find((c) => c.currency === "USD");
    expect(cad!.long).toBe(5_500);
    expect(usd!.long).toBe(300_000);
    expect(cad?.symbols.every((s) => s.currency === "CAD")).toBe(true);
  });

  it("aggregates the same symbol across accounts at the symbol row, per currency", () => {
    const [usd] = computeExposure([
      pos({ accountId: "a1", instrument: "ES@CME", qtyOpen: 1, lastPrice: 6000 }),
      pos({ accountId: "a2", accountName: "USD Two", instrument: "ES@CME", qtyOpen: 2, lastPrice: 6100 }),
    ]);
    expect(usd!.symbols).toHaveLength(1);
    expect(usd!.symbols[0]!.qty).toBe(3);
    // 1×6000×50 + 2×6100×50 = 300,000 + 610,000
    expect(usd!.symbols[0]!.valueAtLast).toBe(910_000);
  });

  it("a long and a short in the same symbol net at the symbol row with the net side", () => {
    const [usd] = computeExposure([
      pos({ instrument: "ES@CME", direction: "long", qtyOpen: 3, lastPrice: 6000 }),
      pos({ accountId: "a2", instrument: "ES@CME", direction: "short", qtyOpen: 1, lastPrice: 6000 }),
    ]);
    expect(usd!.symbols[0]!.side).toBe("long");
    expect(usd!.symbols[0]!.qty).toBe(2);
    expect(usd!.symbols[0]!.valueAtLast).toBe(2 * 6000 * 50);
  });

  it("rolls up by asset class per currency", () => {
    const [usd] = computeExposure([
      pos({ instrument: "ES@CME", assetClass: "futures", qtyOpen: 1, lastPrice: 6000, pointValue: 50 }),
      pos({
        instrument: "AAPL@NASDAQ",
        assetClass: "stocks",
        pointValue: 1,
        qtyOpen: 100,
        avgEntry: 200,
        lastPrice: 210,
      }),
    ]);
    const futures = usd!.byAssetClass.find((c) => c.assetClass === "futures");
    const stocks = usd!.byAssetClass.find((c) => c.assetClass === "stocks");
    expect(futures?.gross).toBe(300_000);
    expect(stocks?.gross).toBe(21_000);
  });

  it("unknown instruments default pointValue 1 (the matcher's own law)", () => {
    const [usd] = computeExposure([
      pos({ instrument: "MYSTERY@VENUE", pointValue: 1, qtyOpen: 10, avgEntry: 5, lastPrice: 7 }),
    ]);
    expect(usd!.long).toBe(70);
  });

  it("concentration warns exactly at >=50% of the currency's gross — 49.9 does not", () => {
    // three symbols: ES 600k, AAPL 599k, C 2k → gross 1,201,000; ES 49.96% — none warn
    const near = computeExposure([
      pos({ instrument: "ES@CME", qtyOpen: 2, lastPrice: 6000 }),
      pos({ instrument: "AAPL@NASDAQ", assetClass: "stocks", pointValue: 1, qtyOpen: 29950, avgEntry: 20, lastPrice: 20 }),
      pos({ instrument: "C@V", assetClass: "stocks", pointValue: 1, qtyOpen: 2000, avgEntry: 1, lastPrice: 1 }),
    ]);
    expect(near[0]!.concentrated).toEqual([]);
    // ES 600k vs AAPL 599,990 → gross 1,199,990; ES = 50.0004% → warns
    const over = computeExposure([
      pos({ instrument: "ES@CME", qtyOpen: 2, lastPrice: 6000 }),
      pos({ instrument: "AAPL@NASDAQ", assetClass: "stocks", pointValue: 1, qtyOpen: 29999.5, avgEntry: 20, lastPrice: 20 }),
    ]);
    expect(over[0]!.concentrated).toEqual(["ES@CME"]);
  });

  it("concentration is measured on GROSS, not net — a hedged concentrated symbol still warns", () => {
    // one symbol, long 3 short 2 in the same instrument → net 300k, gross 1.5M = 100% of currency gross
    const [usd] = computeExposure([
      pos({ instrument: "ES@CME", direction: "long", qtyOpen: 3, lastPrice: 6000 }),
      pos({ accountId: "a2", instrument: "ES@CME", direction: "short", qtyOpen: 2, lastPrice: 6000 }),
    ]);
    expect(usd!.concentrated).toEqual(["ES@CME"]);
    expect(usd!.symbols[0]!.valueAtLast).toBe(300_000);
    expect(usd!.symbols[0]!.grossValue).toBe(1_500_000);
  });

  it("multiple symbols over the line all warn", () => {
    const [usd] = computeExposure([
      pos({ instrument: "A@V", qtyOpen: 1, lastPrice: 100, pointValue: 1 }),
      pos({ instrument: "B@V", qtyOpen: 1, lastPrice: 100, pointValue: 1 }),
      pos({ instrument: "C@V", qtyOpen: 1, lastPrice: 1, pointValue: 1, avgEntry: 1 }),
    ]);
    // A 100, B 100, C 1 → gross 201; A and B each ~49.75%... craft exact:
    const [usd2] = computeExposure([
      pos({ instrument: "A@V", qtyOpen: 1, lastPrice: 100, pointValue: 1 }),
      pos({ instrument: "B@V", qtyOpen: 1, lastPrice: 100, pointValue: 1 }),
      pos({ instrument: "C@V", qtyOpen: 1, lastPrice: 50, pointValue: 1, avgEntry: 50 }),
    ]);
    // gross 250; A=100 (40%) — none warn. Use 3 symbols two at 45%+? Instead: two symbols each exactly 50%:
    expect(usd2!.concentrated).toEqual([]);
    const [usd3] = computeExposure([
      pos({ instrument: "A@V", qtyOpen: 1, lastPrice: 100, pointValue: 1 }),
      pos({ instrument: "B@V", qtyOpen: 1, lastPrice: 100, pointValue: 1 }),
    ]);
    expect([...usd3!.concentrated].sort()).toEqual(["A@V", "B@V"]);
    expect(usd!.concentrated).toEqual([]);
  });

  it("zero open positions is the honest empty — zero summary, no fabricated rows", () => {
    const out = computeExposure([]);
    expect(out).toEqual([]);
  });

  it("negative net renders as negative net — never absolute-valued", () => {
    const [usd] = computeExposure([
      pos({ direction: "short", qtyOpen: 2, lastPrice: 6000 }),
    ]);
    expect(usd!.net).toBe(-600_000);
  });
});
