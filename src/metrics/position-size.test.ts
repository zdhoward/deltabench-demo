import { describe, expect, it } from "vitest";

import { computePositionSize, requiredMargin } from "./position-size.js";

describe("computePositionSize — the four asset modes", () => {
  it("shares: floor to whole shares, never round up", () => {
    const r = computePositionSize({
      mode: "shares",
      entry: 100,
      stop: 95,
      riskPercent: 2,
      base: 10000,
    });
    // risk amount 200, per-share risk 5 → exactly 40
    expect(r.size).toBe(40);
    expect(r.sizeLabel).toBe("shares");
    expect(r.riskAmount).toBe(200);
    expect(r.riskPerUnit).toBe(5);
    expect(r.notional).toBe(4000);
    expect(r.noneFit).toBe(false);
  });

  it("shares: fractional share count floors DOWN — rounding up would fabricate risk", () => {
    const r = computePositionSize({
      mode: "shares",
      entry: 100,
      stop: 95,
      riskPercent: 1,
      base: 10000,
    });
    // 100 / 5 = 20 exact; at 100.9 the distance is 5.9 → 100/5.9 =
    // 16.94 → 16 (floor), never 17
    const r2 = computePositionSize({
      mode: "shares",
      entry: 100.9,
      stop: 95,
      riskPercent: 1,
      base: 10000,
    });
    expect(r.size).toBe(20);
    expect(r2.size).toBe(16);
    expect(r2.riskPerUnit).toBe(5.9);
  });

  it("contracts: point value rides the math (ES-style 50/pt)", () => {
    const r = computePositionSize({
      mode: "contracts",
      entry: 6000,
      stop: 5990,
      riskPercent: 1,
      base: 100000,
      pointValue: 50,
    });
    // risk 1000; per-contract risk 10 × 50 = 500 → 2 contracts
    expect(r.size).toBe(2);
    expect(r.sizeLabel).toBe("contracts");
    expect(r.riskPerUnit).toBe(500);
    expect(r.notional).toBe(600000); // 2 × 6000 × 50
  });

  it("contracts: none-fit is honest when the budget covers less than one", () => {
    const r = computePositionSize({
      mode: "contracts",
      entry: 6000,
      stop: 5990,
      riskPercent: 0.1,
      base: 1000,
      pointValue: 50,
    });
    // risk 1 < 500 per contract → zero, honestly
    expect(r.size).toBe(0);
    expect(r.noneFit).toBe(true);
  });

  it("lots (forex): pip size + declared pip value, fractional, rounded DOWN", () => {
    const r = computePositionSize({
      mode: "lots",
      entry: 1.1050,
      stop: 1.1000,
      riskPercent: 1,
      base: 10000,
      pipSize: 0.0001,
      pipValue: 10, // per standard lot, user-declared in their currency
    });
    // risk 100; distance 0.0050 = 50 pips → 500/lot → 0.2 lots
    expect(r.size).toBe(0.2);
    expect(r.sizeLabel).toBe("lots");
    expect(r.riskPerUnit).toBe(500);
  });

  it("units (crypto): fractional, rounded DOWN to 6dp — never overstate covered risk", () => {
    const r = computePositionSize({
      mode: "units",
      entry: 50000,
      stop: 48000,
      riskPercent: 2,
      base: 10000,
    });
    // risk 200 / 2000 per unit = 0.1 exactly
    expect(r.size).toBe(0.1);
    expect(r.sizeLabel).toBe("units");
    expect(r.notional).toBe(5000);
    // downward: 200/1999 → 0.10005002... floor 6dp = 0.10005
    const r2 = computePositionSize({
      mode: "units",
      entry: 50000,
      stop: 48001,
      riskPercent: 2,
      base: 10000,
    });
    expect(r2.size).toBeLessThanOrEqual(200 / 1999);

    // fractional modes NEVER none-fit: a 0.1-unit size is a valid
    // size, not a failure (caught when the lint-dead `whole` flag
    // was re-read — units was wrongly whole:true)
    expect(r.noneFit).toBe(false);
  });
});

describe("computePositionSize — the honesty laws", () => {
  it("risk amount is exactly base × risk% (cent discipline on money outputs)", () => {
    const r = computePositionSize({
      mode: "shares",
      entry: 33.335,
      stop: 33.33,
      riskPercent: 1.5,
      base: 10333.335,
    });
    expect(r.riskAmount).toBe(155.0); // 10333.335 × 0.015 = 155.000025 → 155.0
  });

  it("entry == stop: no risk distance — honest error, never a divide by zero", () => {
    const r = computePositionSize({
      mode: "shares",
      entry: 100,
      stop: 100,
      riskPercent: 1,
      base: 10000,
    });
    expect(r.error).toBe("no-risk-distance");
    expect(r.size).toBe(0);
  });

  it("zero base or zero risk: the honest empty — no size invented", () => {
    expect(
      computePositionSize({ mode: "shares", entry: 100, stop: 95, riskPercent: 1, base: 0 })
        .error,).toBe("no-risk-budget");
    expect(
      computePositionSize({ mode: "shares", entry: 100, stop: 95, riskPercent: 0, base: 10000 })
        .error,).toBe("no-risk-budget");
  });

  it("negative inputs never produce a positive size (sanity law)", () => {
    const r = computePositionSize({
      mode: "shares",
      entry: 95,
      stop: 100,
      riskPercent: 1,
      base: 10000,
    });
    // distance is |entry−stop| — direction-agnostic (long or short risk)
    expect(r.size).toBe(20); // risk 100 / 5
    expect(r.riskPerUnit).toBe(5);
  });
});

describe("margin awareness ", () => {
  it("required margin = notional / declared leverage, cent discipline", () => {
    expect(requiredMargin(108000, 30)).toBe(3600);
    expect(requiredMargin(5000, 50)).toBe(100);
    expect(requiredMargin(1000, 3)).toBe(333.33); // cents, not 333.3333…
  });

  it("never fabricates — missing or non-positive leverage is null, no row", () => {
    expect(requiredMargin(108000, null)).toBeNull();
    expect(requiredMargin(108000, undefined)).toBeNull();
    expect(requiredMargin(108000, 0)).toBeNull();
    expect(requiredMargin(108000, -2)).toBeNull();
    expect(requiredMargin(108000, NaN)).toBeNull();
  });
});

describe("the float-noise floor ", () => {
  it("a decimal-exact budget is never eaten by subtraction error", () => {
    // 1.1 - 1.095 = 0.0050000000000001155 in doubles → perUnit
    // 500.0000000000115 → raw 0.01999999999999954. Before the fix
    // this floored to 0.01 lots; the honest answer is 0.02.
    const r = computePositionSize({
      mode: "lots",
      entry: 1.1,
      stop: 1.095,
      riskPercent: 1,
      base: 1000,
      pipSize: 0.0001,
      pipValue: 10,
    });
    expect(r.size).toBe(0.02);
    expect(r.notional).toBe(2200);
    expect(r.riskPerUnit).toBe(500);
  });

  it("a REAL remainder still floors down — the law is unchanged", () => {
    const r = computePositionSize({
      mode: "lots",
      entry: 1.1,
      stop: 1.095,
      riskPercent: 1,
      base: 999, // budget 9.99 → 0.01998 lots → 0.01 (true floor)
      pipSize: 0.0001,
      pipValue: 10,
    });
    expect(r.size).toBe(0.01);
  });

  it("whole modes keep the same protection", () => {
    // distance 4.0 with pointValue 50 → perUnit 200; budget 200 → 1
    const r = computePositionSize({
      mode: "contracts",
      entry: 6000,
      stop: 6004,
      riskPercent: 1,
      base: 20000,
      pointValue: 50,
    });
    expect(r.size).toBe(1);
  });
});
