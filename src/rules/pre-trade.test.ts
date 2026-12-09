import { describe, expect, it } from "vitest";
import { preTradeSnapshot, evaluatePreTrade } from "./pre-trade.js";
import type { Trade } from "../domain/types.js";
import type { PositionWindow } from "./replay.js";
import type { Rule } from "./engine.js";

/** the pre-trade checks — the slice-06
 * rules evaluated through the engine's pre-trade path against the
 * LIVE context (today-so-far, open-now, recent losses) + the
 * planned size. Checks, never predictions: the planned trade's
 * outcome is unknowable and nothing here claims one. */

const TZ = "UTC";

function trade(p: {
  id: string;
  netPnl: number;
  exitTs: string;
  entryTs?: string;
}): Trade {
  const exitTs = new Date(p.exitTs);
  return {
    id: p.id,
    positionId: `pos-${p.id}`,
    accountId: "a",
    instrument: "ES 12-25",
    direction: "long",
    entryTs: new Date(p.entryTs ?? exitTs.getTime() - 3_600_000),
    exitTs,
    qty: 1,
    entryPrice: 50,
    exitPrice: 51,
    grossPnl: p.netPnl,
    netPnl: p.netPnl,
    commission: 0,
    fees: 0,
    rMultiple: null,
    initialRisk: null,
    mfe: null,
    mae: null,
    durationSecs: 3600,
    localHour: 14,
    dayOfWeek: 1,
    strategyId: null,
    strategyVersionId: null,
  };
}

function pos(p: { openedAt: string; closedAt: string | null }): PositionWindow {
  return { openedAt: new Date(p.openedAt), closedAt: p.closedAt === null ? null : new Date(p.closedAt) };
}

function rule(kind: Rule["kind"], params: Record<string, number>): Rule {
  return {
    id: `r-${kind}`,
    kind,
    severity: "hard",
    weight: 1,
    params,
    enabled: true,
  };
}

describe("preTradeSnapshot (the live context, as-of now)", () => {
  it("assembles today-so-far / open-now / closed-before-now exactly", () => {
    // now = 2026-01-06T15:00Z. Trades (exitTs-ordered, the
    // listTrades convention): 1 yesterday (+10), 2 today
    // (+50, -120), 1 tomorrow (closed AFTER now — excluded).
    const trades = [
      trade({ id: "t3", netPnl: 10, exitTs: "2026-01-05T14:00:00Z" }),
      trade({ id: "t1", netPnl: 50, exitTs: "2026-01-06T13:00:00Z" }),
      trade({ id: "t2", netPnl: -120, exitTs: "2026-01-06T14:00:00Z" }),
      trade({ id: "t4", netPnl: 500, exitTs: "2026-01-06T16:00:00Z" }),
    ];
    const positions = [
      pos({ openedAt: "2026-01-06T09:00:00Z", closedAt: null }), // open now
      pos({ openedAt: "2026-01-06T09:30:00Z", closedAt: "2026-01-06T15:30:00Z" }), // still open at 15:00
      pos({ openedAt: "2026-01-05T09:00:00Z", closedAt: "2026-01-05T15:00:00Z" }), // closed before now
      pos({ openedAt: "2026-01-06T16:00:00Z", closedAt: null }), // opens after now
    ];
    const snap = preTradeSnapshot(
      trades,
      positions,
      TZ,
      new Date("2026-01-06T15:00:00Z"),);
    expect(snap.dayPnl).toBe(-70); // +50 - 120 (today so far)
    expect(snap.closedToday.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(snap.closedBeforeNow.map((t) => t.id)).toEqual([
      "t3",
      "t1",
      "t2",
    ]); // input (exitTs) order preserved — this module never sorts
    expect(snap.openNow).toBe(2); // the two open-at-now windows
  });

  it("a configured overnight session re-keys the trading day — the evening fill joins tomorrow's session (the close-day naming)", () => {
    // ES session 17:00→16:00 America/Chicago (CDT = UTC-5 in
    // April). now = 2026-04-07T22:05Z = Tue 17:05 CT → WEDNESDAY'S
    // session. The Tue-morning close (10:00 CT) belongs to TUE'S
    // session — NOT today; the Tue-evening close (17:00 CT, at the
    // open boundary) already belongs to WED'S session — today.
    const specs = new Map([
      [
        "ES",
        {
          root: "ES",
          tickSize: 0.25,
          pointValue: 50,
          sessionOpen: "17:00",
          sessionClose: "16:00",
          sessionTz: "America/Chicago",
        },
      ],
    ] as const);
    const trades = [
      trade({ id: "tue-day", netPnl: -10, exitTs: "2026-04-07T15:00:00Z" }),
      trade({ id: "eve-open", netPnl: -20, exitTs: "2026-04-07T22:00:00Z" }),
    ];
    const snap = preTradeSnapshot(
      trades,
      [],
      TZ,
      new Date("2026-04-07T22:05:00Z"),
      specs,);
    expect(snap.dayPnl).toBe(-20);
    expect(snap.closedToday.map((t) => t.id)).toEqual(["eve-open"]);
  });

  it("no session spec configured = the calendar day, exactly as before (back-compat)", () => {
    // the SAME instants without the spec: both closes are the
    // same UTC calendar day — the pre-slice semantics stand
    const trades = [
      trade({ id: "tue-day", netPnl: -10, exitTs: "2026-04-07T15:00:00Z" }),
      trade({ id: "eve-open", netPnl: -20, exitTs: "2026-04-07T22:00:00Z" }),
    ];
    const snap = preTradeSnapshot(
      trades,
      [],
      TZ,
      new Date("2026-04-07T22:05:00Z"),);
    expect(snap.dayPnl).toBe(-30);
    expect(snap.closedToday.map((t) => t.id)).toEqual(["tue-day", "eve-open"]);
  });

  it("mixed accounts keep the calendar day for non-session instruments (per-instrument, never a global override)", () => {
    // now = evening: the ES trade joins tomorrow's session; the
    // stock trade (no session spec) stays on its calendar day —
    // BOTH count as today, each by its own instrument's rule
    const specs = new Map([
      [
        "ES",
        {
          root: "ES",
          tickSize: 0.25,
          pointValue: 50,
          sessionOpen: "17:00",
          sessionClose: "16:00",
          sessionTz: "America/Chicago",
        },
      ],
    ] as const);
    const stockTrade = {
      ...trade({ id: "stock", netPnl: 7, exitTs: "2026-04-07T15:00:00Z" }),
      instrument: "AAPL",
    };
    const trades = [
      trade({ id: "es-morning", netPnl: -10, exitTs: "2026-04-07T15:00:00Z" }),
      stockTrade,
      trade({ id: "es-evening", netPnl: -20, exitTs: "2026-04-07T22:00:00Z" }),
    ];
    const snap = preTradeSnapshot(
      trades,
      [],
      TZ,
      new Date("2026-04-07T22:05:00Z"),
      specs,);
    // ES-morning is Tue's session (not today); the stock's
    // calendar day IS today; ES-evening is today's session
    expect(snap.closedToday.map((t) => t.id)).toEqual(["stock", "es-evening"]);
    expect(snap.dayPnl).toBe(-13);
  });

  it("uses the account's timezone for the local day (ADR 0002)", () => {
    // 2026-01-06T01:00Z is 2026-01-05 20:00 in New York — the
    // trade belongs to the PREVIOUS local day
    const trades = [
      trade({ id: "ny", netPnl: 25, exitTs: "2026-01-06T01:00:00Z" }),
      trade({ id: "later", netPnl: 5, exitTs: "2026-01-06T14:00:00Z" }),
    ];
    const snap = preTradeSnapshot(trades, [], "America/New_York", new Date("2026-01-06T15:00:00Z"));
    // today (NY) = Jan 6 → only the 14:00Z trade counts today
    expect(snap.dayPnl).toBe(5);
    expect(snap.closedToday.map((t) => t.id)).toEqual(["later"]);
  });
});

describe("evaluatePreTrade (the checks, per v1 kind)", () => {
  const now = new Date("2026-01-06T15:00:00Z");
  const trades = [
    trade({ id: "t1", netPnl: 50, exitTs: "2026-01-06T13:00:00Z" }),
    trade({ id: "t2", netPnl: -120, exitTs: "2026-01-06T14:00:00Z" }),
    trade({ id: "t3", netPnl: -10, exitTs: "2026-01-06T14:30:00Z" }),
  ];
  const snap = preTradeSnapshot(trades, [], TZ, now);

  it("max_daily_loss: today-so-far beyond the limit → violation with the day detail", () => {
    const out = evaluatePreTrade(
      [rule("max_daily_loss", { maxLoss: 100 })],
      snap,
      { qty: 2, riskDollars: 500 },
      0,);
    // dayPnl = -80 ≥ -100 → PASS (the planned trade's outcome is
    // NOT projected — only today-so-far is checked)
    expect(out[0]!.outcome).toBe("pass");
    const tighter = evaluatePreTrade(
      [rule("max_daily_loss", { maxLoss: 50 })],
      snap,
      { qty: 2, riskDollars: 500 },
      0,);
    expect(tighter[0]).toMatchObject({
      outcome: "violation",
      detail: "day P&L -80 beyond limit -50",
    });
  });

  it("max_trades_per_day: today's closes so far vs the limit", () => {
    const out = evaluatePreTrade(
      [rule("max_trades_per_day", { maxTrades: 2 })],
      snap,
      { qty: 1, riskDollars: null },
      0,);
    expect(out[0]).toMatchObject({
      outcome: "violation",
      detail: "trade #4 of max 2 today",
    });
    // at the limit (3 closed, max 3): the NEXT trade is #4 —
    // the boundary violates; max 4 passes
    const boundary = evaluatePreTrade(
      [rule("max_trades_per_day", { maxTrades: 3 })],
      snap,
      { qty: 1, riskDollars: null },
      0,);
    expect(boundary[0]).toMatchObject({
      outcome: "violation",
      detail: "trade #4 of max 3 today",
    });
    const ok = evaluatePreTrade(
      [rule("max_trades_per_day", { maxTrades: 4 })],
      snap,
      { qty: 1, riskDollars: null },
      0,);
    expect(ok[0]!.outcome).toBe("pass");
  });

  it("cooldown_after_losses: the recent loss streak before now", () => {
    // t2, t3 are 2 losses in a row; 60-min cooldown from t3's
    // 14:30 close → until 15:30 — active at 15:00
    const out = evaluatePreTrade(
      [rule("cooldown_after_losses", { losses: 2, minutes: 60 })],
      snap,
      { qty: 1, riskDollars: null },
      0,);
    expect(out[0]).toMatchObject({
      outcome: "violation",
      detail: expect.stringContaining("cooldown active"),
    });
    // 10-minute cooldown already elapsed at 15:00
    const elapsed = evaluatePreTrade(
      [rule("cooldown_after_losses", { losses: 2, minutes: 10 })],
      snap,
      { qty: 1, riskDollars: null },
      0,);
    expect(elapsed[0]!.outcome).toBe("pass");
  });

  it("max_open_positions: open-now count with the replay's at-entry convention", () => {
    const withPositions = preTradeSnapshot(
      trades,
      [pos({ openedAt: "2026-01-06T09:00:00Z", closedAt: null })],
      TZ,
      now,);
    const out = evaluatePreTrade(
      [rule("max_open_positions", { maxPositions: 1 })],
      withPositions,
      { qty: 1, riskDollars: null },
      0,);
    expect(out[0]!.outcome).toBe("pass"); // 1 open ≤ 1
    const over = evaluatePreTrade(
      [rule("max_open_positions", { maxPositions: 0 })],
      withPositions,
      { qty: 1, riskDollars: null },
      0,);
    expect(over[0]).toMatchObject({
      outcome: "violation",
      detail: "1 positions open at entry, max 0",
    });
  });

  it("LOUD-throws on unsurfaced kinds (§47 — never a silent pass)", () => {
    expect(() =>
      evaluatePreTrade(
        [rule("drawdown_cap", { maxDrawdown: 10 })],
        snap,
        { qty: 1, riskDollars: null },
        0,),).toThrow(/not in the v1 own-trades roster/);
  });

  it("disabled rules pass (the engine's own convention)", () => {
    const disabled: Rule = {
      ...rule("max_daily_loss", { maxLoss: 1 }),
      enabled: false,
    };
    const out = evaluatePreTrade([disabled], snap, { qty: 1, riskDollars: null }, 0);
    expect(out[0]!.outcome).toBe("pass");
  });
});
