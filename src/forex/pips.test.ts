import { describe, expect, it } from "vitest";
import {
  PIP_CONVENTION_COPY,
  fxPair,
  isForexInstrument,
  pipDistance,
  pipSizeForPair,
} from "./pips";

/** the pure pip layer — pips are
 * DIMENSIONLESS, the convention is named, nothing is guessed. */
describe("forex pip math ", () => {
  it("derives the pip size by the named convention — JPY-quote 0.01, others 0.0001", () => {
    expect(pipSizeForPair("EUR/USD")).toBe(0.0001);
    expect(pipSizeForPair("eurusd")).toBe(0.0001);
    expect(pipSizeForPair("GBPJPY")).toBe(0.01);
    expect(pipSizeForPair("USD/JPY")).toBe(0.01);
    expect(PIP_CONVENTION_COPY).toContain("JPY-quoted pairs 0.01");
    expect(PIP_CONVENTION_COPY).toContain("all other FX pairs 0.0001");
  });

  it("never guesses a non-FX symbol — null, not a fabricated pip size", () => {
    expect(pipSizeForPair("ES")).toBeNull();
    expect(pipSizeForPair("AAPL")).toBeNull();
    expect(pipSizeForPair("BTCUSD")).toBeNull(); // crypto, not six-letter ISO
    expect(pipSizeForPair("")).toBeNull();
  });

  it("recognizes FX pairs in slash and plain forms, rejects non-ISO", () => {
    expect(fxPair("EUR/USD")).toEqual({ base: "EUR", quote: "USD" });
    expect(fxPair("gbpjpy")).toEqual({ base: "GBP", quote: "JPY" });
    expect(fxPair("XAUUSD")).toBeNull(); // XAU is not ISO-4217
    expect(fxPair("ABCDEF")).toBeNull(); // neither half ISO
  });

  it("isForexInstrument trusts the asset class, and pair-detects only when the class is absent", () => {
    expect(isForexInstrument("EURUSD", "forex")).toBe(true);
    expect(isForexInstrument("EURUSD", "stocks")).toBe(false); // class wins
    expect(isForexInstrument("EURUSD", undefined)).toBe(true);
    expect(isForexInstrument("ES", "futures")).toBe(false);
    expect(isForexInstrument("MES", null)).toBe(false);
  });

  it("pip distance is dimensionless and absolute — a 50-pip EUR/USD move", () => {
    expect(pipDistance(1.1000, 1.1050, "EUR/USD")).toBe(50);
    expect(pipDistance(1.1050, 1.1, "EURUSD")).toBe(50); // reversed = same distance
    expect(pipDistance(151.50, 151.0, "USD/JPY")).toBe(50); // JYP quote: 0.50/0.01
    expect(pipDistance(151.0, 151.75, "GBP/JPY")).toBe(75);
  });

  it("never fabricates: null inputs or a non-FX symbol stay null", () => {
    expect(pipDistance(null, 1.105, "EUR/USD")).toBeNull();
    expect(pipDistance(1.1, null, "EUR/USD")).toBeNull();
    expect(pipDistance(100, 102, "ES")).toBeNull();
  });
});
