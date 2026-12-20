/**
 * Import receipt builders (MPD §4 "Import / provenance receipts",
 * §23, §54): the receipt is persisted ON THE RUN at commit, so every
 * analytical result can later answer "where did this number come
 * from". Receipts for imports only (dataset/backtest/export receipts
 * are later phases). No silent approximation (§47): the quarantine
 * cap is part of the payload itself.
 */
import type { Mapping, StagedImport } from "./mapping.js";

/** How many quarantined rows are persisted verbatim per run; counts
 * per reason class are always complete regardless of this cap. Small
 * by design (slice-003 acceptance: "capped, documented persistence"). */
export const QUARANTINE_SAMPLE_CAP = 25;

export interface QuarantinedSample {
  rowIndex: number;
  reasons: string[];
  raw: Record<string, unknown>;
}

export interface QuarantineReceipt {
  /** The cap this receipt was built with — recorded in the receipt
   * itself so truncation is visible, never silent. */
  cap: number;
  /** Verbatim sample rows (≤ cap), first-invalid-first. */
  sampled: QuarantinedSample[];
  /** True when quarantined rows exceeded the cap and only samples
   * were persisted. */
  truncated: boolean;
  /** Complete counts per reason class across ALL quarantined rows
   * (not just the sampled ones). */
  reasonCounts: Record<string, number>;
}

export interface ReceiptWarning {
  code: string;
  message: string;
}

/** Where the applied timezone came from, recorded on the run. */
export type TimezoneSource = "wizard" | "account-default";

/** The exact normalization rules applied to this run (MPD §4
 * "normalization rules" + "timezone assumptions"). */
export interface MappingSnapshot {
  /** "nt8", "generic", or the id of the import preset applied */
  sourceFormat: string;
  headerSignature: string;
  /** The exact mapping the staging engine used — column mapping,
   * date format, timezone — so one-off wizard imports are as
   * traceable as profile imports. */
  mapping: Mapping;
  timezoneSource: TimezoneSource;
}

export function buildQuarantineReceipt(
  staged: Pick<StagedImport, "quarantined">,
  cap: number = QUARANTINE_SAMPLE_CAP,): QuarantineReceipt {
  const reasonCounts: Record<string, number> = {};
  for (const row of staged.quarantined) {
    for (const reason of row.reasons) {
      reasonCounts[reason] = (reasonCounts[reason] ?? 0) + 1;
    }
  }
  return {
    cap,
    sampled: staged.quarantined.slice(0, cap).map((q) => ({
      rowIndex: q.rowIndex,
      reasons: q.reasons,
      raw: q.raw,
    })),
    truncated: staged.quarantined.length > cap,
    reasonCounts,
  };
}

/** Normalization notes the engine already knows, recorded instead of
 * inferred later: the date-order decision and the timezone
 * assumption (with its source). */
export function buildWarnings(
  dateOrder: { detected: string; applied: "dayFirst" | "monthFirst" } | undefined,
  mapping: Mapping,
  timezoneSource: TimezoneSource,): ReceiptWarning[] {
  const warnings: ReceiptWarning[] = [];
  if (dateOrder) {
    warnings.push({
      code: "date-order",
      message:
        `Timestamps interpreted ${dateOrder.applied === "dayFirst" ? "day-first" : "month-first"}` +
        ` (detected: ${dateOrder.detected})`,
    });
  }
  const zone = mapping.timeZone ?? "UTC";
  warnings.push({
    code: "timezone",
    message: `Naive timestamps interpreted in ${zone} (${timezoneSource})`,
  });
  return warnings;
}
