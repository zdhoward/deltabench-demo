import { describe, expect, it } from "vitest";
import type { BacktestBar } from "../../backtest/engine.js";
import { buildInitialPersonaStates } from "../data-store.js";
import {
  chartWindow,
  dailyExcursion,
  expectedTradingDays,
  fillLadder,
  fillRole,
  localStamp,
  neighbours,
  orderedTradeIds,
  positionFills,
  signedPips,
  tradeChartBars,
} from "./model.js";

const at = (iso: string) => new Date(iso);

function bar(date: string, low: number, high: number): BacktestBar {
  return { date, open: low, high, low, close: high, volume: 1 };
}

describe("fillLadder", () => {
  it("tracks the running position and adds each trade's net P&L once its exit fill passes", () => {
    const rows = fillLadder(
      [
        { id: "b", ts: at("2025-09-02T15:00:00Z"), side: "sell", qty: 1, price: 101, commission: 1, fees: 0 },
        { id: "a", ts: at("2025-09-02T14:00:00Z"), side: "buy", qty: 2, price: 100, commission: 1, fees: 0 },
        { id: "c", ts: at("2025-09-02T16:00:00Z"), side: "sell", qty: 1, price: 99, commission: 1, fees: 0 },
      ],
      0,
      [
        { id: "t2", exitTs: at("2025-09-02T16:00:00Z"), netPnl: -1.5 },
        { id: "t1", exitTs: at("2025-09-02T15:00:00Z"), netPnl: 0.5 },
      ],
    );
    expect(rows.map((r) => [r.id, r.position, r.realized, r.closedTradeIds])).toEqual([
      ["a", 2, 0, []],
      ["b", 1, 0.5, ["t1"]],
      ["c", 0, -1, ["t2"]],
    ]);
  });
});

describe("neighbours and ordering", () => {
  it("orders by exit time and finds the previous and next trade", () => {
    const ids = orderedTradeIds([
      { id: "z", exitTs: at("2025-09-03T00:00:00Z") },
      { id: "y", exitTs: at("2025-09-01T00:00:00Z") },
      { id: "x", exitTs: at("2025-09-03T00:00:00Z") },
    ]);
    expect(ids).toEqual(["y", "x", "z"]);
    expect(neighbours(ids, "x")).toEqual({ prev: "y", next: "z" });
    expect(neighbours(ids, "y")).toEqual({ prev: null, next: "x" });
    expect(neighbours(ids, "missing")).toEqual({ prev: null, next: null });
  });
});

describe("positionFills and fillRole", () => {
  it("keeps only the position's instrument inside its open window", () => {
    const base = { accountId: "a", commission: 0, fees: 0, strategyId: null, strategyVersionId: null, seq: 0, source: "import" as const };
    const fills = [
      { ...base, id: "1", instrument: "ES@CME", ts: at("2025-09-02T14:00:00Z"), side: "buy" as const, qty: 1, price: 1 },
      { ...base, id: "2", instrument: "NQ@CME", ts: at("2025-09-02T14:30:00Z"), side: "buy" as const, qty: 1, price: 1 },
      { ...base, id: "3", instrument: "ES@CME", ts: at("2025-09-02T15:00:00Z"), side: "sell" as const, qty: 1, price: 1 },
      { ...base, id: "4", instrument: "ES@CME", ts: at("2025-09-03T15:00:00Z"), side: "buy" as const, qty: 1, price: 1 },
    ];
    const out = positionFills(fills, {
      instrument: "ES@CME",
      openedAt: at("2025-09-02T14:00:00Z"),
      closedAt: at("2025-09-02T15:00:00Z"),
    });
    expect(out.map((f) => f.id)).toEqual(["1", "3"]);
    const trade = { entryTs: at("2025-09-02T14:00:00Z"), exitTs: at("2025-09-02T15:00:00Z") };
    expect(fillRole(at("2025-09-02T14:00:00Z"), trade)).toBe("entry");
    expect(fillRole(at("2025-09-02T15:00:00Z"), trade)).toBe("exit");
    expect(fillRole(at("2025-09-02T14:30:00Z"), trade)).toBe("");
  });
});

describe("signedPips and localStamp", () => {
  it("signs pips by direction and gives null for non-forex", () => {
    expect(signedPips({ instrument: "EURUSD@FX", direction: "short", entryPrice: 1.1, exitPrice: 1.105 })).toBe(-50);
    expect(signedPips({ instrument: "ES@CME", direction: "long", entryPrice: 1, exitPrice: 2 })).toBeNull();
  });

  it("renders the account-local date and time", () => {
    expect(localStamp(at("2025-09-02T14:05:00Z"), "America/New_York")).toEqual({ date: "2025-09-02", time: "10:05" });
  });
});

describe("chart window and trading days", () => {
  it("pads the window and counts weekdays only", () => {
    expect(chartWindow("2025-09-02", "2025-09-08", 3)).toEqual({ from: "2025-08-30", to: "2025-09-11" });
    expect(expectedTradingDays("2025-09-05", "2025-09-08")).toBe(2);
  });
});

describe("dailyExcursion", () => {
  const long = { direction: "long" as const, entryPrice: 100, exitPrice: 104 };

  it("refuses a same-day trade", () => {
    expect(dailyExcursion(long, "2025-09-02", "2025-09-02", [bar("2025-09-02", 90, 110)]).kind).toBe("unavailable");
  });

  it("refuses when bars are missing or do not contain the fill prices", () => {
    expect(dailyExcursion(long, "2025-09-02", "2025-09-03", null).kind).toBe("unavailable");
    expect(dailyExcursion(long, "2025-09-02", "2025-09-03", [bar("2025-09-02", 95, 105)]).kind).toBe("unavailable");
    expect(
      dailyExcursion(long, "2025-09-02", "2025-09-03", [bar("2025-09-02", 200, 210), bar("2025-09-03", 200, 210)]).kind,
    ).toBe("unavailable");
  });

  it("computes from the window's high and low with coverage", () => {
    const r = dailyExcursion(long, "2025-09-05", "2025-09-09", [
      bar("2025-09-04", 50, 150),
      bar("2025-09-05", 97, 101),
      bar("2025-09-08", 99, 108),
      bar("2025-09-09", 102, 105),
    ]);
    expect(r).toEqual({ kind: "computed", mfe: 8, mae: 3, barsFound: 3, expectedTradingDays: 3, gaps: 0 });
    const short = dailyExcursion({ direction: "short", entryPrice: 100, exitPrice: 98 }, "2025-09-05", "2025-09-09", [
      bar("2025-09-05", 97, 101),
      bar("2025-09-09", 96, 99),
    ]);
    expect(short).toEqual({ kind: "computed", mfe: 4, mae: 1, barsFound: 2, expectedTradingDays: 3, gaps: 1 });
  });
});

describe("tradeChartBars", () => {
  const trade = { entryPrice: 100, exitPrice: 104 };
  const bars = [bar("2025-08-01", 90, 110), bar("2025-09-01", 90, 110), bar("2025-09-02", 95, 105), bar("2025-09-03", 98, 106)];

  it("returns the trade's days with padding", () => {
    expect(tradeChartBars(trade, bars, "2025-09-02", "2025-09-03").map((b) => b.date)).toEqual([
      "2025-09-01",
      "2025-09-02",
      "2025-09-03",
    ]);
  });

  it("returns nothing when the bars miss a day or do not contain a price", () => {
    expect(tradeChartBars(trade, null, "2025-09-02", "2025-09-03")).toEqual([]);
    expect(tradeChartBars(trade, bars, "2025-09-02", "2025-09-04")).toEqual([]);
    expect(tradeChartBars({ entryPrice: 200, exitPrice: 104 }, bars, "2025-09-02", "2025-09-03")).toEqual([]);
  });
});

describe("against the demo personas", () => {
  it("the daily bars agree with every trade, so each one has a chart and each multi-day one an excursion", () => {
    for (const persona of Object.values(buildInitialPersonaStates())) {
      const tz = persona.meta.account.timeZone;
      for (const t of persona.trades) {
        const entry = localStamp(t.entryTs, tz).date;
        const exit = localStamp(t.exitTs, tz).date;
        const bars = persona.bars.find((b) => b.symbol === t.instrument)?.bars ?? null;
        expect(tradeChartBars(t, bars, entry, exit).length, t.id).toBeGreaterThan(1);
        if (entry === exit) continue;
        const move = t.direction === "long" ? t.exitPrice - t.entryPrice : t.entryPrice - t.exitPrice;
        const r = dailyExcursion(t, entry, exit, bars);
        expect(r.kind, t.id).toBe("computed");
        if (r.kind !== "computed") continue;
        expect(r.mfe, t.id).toBeGreaterThanOrEqual(Math.max(0, move) - 1e-6);
        expect(r.mae, t.id).toBeGreaterThanOrEqual(Math.max(0, -move) - 1e-6);
      }
    }
  });

  it("every trade's position fills include its entry and exit fills", () => {
    for (const persona of Object.values(buildInitialPersonaStates())) {
      const positions = new Map(persona.positions.map((p) => [p.id, p]));
      for (const t of persona.trades) {
        const pos = positions.get(t.positionId);
        expect(pos, t.id).toBeDefined();
        const fills = positionFills(persona.fills, pos!);
        const roles = fills.map((f) => fillRole(f.ts, t)).join(",");
        expect(roles, t.id).toContain("entry");
        expect(roles, t.id).toContain("exit");
      }
    }
  });
});
