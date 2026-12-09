import { describe, expect, it } from "vitest";
import { validateNumericClaims } from "./numeric-validator.js";

describe("validateNumericClaims guardrail", () => {
  it("passes when every numeric token is grounded in the deterministic allowlist", () => {
    const prose =
      "Across 147 closed trades, net P&L is +$4,326.98 with a 59.7% win rate and 1.79 profit factor. Skipping 10 chased-entry trades recovers $1,905.00.";
    const res = validateNumericClaims(prose, [147, 4326.98, 0.597, 1.79, 10, -1905]);
    expect(res.valid).toBe(true);
    expect(res.checkedCount).toBe(6);
    expect(res.violations).toEqual([]);
  });

  it("rejects hallucinated numbers not present in the context pack", () => {
    const prose =
      "Across 147 closed trades, net P&L is +$9,850.00 with a 74.2% win rate.";
    const res = validateNumericClaims(prose, [147, 4326.98, 0.597]);
    expect(res.valid).toBe(false);
    expect(res.violations.map((v) => v.rawToken)).toEqual(["+$9,850.00", "74.2%"]);
  });
});
