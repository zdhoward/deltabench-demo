/**
 * Row dedup keys (DECISIONS §5, as amended 2026-09-30 by the CEO):
 * content plus the occurrence index among identical rows in the file
 * — never the row's position. A wider re-export that adds earlier
 * rows produces the same keys for the overlapping rows, so they dedup
 * correctly, while two genuinely identical fills in one file (real
 * partial fills) get distinct keys via `occ` and are both kept.
 * Commission/fees segments are included only when the mapping maps
 * those columns.
 */
import { createHash } from "node:crypto";
import { canonicalSymbol } from "../domain/instruments.js";

export interface DedupFillLike {
  ts: Date;
  instrument: string;
  side: string;
  qty: number;
  price: number;
  commission: number;
  fees: number;
}

export function contentDedupKeys(
  accountId: string,
  fills: DedupFillLike[],
  mapped: { commission: boolean; fees: boolean },): string[] {
  const seen = new Map<string, number>();
  return fills.map((f) => {
    const tuple = [
      accountId,
      f.ts.toISOString(),
      canonicalSymbol(f.instrument),
      f.side,
      String(f.qty),
      String(f.price),
      mapped.commission ? `c=${String(f.commission)}` : "",
      mapped.fees ? `f=${String(f.fees)}` : "",
    ].join("|");
    const occ = seen.get(tuple) ?? 0;
    seen.set(tuple, occ + 1);
    return createHash("sha256").update(`${tuple}|${occ}`).digest("hex");
  });
}
