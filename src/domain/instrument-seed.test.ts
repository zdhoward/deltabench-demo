import { describe, expect, it } from "vitest";
import {
  FUTURES_SEED,
  createSeededRegistry,
  resolveFuturesContract,
  resolveInstrument,
} from "./instrument-seed.js";

describe("FUTURES_SEED", () => {
  it("holds the 12 required roots with tabled point values", () => {
    const bySymbol = new Map(FUTURES_SEED.map((i) => [i.symbol, i]));
    const expected: Record<string, [number, number]> = {
      "ES@CME": [50, 0.25],
      "MES@CME": [5, 0.25],
      "NQ@CME": [20, 0.25],
      "MNQ@CME": [2, 0.25],
      "YM@CBOT": [5, 1],
      "MYM@CBOT": [0.5, 1],
      "RTY@CME": [50, 0.1],
      "M2K@CME": [5, 0.1],
      "CL@NYMEX": [1000, 0.01],
      "MCL@NYMEX": [100, 0.01],
      "GC@COMEX": [100, 0.1],
      "MGC@COMEX": [10, 0.1],
    };
    expect(FUTURES_SEED).toHaveLength(12);
    for (const [symbol, [pointValue, tickSize]] of Object.entries(expected)) {
      const instr = bySymbol.get(symbol);
      expect(instr, symbol).toBeDefined();
      expect(instr!.pointValue).toBe(pointValue);
      expect(instr!.tickSize).toBe(tickSize);
      expect(instr!.assetClass).toBe("futures");
      expect(instr!.currency).toBe("USD");
      expect(instr!.isStub).toBe(false);
      expect(instr!.exchange).toBe(symbol.split("@")[1]);
    }
  });
});

describe("resolveFuturesContract", () => {
  it("maps NT8 contract names to canonical seed symbols", () => {
    expect(resolveFuturesContract("ES 12-25")).toBe("ES@CME");
    expect(resolveFuturesContract("mnq 03-26")).toBe("MNQ@CME");
    expect(resolveFuturesContract("CL 01-26")).toBe("CL@NYMEX");
  });

  it("maps bare roots and already-canonical symbols", () => {
    expect(resolveFuturesContract("GC")).toBe("GC@COMEX");
    expect(resolveFuturesContract("ES@CME")).toBe("ES@CME");
  });

  it("returns null for anything else", () => {
    expect(resolveFuturesContract("ZB 12-25")).toBeNull();
    expect(resolveFuturesContract("AAPL")).toBeNull();
    expect(resolveFuturesContract("")).toBeNull();
  });
});

describe("resolveInstrument", () => {
  it("resolves NT8 names through the seed", () => {
    const instr = resolveInstrument(createSeededRegistry(), "ES 12-25");
    expect(instr.pointValue).toBe(50);
    expect(instr.isStub).toBe(false);
  });

  it("keeps unknown futures as stubs (point value 1, flagged)", () => {
    const instr = resolveInstrument(createSeededRegistry(), "ZB 12-25");
    expect(instr.pointValue).toBe(1);
    expect(instr.isStub).toBe(true);
  });
});
