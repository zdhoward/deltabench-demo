import { describe, expect, it } from "vitest";
import type { Instrument, Trade } from "../../domain/types.js";
import { buildExplorer } from "../../metrics/dimensions.js";
import type { PlaybookSetup } from "../components/PlaybookPanel.js";
import type { HydratedJournalEntry } from "../types.js";
import { explorerRows, strategyRows, type ReportSource } from "./explorer-rows.js";

const BASE: Trade = {
  id: "t1",
  positionId: "p1",
  accountId: "a1",
  instrument: "ES",
  direction: "long",
  entryTs: new Date("2026-03-02T14:30:00Z"),
  exitTs: new Date("2026-03-02T14:45:00Z"),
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
  durationSecs: 900,
  localHour: 9,
  dayOfWeek: 1,
  strategyId: null,
  strategyVersionId: null,
} as Trade;

function trade(overrides: Partial<Trade>): Trade {
  return { ...BASE, ...overrides };
}

function note(tradeId: string, body: string, tags: string[] = []): HydratedJournalEntry {
  return {
    id: `j-${tradeId}-${body.length}`,
    ts: new Date("2026-03-02T15:00:00Z"),
    localDate: "2026-03-02",
    instrument: "ES",
    tradeId,
    body,
    tags,
    conviction: null,
  };
}

function setup(id: string, name: string, matchTag: string): PlaybookSetup {
  return { id, name, marketStyle: "intraday", matchTag, checklist: [] };
}

const SETUPS = [setup("s1", "ORB", "orb"), setup("s2", "Fade", "fade")];

function source(): ReportSource {
  return {
    trades: [
      trade({ id: "t1", netPnl: 50 }),
      trade({ id: "t2", netPnl: -20, instrument: "DAX" }),
      trade({ id: "t3", netPnl: 10 }),
    ],
    journal: [note("t1", "[Setup: ORB] clean break"), note("t3", "faded", ["fade"])],
    instruments: new Map([["DAX", { symbol: "DAX", currency: "EUR" } as Instrument]]),
    meta: { account: { timeZone: "America/New_York", currency: "USD" } },
  };
}

describe("explorerRows", () => {
  it("maps timezone, per-instrument currency and setup label", () => {
    const rows = explorerRows(source(), SETUPS);
    expect(rows.map((r) => [r.trade.id, r.timezone, r.currency, r.strategyLabel])).toEqual([
      ["t1", "America/New_York", "USD", "ORB"],
      ["t2", "America/New_York", "EUR", null],
      ["t3", "America/New_York", "USD", "Fade"],
    ]);
  });

  it("feeds buildExplorer one section per currency", () => {
    const sections = buildExplorer(explorerRows(source(), SETUPS));
    expect(sections.map((s) => s.currency)).toEqual(["EUR", "USD"]);
    const usdStrategy = sections[1]?.dimensions.strategy ?? [];
    expect(usdStrategy.map((b) => [b.label, b.tradeIds, b.badge])).toEqual([
      ["Fade", ["t3"], "too_few"],
      ["ORB", ["t1"], "too_few"],
    ]);
  });
});

describe("strategyRows", () => {
  it("gives one row per setup with catalog stats and badge", () => {
    const rows = strategyRows(source(), SETUPS);
    expect(rows.map((r) => [r.label, r.stats.count, r.stats.netPnl, r.badge, r.tradeIds])).toEqual([
      ["ORB", 1, 50, "too_few", ["t1"]],
      ["Fade", 1, 10, "too_few", ["t3"]],
    ]);
  });
});
