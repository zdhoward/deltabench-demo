import { describe, expect, it } from "vitest";
import {
  balanceLineEvents,
  canonicalizeAmount,
  netCashFlows,
  runningBalanceLedger,
  type CashMovement,
} from "./compute";

/** the pure cash layer — the honesty law
 * is that a deposit is never profit and a withdrawal never a
 * loss; every pin here enforces some face of it. */
describe("cash movement canonicalization + ledger ", () => {
  it("canonicalizes the sign by kind — deposit/interest add, withdrawal removes", () => {
    expect(canonicalizeAmount("deposit", 500)).toBe(500);
    expect(canonicalizeAmount("interest", 1.25)).toBe(1.25);
    expect(canonicalizeAmount("withdrawal", 500)).toBe(-500);
  });

  it("rejects a non-positive magnitude — no zero or negative entries", () => {
    expect(() => canonicalizeAmount("deposit", 0)).toThrow();
    expect(() => canonicalizeAmount("withdrawal", -100)).toThrow();
    expect(() => canonicalizeAmount("deposit", Number.NaN)).toThrow();
  });

  it("the ledger carries the running balance per row, newest first", () => {
    const d1 = m("d1", "2026-01-01", 1000); // deposit +1000
    const w1 = m("w1", "2026-01-05", -250); // withdrawal −250
    const i1 = m("i1", "2026-01-10", 5); // interest +5
    const rows = runningBalanceLedger([i1, w1, d1]); // shuffle in
    expect(rows.map((r) => r.movement.id)).toEqual(["i1", "w1", "d1"]);
    expect(rows.map((r) => r.runningBalance)).toEqual([755, 750, 1000]);
  });

  it("same-timestamp movements are deterministic by id — the ledger is stable", () => {
    const a = m("a", "2026-01-01", 100);
    const b = m("b", "2026-01-01", -40);
    const rows = runningBalanceLedger([b, a]);
    expect(rows[0]!.runningBalance).toBe(60); // b applied second
    expect(rows[1]!.runningBalance).toBe(100);
  });

  it("netCashFlows sums the signed amounts — the flows figure, never P&L", () => {
    expect(
      netCashFlows([m("a", "2026-01-01", 1000), m("b", "2026-01-02", -250)]),).toBe(750);
    expect(netCashFlows([])).toBe(0);
  });

  it("the balance line merges trade P&L and cash movements by timestamp", () => {
    const events = balanceLineEvents(
      [{ exitTs: new Date("2026-01-03T15:00:00Z"), netPnl: 200 }],
      [m("d", "2026-01-01", 1000)],);
    expect(events).toHaveLength(2);
    expect(events[0]!.delta).toBe(1000); // the deposit first (earlier ts)
    expect(events[1]!.delta).toBe(200); // then the trade's P&L
  });
});

function m(id: string, ts: string, amount: number): CashMovement {
  return {
    id,
    accountId: "acct",
    ts: new Date(`${ts}T12:00:00Z`),
    kind: amount >= 0 ? "deposit" : "withdrawal",
    amount,
    currency: "USD",
    note: null,
  };
}
