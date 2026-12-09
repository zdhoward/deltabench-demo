import { createHash } from "node:crypto";
import { canonicalSymbol } from "../domain/instruments.js";
import type { Position, Trade } from "../domain/types.js";

function hash32(parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

/** Content-derived, stable trade IDs that survive earlier/overlapping imports. */
export function stableTradeIds(
  accountId: string,
  trades: Trade[],
): Map<string, string> {
  const tuple = (t: Trade) =>
    hash32([
      canonicalSymbol(t.instrument),
      t.direction,
      t.entryTs.toISOString(),
      t.exitTs.toISOString(),
      String(t.qty),
      String(t.entryPrice),
      String(t.exitPrice),
    ]);
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const t of trades) {
    const h = tuple(t);
    const occ = seen.get(h) ?? 0;
    seen.set(h, occ + 1);
    out.set(t.id, `${accountId}:t:${h}:${occ}`);
  }
  return out;
}

/** Content-derived, stable position IDs keyed on symbol|direction|openedAt. */
export function stablePositionIds(
  accountId: string,
  positions: Pick<Position, "id" | "instrument" | "direction" | "openedAt">[],
): Map<string, string> {
  const tuple = (p: Pick<Position, "instrument" | "direction" | "openedAt">) =>
    hash32([
      canonicalSymbol(p.instrument),
      p.direction,
      p.openedAt.toISOString(),
    ]);
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const p of positions) {
    const h = tuple(p);
    const occ = seen.get(h) ?? 0;
    seen.set(h, occ + 1);
    out.set(p.id, `${accountId}:p:${h}:${occ}`);
  }
  return out;
}
