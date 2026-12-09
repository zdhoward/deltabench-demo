import { describe, expect, it } from "vitest";
import {
  formatCurrencyTotals,
  formatDuration,
  formatMoney,
  formatR,
} from "./format.js";

describe("formatCurrencyTotals (C4: no combined total)", () => {
  it("formats one line per currency with the trade count", () => {
    expect(
      formatCurrencyTotals([
        { currency: "USD", netPnl: 240, tradeCount: 2 },
        { currency: "CAD", netPnl: 50, tradeCount: 1 },
      ]),).toEqual(["CAD 50.00 · 1 trade", "USD 240.00 · 2 trades"]);
  });

  it("never produces a line without a currency code", () => {
    const lines = formatCurrencyTotals([
      { currency: "USD", netPnl: -12.5, tradeCount: 3 },
    ]);
    expect(lines).toEqual(["USD -12.50 · 3 trades"]);
    for (const line of lines) {
      expect(line).toMatch(/^(USD|CAD) /);
    }
  });

  it("returns an empty list for an empty scope", () => {
    expect(formatCurrencyTotals([])).toEqual([]);
  });
});

describe("formatMoney", () => {
  it("always keeps 2 dp and the code, sign after the code", () => {
    expect(formatMoney(495.14, "USD")).toBe("USD 495.14");
    expect(formatMoney(-28.7, "CAD")).toBe("CAD -28.70");
    expect(formatMoney(0, "USD")).toBe("USD 0.00");
  });
});

describe("formatR", () => {
  it("is an em dash when the point value is unknown", () => {
    expect(formatR(null)).toBe("—");
  });

  it("appends R at 2 dp", () => {
    expect(formatR(1.5)).toBe("1.50R");
    expect(formatR(-0.8)).toBe("-0.80R");
  });
});

describe("formatDuration", () => {
  it("uses the two largest units that fit", () => {
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(665)).toBe("11m 5s");
    expect(formatDuration(9000)).toBe("2h 30m");
  });
});
