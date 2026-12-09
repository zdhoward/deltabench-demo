import { describe, expect, it } from "vitest";

import {
  type OpenPositionLike,
  computeHolding,
  largestRemainderAllocation,
} from "./holdings.js";

const long = (over: Partial<OpenPositionLike>): OpenPositionLike => ({
  instrument: "AAPL",
  direction: "long",
  qtyOpen: 10,
  avgEntry: 100,
  pointValue: 1,
  netPnlSoFar: 0,
  ...over,
});

describe("computeHolding", () => {
  it("computes long-holding math: value, unrealized, realized passthrough", () => {
    const holding = computeHolding({
      position: long({}),
      lastPrice: 110,
      realizedPnl: 25.5,
    });
    expect(holding.symbol).toBe("AAPL");
    expect(holding.qty).toBe(10);
    expect(holding.avgCost).toBe(100);
    expect(holding.lastKnown).toBe(110);
    expect(holding.currentValue).toBe(1100);
    expect(holding.unrealized).toBe(100); // (110-100)*10
    expect(holding.realized).toBe(25.5);
  });

  it("reverses the unrealized sign for a short", () => {
    const holding = computeHolding({
      position: long({
        instrument: "MSFT",
        direction: "short",
        avgEntry: 200,
        qtyOpen: 5,
      }),
      lastPrice: 190,
    });
    // short 5 @200, last 190 → +50 unrealized
    expect(holding.unrealized).toBe(50);
  });

  it("applies point value (futures-class symbols ride the same math)", () => {
    const holding = computeHolding({
      position: long({ pointValue: 50 }),
      lastPrice: 452,
    });
    expect(holding.currentValue).toBe(452 * 10 * 50);
    expect(holding.unrealized).toBe((452 - 100) * 10 * 50);
  });

  it("keeps cent discipline on value and unrealized (round half-even to cents)", () => {
    const holding = computeHolding({
      position: long({ qtyOpen: 3, avgEntry: 33.335 }),
      lastPrice: 100.005,
    });
    // value 3*100.005 = 300.015 → 300.02 (half-even at cents)
    expect(holding.currentValue).toBe(300.02);
    // unrealized (100.005-33.335)*3 = 200.01 exactly
    expect(holding.unrealized).toBe(200.01);
  });

  it("falls back to avgEntry as last-known when the symbol has no fill-priced history — the mark IS the cost, never a fabricated feed", () => {
    const holding = computeHolding({ position: long({}), lastPrice: null });
    expect(holding.lastKnown).toBe(100);
    expect(holding.unrealized).toBe(0);
    expect(holding.currentValue).toBe(1000);
  });

  it("empty in, empty out (batch form)", async () => {
    const { computeHoldings } = await import("./holdings.js");
    expect(computeHoldings({ positions: [], lastPrice: {} })).toEqual([]);
  });
});

describe("largestRemainderAllocation", () => {
  it("raw fractions sum to exactly 1; display sums to exactly 100.0", () => {
    const values = [1100, 550, 55];
    const alloc = largestRemainderAllocation(values);
    // total 1705 → raw 0.6452/0.3226/0.0323 → 64.5/32.3/3.2
    const rawSum = alloc.reduce((s, a) => s + a.raw, 0);
    expect(rawSum).toBeCloseTo(1, 12);
    const shown = alloc.reduce((s, a) => s + a.display, 0);
    expect(shown).toBeCloseTo(100.0, 6);
    expect(alloc[0]?.display).toBe(64.5);
    expect(alloc[1]?.display).toBe(32.3);
    expect(alloc[2]?.display).toBe(3.2);
  });

  it("three equal holdings split honestly: 33.4/33.3/33.3 (largest remainder absorbs the display residue)", () => {
    const alloc = largestRemainderAllocation([100, 100, 100]);
    expect(alloc.map((a) => a.display)).toEqual([33.4, 33.3, 33.3]);
  });

  it("uses absolute value so a short's exposure counts in the weight (sign never zeroes a holding)", () => {
    const alloc = largestRemainderAllocation([-300, 100]);
    // |−300|, |100| → 75 / 25
    expect(alloc.map((a) => a.display)).toEqual([75, 25]);
  });

  it("empty allocation is honest: no fractions invented", () => {
    expect(largestRemainderAllocation([])).toEqual([]);
  });
});
