import { describe, it, expect } from "vitest";
import { derivePositions } from "./matcher.js";
import type { Fill } from "./types.js";

function fill(p: Omit<Partial<Fill>, "ts"> & { ts: string; side: "buy" | "sell"; qty: number; price: number }): Fill {
  return {
    id: p.id ?? Math.random().toString(36).slice(2),
    accountId: "acct1",
    instrument: "AAPL@NASDAQ",
    ts: new Date(p.ts),
    side: p.side,
    qty: p.qty,
    price: p.price,
    commission: p.commission ?? 0,
    fees: p.fees ?? 0,
    stopPrice: p.stopPrice,
    strategyId: null,
      strategyVersionId: null,
    seq: p.seq ?? 0,
    source: "manual",
  };
}

describe("FIFO matcher", () => {
  it("simple round trip: buy 100, sell 100 → one closed long trade", () => {
    const r = derivePositions([
      fill({ ts: "2026-01-05T14:30:00Z", side: "buy", qty: 100, price: 50 }),
      fill({ ts: "2026-01-05T15:00:00Z", side: "sell", qty: 100, price: 51 }),
    ]);
    expect(r.positions).toHaveLength(1);
    expect(r.positions[0]!.status).toBe("closed");
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]!.netPnl).toBeCloseTo(100, 6); // 1.00 × 100
    expect(r.trades[0]!.direction).toBe("long");
  });

  it("short round trip works permissively (sell first)", () => {
    const r = derivePositions([
      fill({ ts: "2026-01-05T14:30:00Z", side: "sell", qty: 10, price: 100 }),
      fill({ ts: "2026-01-05T15:00:00Z", side: "buy", qty: 10, price: 98 }),
    ]);
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]!.direction).toBe("short");
    expect(r.trades[0]!.netPnl).toBeCloseTo(20, 6); // short profit
  });

  it("FIFO across multiple entry lots with partial closes", () => {
    const r = derivePositions([
      fill({ ts: "2026-01-05T14:00:00Z", side: "buy", qty: 100, price: 50 }),
      fill({ ts: "2026-01-05T14:10:00Z", side: "buy", qty: 100, price: 52 }),
      fill({ ts: "2026-01-05T15:00:00Z", side: "sell", qty: 150, price: 54 }),
      fill({ ts: "2026-01-05T15:30:00Z", side: "sell", qty: 50, price: 53 }),
    ]);
    expect(r.trades).toHaveLength(3); // 100@50, 50@52 from first close; 50@52 second
    expect(r.positions).toHaveLength(1);
    expect(r.positions[0]!.status).toBe("closed");
    // lot 1: (54-50)*100 = 400 ; lot2a: (54-52)*50 = 100 ; lot2b: (53-52)*50 = 50
    const total = r.trades.reduce((s, t) => s + t.netPnl, 0);
    expect(total).toBeCloseTo(550, 6);
  });

  it("reversal: close and flip direction in one fill", () => {
    const r = derivePositions([
      fill({ ts: "2026-01-05T14:00:00Z", side: "buy", qty: 100, price: 50 }),
      fill({ ts: "2026-01-05T15:00:00Z", side: "sell", qty: 150, price: 51 }),
      fill({ ts: "2026-01-05T16:00:00Z", side: "buy", qty: 50, price: 50 }),
    ]);
    expect(r.positions).toHaveLength(2);
    expect(r.positions[0]!.status).toBe("closed");
    expect(r.positions[0]!.direction).toBe("long");
    expect(r.positions[1]!.direction).toBe("short");
    expect(r.positions[1]!.status).toBe("closed");
    expect(r.trades).toHaveLength(2);
  });

  it("same-ts fills resolve by seq", () => {
    const r = derivePositions([
      { ...fill({ ts: "2026-01-05T14:00:00Z", side: "sell", qty: 100, price: 51 }), seq: 1 },
      { ...fill({ ts: "2026-01-05T14:00:00Z", side: "buy", qty: 100, price: 50 }), seq: 0 },
    ]);
    // seq 0 (buy) must be treated as first → long trade, +100
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]!.direction).toBe("long");
    expect(r.trades[0]!.netPnl).toBeCloseTo(100, 6);
  });

  it("open position remains open with correct avg entry", () => {
    const r = derivePositions([
      fill({ ts: "2026-01-05T14:00:00Z", side: "buy", qty: 100, price: 50 }),
      fill({ ts: "2026-01-05T14:30:00Z", side: "buy", qty: 100, price: 52 }),
    ]);
    expect(r.positions).toHaveLength(1);
    expect(r.positions[0]!.status).toBe("open");
    expect(r.positions[0]!.qtyOpen).toBe(200);
    expect(r.positions[0]!.avgEntry).toBeCloseTo(51, 6);
    expect(r.trades).toHaveLength(0);
  });

  it("R-multiple uses entry-time stop (DIVE3 stop priority: fill stop)", () => {
    const r = derivePositions([
      fill({ ts: "2026-01-05T14:00:00Z", side: "buy", qty: 100, price: 50, stopPrice: 49 }),
      fill({ ts: "2026-01-05T15:00:00Z", side: "sell", qty: 100, price: 51 }),
    ]);
    const t = r.trades[0]!;
    expect(t.initialRisk).toBeCloseTo(100, 6); // |50-49|×100
    expect(t.rMultiple).toBeCloseTo(1.0, 6);
  });

  it("R-multiple is null when stop unknown (never guessed)", () => {
    const r = derivePositions([
      fill({ ts: "2026-01-05T14:00:00Z", side: "buy", qty: 100, price: 50 }),
      fill({ ts: "2026-01-05T15:00:00Z", side: "sell", qty: 100, price: 51 }),
    ]);
    expect(r.trades[0]!.rMultiple).toBeNull();
    expect(r.trades[0]!.initialRisk).toBeNull();
  });

  it("fees allocated pro-rata across lots", () => {
    const r = derivePositions([
      { ...fill({ ts: "2026-01-05T14:00:00Z", side: "buy", qty: 100, price: 50 }), commission: 10 },
      { ...fill({ ts: "2026-01-05T14:05:00Z", side: "buy", qty: 100, price: 50 }), commission: 10 },
      { ...fill({ ts: "2026-01-05T15:00:00Z", side: "sell", qty: 100, price: 51 }), commission: 0 },
      { ...fill({ ts: "2026-01-05T15:05:00Z", side: "sell", qty: 100, price: 51 }), commission: 0 },
    ]);
    // each lot trade carries its own $10 commission; gross 100 each → net 90 each
    expect(r.trades[0]!.netPnl).toBeCloseTo(90, 6);
    expect(r.trades[1]!.netPnl).toBeCloseTo(90, 6);
  });

  it("futures multiplier via pointValue", () => {
    const instruments = new Map([
      ["ES@CME", { symbol: "ES@CME", assetClass: "futures" as const, currency: "USD", pointValue: 50, isStub: false }],
    ]);
    const r = derivePositions(
      [
        { ...fill({ ts: "2026-01-05T14:00:00Z", side: "buy", qty: 2, price: 5000 }), instrument: "ES@CME" },
        { ...fill({ ts: "2026-01-05T15:00:00Z", side: "sell", qty: 2, price: 5010 }), instrument: "ES@CME" },
      ],
      { instruments },);
    // 10 pts × 50 × 2 = 1000
    expect(r.trades[0]!.netPnl).toBeCloseTo(1000, 6);
  });

  it("idempotent: same fills → same trades", () => {
    const fills = [
      fill({ ts: "2026-01-05T14:00:00Z", side: "buy", qty: 100, price: 50 }),
      fill({ ts: "2026-01-05T15:00:00Z", side: "sell", qty: 100, price: 51 }),
    ];
    const a = derivePositions(fills);
    const b = derivePositions(fills);
    expect(a.trades).toEqual(b.trades);
    expect(a.positions).toEqual(b.positions);
  });

  it("separate instruments/accounts never cross", () => {
    const f1 = fill({ ts: "2026-01-05T14:00:00Z", side: "buy", qty: 100, price: 50 });
    const f2 = { ...f1, instrument: "MSFT@NASDAQ" };
    const r = derivePositions([f1, f2]);
    expect(r.positions).toHaveLength(2);
    expect(r.positions.every((p) => p.status === "open")).toBe(true);
  });
});
