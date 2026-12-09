/**
 * Receipt builders (slice-003, MPD §4/§47): the quarantine cap is
 * recorded in the payload, counts per reason class are complete
 * regardless of sampling, and truncation is flagged — never silent.
 */
import { describe, expect, it } from "vitest";
import {
  QUARANTINE_SAMPLE_CAP,
  buildQuarantineReceipt,
  buildWarnings,
} from "./receipt.js";
import type { StagedImport } from "./mapping.js";

function stagedWith(n: number, reason = "bad row"): Pick<StagedImport, "quarantined"> {
  return {
    quarantined: Array.from({ length: n }, (_, i) => ({
      rowIndex: i + 1,
      reasons: i % 2 === 0 ? [reason, "missing price"] : [reason],
      raw: { row: i },
    })),
  };
}

describe("buildQuarantineReceipt", () => {
  it("returns all samples when under the cap, never truncated", () => {
    const receipt = buildQuarantineReceipt(stagedWith(3));
    expect(receipt.cap).toBe(QUARANTINE_SAMPLE_CAP);
    expect(receipt.sampled).toHaveLength(3);
    expect(receipt.truncated).toBe(false);
  });

  it("caps samples at N but keeps complete per-reason counts", () => {
    const total = QUARANTINE_SAMPLE_CAP + 10;
    const receipt = buildQuarantineReceipt(stagedWith(total));
    expect(receipt.sampled).toHaveLength(QUARANTINE_SAMPLE_CAP);
    expect(receipt.truncated).toBe(true);
    // counts cover ALL rows: "bad row" appears once per row
    expect(receipt.reasonCounts["bad row"]).toBe(total);
  });

  it("honors a custom cap and records it in the payload (no silent approximation)", () => {
    const receipt = buildQuarantineReceipt(stagedWith(5), 2);
    expect(receipt.cap).toBe(2);
    expect(receipt.sampled).toHaveLength(2);
    expect(receipt.truncated).toBe(true);
    expect(receipt.reasonCounts).toEqual({ "bad row": 5, "missing price": 3 });
  });

  it("empty quarantine is an empty receipt, not a null", () => {
    const receipt = buildQuarantineReceipt({ quarantined: [] });
    expect(receipt).toEqual({
      cap: QUARANTINE_SAMPLE_CAP,
      sampled: [],
      truncated: false,
      reasonCounts: {},
    });
  });
});

describe("buildWarnings", () => {
  const mapping = {
    format: "csv" as const,
    columns: { ts: "Date" },
    dateFormat: { dayFirst: true },
    timezoneOffsetMinutes: 0,
    timeZone: "America/New_York",
  };

  it("records the date-order decision and the timezone assumption with its source", () => {
    const warnings = buildWarnings(
      { detected: "dayFirst", applied: "dayFirst" },
      mapping,
      "wizard",);
    expect(warnings).toEqual([
      { code: "date-order", message: "Timestamps interpreted day-first (detected: dayFirst)" },
      {
        code: "timezone",
        message: "Naive timestamps interpreted in America/New_York (wizard)",
      },
    ]);
  });

  it("timezone note falls back to UTC when the mapping carries no zone", () => {
    const warnings = buildWarnings(undefined, { ...mapping, timeZone: undefined }, "account-default");
    expect(warnings).toEqual([
      {
        code: "timezone",
        message: "Naive timestamps interpreted in UTC (account-default)",
      },
    ]);
  });
});
