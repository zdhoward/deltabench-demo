/**
 * Holding timeline pin : the replay's
 * final state MUST equal the shipped derivation's outputs on the
 * same fills (the drift law — a matcher change that breaks parity
 * is a build break), and the per-fill snapshots carry the exact
 * own-data math: weighted avg on adds (partial closes don't move
 * it), FIFO realized with fees, reversal handling, and the
 * own-mark unrealized.
 */
import { describe, expect, it } from "vitest";
import { derivePositions } from "../domain/matcher.js";
import { holdingTimeline, type TimelineFillInput } from "./holding-timeline.js";

let seq = 0;
function fill(
  ts: string,
  side: "buy" | "sell",
  qty: number,
  price: number,
  commission = 0,): TimelineFillInput {
  return {
    ts: new Date(ts),
    seq: seq++,
    side,
    qty,
    price,
    commission,
    fees: 0,
  };
}

describe("holdingTimeline ", () => {
  it("the AAPL fixture shape: round trip, two adds, weighted avg, own-mark unrealized", () => {
    const fills = [
      fill("2025-09-02T10:00:00Z", "buy", 4, 95),
      fill("2025-09-02T10:05:00Z", "sell", 4, 99),
      fill("2025-09-03T10:00:00Z", "buy", 10, 100),
      fill("2025-09-03T10:05:00Z", "buy", 10, 110),
    ];
    const t = holdingTimeline(fills);
    expect(t.points).toHaveLength(4);

    // after the round trip: flat, realized +16 net (4 × (99-95))
    expect(t.points[1]!.openQty).toBe(0);
    expect(t.points[1]!.avgCost).toBeNull();
    expect(t.points[1]!.unrealized).toBeNull();
    expect(t.points[1]!.realizedNet).toBe(16);

    // after the first add: 10 @ 100
    expect(t.points[2]!.openQty).toBe(10);
    expect(t.points[2]!.avgCost).toBe(100);
    expect(t.points[2]!.unrealized).toBe(0); // own mark = the fill itself

    // after the second add: weighted avg (10×100 + 10×110)/20 = 105
    expect(t.points[3]!.openQty).toBe(20);
    expect(t.points[3]!.avgCost).toBe(105);
    expect(t.points[3]!.unrealized).toBe(100); // (110 - 105) × 20
    expect(t.points[3]!.realizedNet).toBe(16);

    expect(t.openQty).toBe(20);
    expect(t.avgCost).toBe(105);
    expect(t.realizedNet).toBe(16);
  });

  it("the MSFT fixture shape: open short, unrealized honestly 0 at its own entry", () => {
    const t = holdingTimeline([fill("2025-09-04T10:00:00Z", "sell", 5, 200)]);
    expect(t.points[0]!.openQty).toBe(-5);
    expect(t.points[0]!.avgCost).toBe(200);
    expect(t.points[0]!.unrealized).toBe(0);
    expect(t.realizedNet).toBe(0);
  });

  it("partial close does not move the cost basis; FIFO realized accrues", () => {
    const fills = [
      fill("2025-01-01T10:00:00Z", "buy", 10, 100),
      fill("2025-01-02T10:00:00Z", "sell", 4, 104), // realizes 4×4=16, avg stays 100
      fill("2025-01-03T10:00:00Z", "sell", 2, 98), // realizes 2×(-2)=-4 → 12
    ];
    const t = holdingTimeline(fills);
    expect(t.points[1]!.avgCost).toBe(100);
    expect(t.points[1]!.realizedNet).toBe(16);
    expect(t.points[2]!.avgCost).toBe(100);
    expect(t.points[2]!.openQty).toBe(4);
    expect(t.points[2]!.realizedNet).toBe(12);
  });

  it("reversal: close-and-flip at the fill price, the remainder opens opposite", () => {
    const fills = [
      fill("2025-01-01T10:00:00Z", "buy", 10, 100),
      fill("2025-01-02T10:00:00Z", "sell", 15, 110), // closes 10 (+100 net), flips short 5 @ 110
    ];
    const t = holdingTimeline(fills);
    expect(t.points[1]!.openQty).toBe(-5);
    expect(t.points[1]!.avgCost).toBe(110);
    expect(t.points[1]!.realizedNet).toBe(100);
    expect(t.openQty).toBe(-5);
    expect(t.avgCost).toBe(110);
  });

  it("fees ride the realized net pro-rata (lot + closing fill)", () => {
    const fills = [
      fill("2025-01-01T10:00:00Z", "buy", 10, 100, 2), // $2 entry commission
      fill("2025-01-02T10:00:00Z", "sell", 10, 110, 3), // $3 exit commission
    ];
    const t = holdingTimeline(fills);
    // gross 100 − 5 fees = 95
    expect(t.realizedNet).toBe(95);
  });

  it("short covering: the sign convention reads correctly", () => {
    const fills = [
      fill("2025-01-01T10:00:00Z", "sell", 5, 200), // short open
      fill("2025-01-02T10:00:00Z", "buy", 5, 190), // cover: +50 realized
    ];
    const t = holdingTimeline(fills);
    expect(t.points[1]!.realizedNet).toBe(50);
    expect(t.points[1]!.openQty).toBe(0);
    expect(t.points[1]!.avgCost).toBeNull();
  });

  it("PARITY PIN: final state equals derivePositions on the same fills (the drift law)", () => {
    // the AAPL fixture + a cover — covers open→closed→re-open shapes
    const raw = [
      { ts: "2025-09-02T10:00:00Z", side: "buy" as const, qty: 4, price: 95 },
      { ts: "2025-09-02T10:05:00Z", side: "sell" as const, qty: 4, price: 99 },
      { ts: "2025-09-03T10:00:00Z", side: "buy" as const, qty: 10, price: 100 },
      { ts: "2025-09-03T10:05:00Z", side: "buy" as const, qty: 10, price: 110 },
    ];
    let s = 0;
    const domainFills = raw.map((r) => ({
      id: `f-${s}`,
      accountId: "a",
      instrument: "AAPL",
      ts: new Date(r.ts),
      side: r.side,
      qty: r.qty,
      price: r.price,
      commission: 0,
      fees: 0,
      strategyId: null,
      strategyVersionId: null,
      seq: s++,
      source: "import" as const,
    }));
    const timelineInput = domainFills.map((f) => ({
      ts: f.ts,
      seq: f.seq,
      side: f.side,
      qty: f.qty,
      price: f.price,
      commission: f.commission,
      fees: f.fees,
    }));

    const { positions, trades } = derivePositions(domainFills);
    const t = holdingTimeline(timelineInput);

    const open = positions.find((p) => p.status === "open");
    expect(open).toBeDefined();
    // the matcher's qtyOpen is absolute; the timeline's openQty is
    // signed (direction rides the snapshot) — compare like-for-like
    expect(t.openQty).toBe(open!.direction === "short" ? -open!.qtyOpen : open!.qtyOpen);
    expect(t.avgCost).toBe(open!.avgEntry);
    const realizedFromTrades = trades.reduce((sum, tr) => sum + tr.netPnl, 0);
    expect(t.realizedNet).toBe(realizedFromTrades);

    // the reversal shape too
    const revRaw = [
      { ts: "2025-01-01T10:00:00Z", side: "buy" as const, qty: 10, price: 100 },
      { ts: "2025-01-02T10:00:00Z", side: "sell" as const, qty: 15, price: 110 },
    ];
    let s2 = 0;
    const revFills = revRaw.map((r) => ({
      id: `g-${s2}`,
      accountId: "a",
      instrument: "AAPL",
      ts: new Date(r.ts),
      side: r.side,
      qty: r.qty,
      price: r.price,
      commission: 0,
      fees: 0,
      strategyId: null,
      strategyVersionId: null,
      seq: s2++,
      source: "import" as const,
    }));
    const rev = derivePositions(revFills);
    const revOpen = rev.positions.find((p) => p.status === "open");
    expect(revOpen).toBeDefined();
    expect(revOpen!.direction).toBe("short"); // the flip landed
    const rt = holdingTimeline(
      revFills.map((f) => ({
        ts: f.ts,
        seq: f.seq,
        side: f.side,
        qty: f.qty,
        price: f.price,
        commission: f.commission,
        fees: f.fees,
      })),);
    expect(rt.openQty).toBe(-revOpen!.qtyOpen);
    expect(rt.avgCost).toBe(revOpen!.avgEntry);
    expect(rt.realizedNet).toBe(
      rev.trades.reduce((sum, tr) => sum + tr.netPnl, 0),);
  });

  it("honest empty: no fills → empty timeline, flat final state", () => {
    const t = holdingTimeline([]);
    expect(t.points).toEqual([]);
    expect(t.openQty).toBe(0);
    expect(t.avgCost).toBeNull();
    expect(t.realizedNet).toBe(0);
  });
});
