import { describe, expect, it } from "vitest";
import type { Trade } from "../domain/types.js";
import { computeStats } from "./catalog.js";
import {
  buildExplorer,
  exploreDimension,
  sampleBadge,
  type ExplorerInput,
} from "./dimensions.js";

const base: Trade = {
  id: "t0",
  positionId: "p0",
  accountId: "a1",
  instrument: "ES",
  direction: "long",
  entryTs: new Date(Date.UTC(2026, 9, 5, 14, 0)),
  exitTs: new Date(Date.UTC(2026, 9, 5, 14, 30)),
  qty: 1,
  entryPrice: 100,
  exitPrice: 101,
  grossPnl: 50,
  netPnl: 50,
  commission: 0,
  fees: 0,
  rMultiple: null,
  initialRisk: null,
  mfe: null,
  mae: null,
  durationSecs: 1800,
  localHour: 0,
  dayOfWeek: 0,
  strategyId: null,
  strategyVersionId: null,
};

function trade(overrides: Partial<Trade>): Trade {
  return { ...base, ...overrides };
}

function row(
  t: Partial<Trade>,
  extra: Partial<Omit<ExplorerInput, "trade">> = {},): ExplorerInput {
  return {
    trade: trade(t),
    timezone: "America/New_York",
    currency: "USD",
    strategyLabel: null,
    ...extra,
  };
}

describe("explorer dimensions (CP-05)", () => {
  it("buckets a late-evening entry by the account's local hour and weekday, not UTC", () => {
    const late = row({ id: "late", entryTs: new Date(Date.UTC(2026, 9, 10, 2, 30)) });
    const hours = exploreDimension("hour", [late]);
    const days = exploreDimension("weekday", [late]);
    expect(hours.map((b) => b.key)).toEqual(["22:00"]);
    expect(days.map((b) => b.key)).toEqual(["Fri"]);
    const utc = exploreDimension("hour", [{ ...late, timezone: "UTC" }]);
    expect(utc.map((b) => b.key)).toEqual(["02:00"]);
    expect(exploreDimension("weekday", [{ ...late, timezone: "UTC" }])[0]?.key).toBe("Sat");
  });

  it("orders weekday buckets Monday first", () => {
    const rows = [
      row({ id: "sun", entryTs: new Date(Date.UTC(2026, 9, 4, 16)) }),
      row({ id: "mon", entryTs: new Date(Date.UTC(2026, 9, 5, 16)) }),
    ];
    expect(exploreDimension("weekday", rows).map((b) => b.key)).toEqual(["Mon", "Sun"]);
  });

  it("places hold times into ordered buckets at the boundaries", () => {
    const rows = [
      row({ id: "a", durationSecs: 59 }),
      row({ id: "b", durationSecs: 60 }),
      row({ id: "c", durationSecs: 3599 }),
      row({ id: "d", durationSecs: 3600 }),
      row({ id: "e", durationSecs: 90000 }),
    ];
    const buckets = exploreDimension("hold", rows);
    expect(buckets.map((b) => [b.label, b.tradeIds])).toEqual([
      ["< 1m", ["a"]],
      ["1–5m", ["b"]],
      ["15–60m", ["c"]],
      ["1–4h", ["d"]],
      ["> 1d", ["e"]],
    ]);
  });

  it("takes every bucket stat from the catalog over exactly that bucket's trades", () => {
    const rows = [
      row({ id: "w1", direction: "long", netPnl: 100 }),
      row({ id: "l1", direction: "long", netPnl: -40 }),
      row({ id: "s1", direction: "short", netPnl: 30 }),
    ];
    const [long, short] = exploreDimension("direction", rows);
    const expected = computeStats(rows.slice(0, 2).map((r) => r.trade));
    expect(long).toMatchObject({
      key: "long",
      count: 2,
      netPnl: expected.netPnl,
      winRate: expected.winRate,
      expectancy: expected.expectancyDollars,
      profitFactor: expected.profitFactor,
      badge: "too_few",
      tradeIds: ["l1", "w1"],
    });
    expect(short).toMatchObject({ key: "short", count: 1, profitFactor: null, wins: 1, losses: 0 });
  });

  it("keeps currencies in separate tables and never sums across them", () => {
    const rows = [
      row({ id: "u1", netPnl: 100 }),
      row({ id: "c1", netPnl: 70 }, { currency: "CAD", timezone: "America/Vancouver" }),
    ];
    const out = buildExplorer(rows);
    expect(out.map((c) => c.currency)).toEqual(["CAD", "USD"]);
    expect(out[0]?.dimensions.symbol).toEqual([
      expect.objectContaining({ key: "ES", netPnl: 70, tradeIds: ["c1"] }),
    ]);
    expect(out[1]?.dimensions.symbol).toEqual([
      expect.objectContaining({ key: "ES", netPnl: 100, tradeIds: ["u1"] }),
    ]);
  });

  it("buckets size, strategy and session", () => {
    const rows = [
      row({ id: "a", qty: 1 }, { strategyLabel: "ORB" }),
      row({ id: "b", qty: 3 }),
      row({ id: "c", qty: 250 }),
    ];
    expect(exploreDimension("size", rows).map((b) => b.label)).toEqual(["1", "2–3", "> 100"]);
    expect(exploreDimension("strategy", rows).map((b) => b.label)).toEqual(["ORB", "No strategy"]);
    expect(exploreDimension("session", rows)[0]?.key).toBe("newyork");
  });

  it("labels sample size with the min-N thresholds", () => {
    expect(sampleBadge(2)).toBe("too_few");
    expect(sampleBadge(3)).toBe("low_sample");
    expect(sampleBadge(29)).toBe("low_sample");
    expect(sampleBadge(30)).toBeNull();
  });
});
