import { createHash as nodeCreateHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createHash as shimCreateHash } from "./node-crypto.js";

describe("browser node:crypto SHA-256 shim", () => {
  const cases = [
    "",
    "abc",
    "DeltaBench FIFO matching — cent-exact money math",
    "a".repeat(55),
    "a".repeat(56),
    "a".repeat(64),
    "a".repeat(1000),
    "ES@CME|2025-10-01T14:31:00.000Z|buy|2|6000.25|0",
  ];

  for (const input of cases) {
    it(`matches Node SHA-256 for length ${input.length}`, () => {
      const expected = nodeCreateHash("sha256").update(input).digest("hex");
      const actual = shimCreateHash("sha256").update(input).digest("hex");
      expect(actual).toBe(expected);
    });
  }

  it("supports multi-chunk update()", () => {
    const expected = nodeCreateHash("sha256").update("part1:").update("part2").digest("hex");
    const actual = shimCreateHash("sha256").update("part1:").update("part2").digest("hex");
    expect(actual).toBe(expected);
  });
});
