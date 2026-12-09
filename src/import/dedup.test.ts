import { describe, expect, it } from "vitest";
import { contentDedupKeys } from "./dedup.js";

function fill(overrides: Partial<Record<string, string | number | Date>> = {}) {
  return {
    ts: new Date("2025-10-01T13:31:05.000Z"),
    instrument: "ES 12-25",
    side: "buy",
    qty: 1,
    price: 6000,
    commission: 2.04,
    fees: 0,
    ...overrides,
  } as {
    ts: Date;
    instrument: string;
    side: string;
    qty: number;
    price: number;
    commission: number;
    fees: number;
  };
}

describe("contentDedupKeys (DECISIONS §5 as amended 2026-09-30)", () => {
  it("is position-independent: earlier different rows don't shift the keys", () => {
    const nine = Array.from({ length: 9 }, (_, i) =>
      fill({ ts: new Date(`2025-10-01T13:3${i}:05.000Z`) }),);
    const alone = contentDedupKeys("acct", nine, { commission: true, fees: false });
    // the wider export: 4 earlier DIFFERENT rows before the same 9
    const earlier = Array.from({ length: 4 }, (_, i) =>
      fill({ ts: new Date(`2025-09-01T13:3${i}:05.000Z`), price: 5990 }),);
    const wider = contentDedupKeys("acct", [...earlier, ...nine], {
      commission: true,
      fees: false,
    });
    expect(wider.slice(4)).toEqual(alone);
  });

  it("gives two identical fills two distinct keys (occ 0 and 1)", () => {
    const a = fill();
    const b = fill();
    const keys = contentDedupKeys("acct", [a, b], { commission: true, fees: false });
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("includes commission in the key only when mapped", () => {
    const base = fill();
    const changed = fill({ commission: 9.99 });
    const withCommission = [
      contentDedupKeys("acct", [base], { commission: true, fees: false })[0],
      contentDedupKeys("acct", [changed], { commission: true, fees: false })[0],
    ];
    const withoutCommission = [
      contentDedupKeys("acct", [base], { commission: false, fees: false })[0],
      contentDedupKeys("acct", [changed], { commission: false, fees: false })[0],
    ];
    expect(withCommission[0]).not.toBe(withCommission[1]);
    expect(withoutCommission[0]).toBe(withoutCommission[1]);
  });

  it("is stable across calls and accounts differ", () => {
    const a = fill();
    const k1 = contentDedupKeys("acct-a", [a], { commission: true, fees: false });
    const k2 = contentDedupKeys("acct-a", [a], { commission: true, fees: false });
    const other = contentDedupKeys("acct-b", [a], { commission: true, fees: false });
    expect(k1).toEqual(k2);
    expect(k1[0]).not.toBe(other[0]);
  });
});
