import { describe, expect, it } from "vitest";
import type { Trade } from "../domain/types.js";
import type { Rule } from "./engine.js";
import {
  openPositionsAt,
  replayCompliance,
  type PositionWindow,
} from "./replay.js";

/** UTC day-1 trades (tz UTC — the localParts day-derivation is
 * pinned elsewhere; here the CONVENTIONS are the pin): */
// t1 closes +100, t2 closes -250, t3 closes -250 (day 1);
// t4 closes +50 (day 2).
function fixtureTrades(): Trade[] {
  const mk = (
    id: string,
    day: number,
    entryMin: number,
    exitMin: number,
    netPnl: number,): Trade => ({
    id,
    positionId: `pos-${id}`,
    accountId: "acct-1",
    instrument: "AAPL",
    direction: "long",
    entryTs: new Date(Date.UTC(2026, 0, day, 14, entryMin)), // 14:00Z = 09:00 EST-ish
    exitTs: new Date(Date.UTC(2026, 0, day, 14, exitMin)),
    qty: 10,
    entryPrice: 100,
    exitPrice: 100,
    grossPnl: netPnl,
    netPnl,
    commission: 0,
    fees: 0,
    rMultiple: null,
    initialRisk: null,
    mfe: null,
    mae: null,
    durationSecs: (exitMin - entryMin) * 60,
    localHour: 9,
    dayOfWeek: 1,
    strategyId: null,
    strategyVersionId: null,
  });
  // day 1: three closes; day 2: one close
  return [
    mk("t1", 5, 30, 60, 100), // entry 09:30, exit 10:00
    mk("t2", 5, 90, 120, -250), // entry 10:30, exit 11:00
    mk("t3", 5, 150, 180, -250), // entry 11:30, exit 12:00
    mk("t4", 6, 30, 60, 50), // day 2
  ];
}

function rule(p: Partial<Rule> & Pick<Rule, "kind">): Rule {
  return {
    id: p.id ?? `r-${p.kind}`,
    kind: p.kind,
    severity: p.severity ?? "soft",
    weight: p.weight ?? 1,
    params: p.params ?? {},
    enabled: p.enabled ?? true,
  };
}

describe("openPositionsAt", () => {
  const entry = new Date(Date.UTC(2026, 0, 5, 14, 30));
  it("counts own windows opened before and not closed at the entry — boundary-strict", () => {
    const positions: PositionWindow[] = [
      { openedAt: new Date(Date.UTC(2026, 0, 5, 13, 0)), closedAt: new Date(Date.UTC(2026, 0, 5, 15, 0)) }, // spans → counts
      { openedAt: new Date(Date.UTC(2026, 0, 5, 14, 30)), closedAt: null }, // opens AT entry — not before
      { openedAt: new Date(Date.UTC(2026, 0, 5, 13, 0)), closedAt: new Date(Date.UTC(2026, 0, 5, 14, 30)) }, // closed AT entry — not still open
      { openedAt: new Date(Date.UTC(2026, 0, 5, 13, 0)), closedAt: null }, // still open → counts
    ];
    expect(openPositionsAt(positions, entry)).toBe(2);
  });
});

describe("replayCompliance (the per-kind timing conventions)", () => {
  it("a configured overnight session groups the evening close with the NEXT day's trades (the close-day naming)", () => {
    // ES session 17:00→16:00 America/Chicago (January = CST,
    // UTC-6): 23:00Z on day 5 = 17:00 CT — AT the evening open,
    // so it belongs to DAY 6'S session (the close-day naming; a
    // 16:00 CT fill would be day 5's session, its closing
    // moment). The evening trade's -350 is day 6's FIRST close
    // with the spec → running -350 beyond the 300 limit → a
    // day-6 breach. WITHOUT the spec it rides day 5's calendar
    // group (+100 - 350 = -250 → passes). The verdicts DIFFER —
    // the session key changes the grouping, not the math.
    const mk = (id: string, day: number, entryH: number, exitH: number, netPnl: number): Trade => ({
      ...fixtureTrades()[0]!,
      id,
      instrument: "ES 03-26",
      entryTs: new Date(Date.UTC(2026, 0, day, entryH, 0)),
      exitTs: new Date(Date.UTC(2026, 0, day, exitH, 0)),
      netPnl,
      grossPnl: netPnl,
    });
    const trades = [
      mk("t-day5", 5, 15, 16, 100), // 15:00Z–16:00Z — day 5's session (10:00 CT)
      mk("t-eve", 5, 23, 23, -350), // 23:00Z day 5 = 17:00 CT — day 6'S session (at the open)
      mk("t-day6", 6, 15, 16, 50), // day 6's session
    ];
    const r = rule({ kind: "max_daily_loss", params: { maxLoss: 300 } });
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
    ]);
    const withSession = replayCompliance([r], trades, [], "UTC", specs);
    // with the spec: day 5 = +100; day 6 session = -350 → -300
    expect(withSession.rows.map((x) => [x.tradeId, x.worst])).toEqual([
      ["t-day5", "pass"],
      ["t-eve", "violation"],
      ["t-day6", "pass"],
    ]);
    // and WITHOUT the spec: the evening trade rides day 5's
    // calendar group (+100 - 350 = -250 → passes, no breach)
    const calendar = replayCompliance([r], trades, [], "UTC");
    expect(calendar.rows.map((x) => [x.tradeId, x.worst])).toEqual([
      ["t-day5", "pass"],
      ["t-eve", "pass"],
      ["t-day6", "pass"],
    ]);
  });

  it("max_daily_loss is day-INCLUSIVE: the breaching trade is named, at-limit passes", () => {
    const r = rule({ kind: "max_daily_loss", params: { maxLoss: 300 } });
    const s = replayCompliance([r], fixtureTrades(), [], "UTC");
    // day 1 running: +100 → -150 → -400 (t3 breaches); day 2: +50
    expect(s.rows.map((x) => [x.tradeId, x.worst])).toEqual([
      ["t1", "pass"],
      ["t2", "pass"],
      ["t3", "violation"],
      ["t4", "pass"],
    ]);
    const v = s.rows[2]!.verdicts[0]!;
    expect(v.outcome).toBe("violation");
    expect(v).toMatchObject({ detail: expect.stringContaining("-400") });
    expect(s.compliancePct).toBe(75);
    expect(s.pnlCompliant).toBe(-100); // 100 - 250 + 50 (actual outcomes)
    expect(s.pnlViolating).toBe(-250);
    // the partition sums to the account's actual total
    expect(s.pnlCompliant + s.pnlViolating).toBe(-350);
  });

  it("max_daily_loss at the limit passes, beyond violates (boundary)", () => {
    const r = rule({ kind: "max_daily_loss", params: { maxLoss: 250 } });
    const s = replayCompliance([r], fixtureTrades(), [], "UTC");
    // day 1 running: +100 (pass) → -150 (pass) → -400 (violation)
    expect(s.rows[1]!.worst).toBe("pass"); // -150 ≥ -250
    expect(s.rows[2]!.worst).toBe("violation"); // -400 < -250
  });

  it("max_trades_per_day counts same-day closes BEFORE the trade", () => {
    const r = rule({ kind: "max_trades_per_day", params: { maxTrades: 2 } });
    const s = replayCompliance([r], fixtureTrades(), [], "UTC");
    // t1 #1 pass, t2 #2 pass, t3 #3 violation, t4 day-2 #1 pass
    expect(s.rows.map((x) => [x.tradeId, x.worst])).toEqual([
      ["t1", "pass"],
      ["t2", "pass"],
      ["t3", "violation"],
      ["t4", "pass"],
    ]);
  });

  it("cooldown_after_losses evaluates AT ENTRY: the trade after a loss within the window violates", () => {
    const r = rule({ kind: "cooldown_after_losses", params: { losses: 1, minutes: 60 } });
    const s = replayCompliance([r], fixtureTrades(), [], "UTC");
    // t2 entry 10:30 — t1 (+100) closed before, streak 0 → pass
    // t3 entry 11:30 — t2 (-250) closed 11:00, streak 1, 30min < 60 → violation
    // t4 entry day-2 — last loss closed day-1 12:00, way beyond 60min → pass
    expect(s.rows.map((x) => [x.tradeId, x.worst])).toEqual([
      ["t1", "pass"],
      ["t2", "pass"],
      ["t3", "violation"],
      ["t4", "pass"],
    ]);
  });

  it("max_open_positions counts own windows open at entry (the new kind through the replay)", () => {
    const r = rule({ kind: "max_open_positions", params: { maxPositions: 1 } });
    const positions: PositionWindow[] = [
      { openedAt: new Date(Date.UTC(2026, 0, 5, 13, 0)), closedAt: new Date(Date.UTC(2026, 0, 5, 15, 30)) },
      { openedAt: new Date(Date.UTC(2026, 0, 5, 14, 0)), closedAt: null },
    ];
    const s = replayCompliance([r], fixtureTrades(), positions, "UTC");
    // t1 entry 14:30Z — p1 (13:00–15:30) + p2 (14:00, open) → 2 > 1 → violation
    expect(s.rows[0]!.worst).toBe("violation");
    // t2 entry 15:30Z — p1 closed AT 15:30 (boundary: not still open), p2 open → 1 → pass
    expect(s.rows[1]!.worst).toBe("pass");
    // t3 entry 16:30Z — p1 closed, p2 open → 1 → pass
    expect(s.rows[2]!.worst).toBe("pass");
    // t4 (day 2) — p2 still open → 1 → pass
    expect(s.rows[3]!.worst).toBe("pass");
  });

  it("all four kinds together: compliance % and the honest P&L partition", () => {
    const rules = [
      rule({ id: "rdl", kind: "max_daily_loss", params: { maxLoss: 300 } }),
      rule({ id: "rtd", kind: "max_trades_per_day", params: { maxTrades: 2 } }),
      rule({ id: "rcd", kind: "cooldown_after_losses", params: { losses: 1, minutes: 60 } }),
      rule({ id: "rop", kind: "max_open_positions", params: { maxPositions: 99 } }),
    ];
    const s = replayCompliance(rules, fixtureTrades(), [], "UTC");
    // t3 violates daily-loss, trade-count, AND cooldown → the row is one violation
    expect(s.violatingTrades).toBe(1);
    expect(s.compliantTrades).toBe(3);
    expect(s.compliancePct).toBe(75);
    expect(s.pnlCompliant + s.pnlViolating).toBe(-350);
  });

  it("empty trades: honest 100% with zero rows, never zero-division", () => {
    const s = replayCompliance(
      [rule({ kind: "max_daily_loss", params: { maxLoss: 300 } })],
      [],
      [],
      "UTC",);
    expect(s.totalTrades).toBe(0);
    expect(s.compliancePct).toBe(100);
    expect(s.rows).toEqual([]);
  });
});
