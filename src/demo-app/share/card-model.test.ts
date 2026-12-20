import { describe, expect, it } from "vitest";
import type { MistakeCostRow } from "../../behavioral/engine.js";
import {
  SHARE_FOOTER,
  cardFileName,
  cardStrings,
  dayCard,
  habitCard,
  sampleLine,
  tradeCard,
  type CardTrade,
  type ShareCard,
} from "./card-model.js";

const ADVICE_RE = /\b(buy|sell|should|we recommend|recommend(ed)?)\b/i;
const DOLLAR_RE = /\b[A-Z]{3} -?\d+\.\d{2}\b|\$/;

const base = {
  instrument: "ESZ6",
  direction: "Long",
  qty: 2,
  entryPrice: 5000,
  exitPrice: 5004.5,
  netPnl: 450,
  rMultiple: 1.5 as number | null,
  currency: "USD",
  localDate: "2026-12-18",
  accountName: "Secret Account 12345",
  balance: 98765,
};

function trade(o: Partial<typeof base> = {}): CardTrade {
  return { ...base, ...o };
}

const mistake: MistakeCostRow = {
  tag: "fomo",
  occurrences: 12,
  totalCost: -840,
  costPerOccurrence: -70,
  pctOfGrossLosses: 21.4,
  recentCostPerOccurrence: null,
  recentOccurrences: 2,
};

function all(showDollarsSet: boolean[] = [false, true]): ShareCard[] {
  const out: ShareCard[] = [];
  for (const showDollars of showDollarsSet) {
    out.push(tradeCard(trade(), { showDollars }));
    out.push(tradeCard(trade({ rMultiple: null, direction: "Short", netPnl: -120 }), { showDollars }));
    out.push(dayCard("2026-12-18", "USD", [trade(), trade({ netPnl: -50, rMultiple: -0.5 })], { showDollars }));
    out.push(habitCard(mistake, "USD", { showDollars }));
  }
  return out;
}

describe("share card model", () => {
  it("hides dollar amounts unless opted in", () => {
    const hidden = tradeCard(trade(), { showDollars: false });
    expect(cardStrings(hidden).join(" ")).not.toMatch(/USD|450/);
    expect(hidden.stats.find((s) => s.label === "R")?.value).toBe("1.50R");
    expect(cardStrings(tradeCard(trade(), { showDollars: true }))).toContain("USD 450.00");
    for (const c of all([false])) expect(cardStrings(c).join(" ")).not.toMatch(DOLLAR_RE);
  });

  it("falls back to win/loss with points when R is unknown", () => {
    const c = tradeCard(trade({ rMultiple: null, direction: "Short", netPnl: -120 }), { showDollars: false });
    expect(c.stats[0]!.value).toBe("Loss");
    expect(c.stats.find((s) => s.label === "Move")?.value).toBe("-4.50 pts");
  });

  it("day card states the trade count and never mixes currencies", () => {
    const c = dayCard("2026-12-18", "USD", [trade(), trade({ currency: "CAD", netPnl: 999 })], { showDollars: true });
    expect(c.stats[0]).toMatchObject({ label: "Trades", value: "1" });
    expect(cardStrings(c)).toContain("USD 450.00");
    expect(cardStrings(c).join(" ")).not.toMatch(/CAD|999/);
    expect(c.sampleLine).toBe("Sample: 1 trade (too few)");
  });

  it("habit card carries N and the min-N wording", () => {
    expect(habitCard(mistake, "USD", { showDollars: false }).sampleLine).toBe("Sample: 12 trades (low sample)");
    expect(sampleLine(2)).toBe("Sample: 2 trades (too few)");
    expect(sampleLine(30)).toBe("Sample: 30 trades");
    expect(cardStrings(habitCard(mistake, "USD", { showDollars: false })).join(" ")).not.toMatch(/840|USD/);
  });

  it("every card has the sample line, the disclaimer and no account identifiers", () => {
    for (const c of all()) {
      expect(c.sampleLine).toMatch(/^Sample: \d+ trades?/);
      expect(c.footer).toBe(SHARE_FOOTER);
      expect(c.footer).toContain("Not investment advice");
      expect(c.footer).toContain("DeltaBench");
      expect(cardStrings(c).join(" ")).not.toMatch(/Secret|12345|98765|balance/i);
      expect(cardFileName(c)).toMatch(/^deltabench-[a-z0-9-]+\.png$/);
    }
  });

  it("no card string carries advice language", () => {
    for (const c of all()) {
      for (const s of cardStrings(c)) expect(ADVICE_RE.test(s), s).toBe(false);
    }
  });
});
