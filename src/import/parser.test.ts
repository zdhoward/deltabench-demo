import { describe, expect, it } from "vitest";
import { parseDate } from "./parser.js";

describe("parseDate (slash dates)", () => {
  it("parses NT8 single-digit hours with AM/PM", () => {
    expect(parseDate("10/1/2025 9:31:05 AM")).toEqual({
      date: new Date("2025-10-01T09:31:05Z"),
      ambiguous: true,
    });
    expect(parseDate("10/2/2025 1:30:00 PM")).toEqual({
      date: new Date("2025-10-02T13:30:00Z"),
      ambiguous: true,
    });
    expect(parseDate("10/3/2025 12:05:00 AM")).toEqual({
      date: new Date("2025-10-03T00:05:00Z"),
      ambiguous: true,
    });
  });

  it("keeps two-digit hours unchanged", () => {
    expect(parseDate("10/2/2025 11:05:00 AM")).toEqual({
      date: new Date("2025-10-02T11:05:00Z"),
      ambiguous: true,
    });
    expect(parseDate("10/2/2025 11:05:00 PM")).toEqual({
      date: new Date("2025-10-02T23:05:00Z"),
      ambiguous: true,
    });
  });

  it("rejects impossible dates instead of rolling over", () => {
    expect(parseDate("13/10/2025 10:00:00")).toBeNull();
    expect(parseDate("10/32/2025 10:00:00")).toBeNull();
  });

  it("parses a date-only slash value as midnight", () => {
    expect(parseDate("01/15/2025", { dayFirst: false })?.date.toISOString()).toBe(
      "2025-01-15T00:00:00.000Z",);
  });

  it("parses day-first when forced", () => {
    const parsed = parseDate("13/10/2025 10:00:00", { dayFirst: true });
    expect(parsed?.date.toISOString()).toBe("2025-10-13T10:00:00.000Z");
  });
});
