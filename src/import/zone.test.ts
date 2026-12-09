import { describe, expect, it } from "vitest";
import { zonedWallTimeToUtc } from "./zone.js";

describe("zonedWallTimeToUtc", () => {
  it("converts NY wall time DST-correctly (EDT in October)", () => {
    const oct = zonedWallTimeToUtc(
      new Date("2025-10-01T09:31:05Z"),
      "America/New_York",);
    expect(oct.toISOString()).toBe("2025-10-01T13:31:05.000Z");
  });

  it("converts NY wall time in January (EST)", () => {
    const jan = zonedWallTimeToUtc(
      new Date("2025-01-15T09:31:05Z"),
      "America/New_York",);
    expect(jan.toISOString()).toBe("2025-01-15T14:31:05.000Z");
  });
});
