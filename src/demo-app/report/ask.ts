/**
 * "Ask your data": fixed questions answered only by picking an existing
 * engine row and restating its figures with N and the min-N badge
 * (<3 too few, <30 low sample). No model and no new formulas; a
 * question with no qualifying row is omitted.
 */
import type { ConvictionBucket, MistakeCostRow, TagCell } from "../../behavioral/engine.js";
import { sampleBadge } from "../../metrics/dimensions.js";
import type { LocalCalendarMonth } from "../../metrics/local-calendar.js";
import type { SessionStats } from "../../metrics/sessions.js";
import { fmtCurrency } from "../format-money.js";
import { badgeText, type StrategyRow } from "./explorer-rows.js";

export const ASK_QUESTIONS = {
  tagCost: "What did my costliest tag cost me?",
  topMistake: "What if I had skipped my top mistake?",
  worstSession: "Which session is my worst?",
  conviction: "Do I do better on high-conviction trades?",
  bestTag: "Which tag has my best expectancy?",
  worstStrategy: "Which strategy is my weakest?",
  worstMonth: "Which month was my worst?",
} as const;

export type AskId = keyof typeof ASK_QUESTIONS;

export interface AskAnswer {
  id: AskId;
  question: string;
  answer: string;
  n: number;
  badge: string | null;
  tradeIds: string[] | null;
}

export interface AskInput {
  currency: string;
  tagCells: TagCell[];
  mistakes: MistakeCostRow[];
  conviction: ConvictionBucket[];
  strategies: StrategyRow[];
  sessions: SessionStats[];
  months: LocalCalendarMonth[];
  tradeIdsForTag: (tag: string) => string[];
  tradeIdsForSession: (session: SessionStats["session"]) => string[];
  tradeIdsForMonth: (month: string) => string[];
}

function pct(x: number | null): string {
  return x === null ? "—" : `${(x * 100).toFixed(1)}%`;
}

function minBy<T>(rows: T[], key: (r: T) => number): T | null {
  let best: T | null = null;
  for (const r of rows) if (best === null || key(r) < key(best)) best = r;
  return best;
}

function answer(id: AskId, text: string, n: number, tradeIds: string[] | null): AskAnswer {
  return {
    id,
    question: ASK_QUESTIONS[id],
    answer: text,
    n,
    badge: badgeText(sampleBadge(n)),
    tradeIds: tradeIds && tradeIds.length > 0 ? tradeIds : null,
  };
}

export function askAnswers(input: AskInput): AskAnswer[] {
  const money = (x: number) => fmtCurrency(x, input.currency, { signed: true });
  const out: AskAnswer[] = [];

  const costliest = minBy(
    input.tagCells.filter((c) => c.stats.netPnl < 0),
    (c) => c.stats.netPnl,
  );
  if (costliest) {
    out.push(
      answer(
        "tagCost",
        `Trades tagged "${costliest.tag}" netted ${money(costliest.stats.netPnl)} across ${costliest.n} trades.`,
        costliest.n,
        input.tradeIdsForTag(costliest.tag),
      ),
    );
  }

  const top = minBy(input.mistakes, (m) => m.totalCost);
  if (top) {
    const cell = input.tagCells.find((c) => c.tag === top.tag);
    const without =
      cell && cell.expectancyWithoutTag !== null
        ? ` Without these trades, expectancy would be ${money(cell.expectancyWithoutTag)}/trade (N=${cell.nWithoutTag}).`
        : "";
    out.push(
      answer(
        "topMistake",
        `"${top.tag}" occurred ${top.occurrences} times for a total of ${money(top.totalCost)}.${without}`,
        top.occurrences,
        input.tradeIdsForTag(top.tag),
      ),
    );
  }

  const worstSession = minBy(
    input.sessions.filter((s) => s.count > 0),
    (s) => s.netPnl,
  );
  if (worstSession) {
    const wr = worstSession.winRate === null ? "—" : `${worstSession.winRate.toFixed(1)}%`;
    out.push(
      answer(
        "worstSession",
        `${worstSession.label}: ${money(worstSession.netPnl)} over ${worstSession.count} trades, win rate ${wr}.`,
        worstSession.count,
        input.tradeIdsForSession(worstSession.session),
      ),
    );
  }

  const buckets = input.conviction.filter((b) => b.n > 0);
  const low = buckets[0];
  const high = buckets[buckets.length - 1];
  if (low && high && low !== high) {
    out.push(
      answer(
        "conviction",
        `Conviction ${high.label}: win rate ${pct(high.winRate)} (N=${high.n}). Conviction ${low.label}: win rate ${pct(low.winRate)} (N=${low.n}).`,
        Math.min(high.n, low.n),
        null,
      ),
    );
  }

  const best = minBy(
    input.tagCells.filter((c) => c.stats.expectancyDollars !== null),
    (c) => -(c.stats.expectancyDollars ?? 0),
  );
  if (best && best.stats.expectancyDollars !== null) {
    out.push(
      answer(
        "bestTag",
        `"${best.tag}": expectancy ${money(best.stats.expectancyDollars)}/trade, win rate ${pct(best.stats.winRate)}, over ${best.n} trades.`,
        best.n,
        input.tradeIdsForTag(best.tag),
      ),
    );
  }

  const weakest = minBy(
    input.strategies.filter((s) => s.stats.count > 0),
    (s) => s.stats.netPnl,
  );
  if (weakest) {
    out.push(
      answer(
        "worstStrategy",
        `${weakest.label}: ${money(weakest.stats.netPnl)} over ${weakest.stats.count} trades, win rate ${pct(weakest.stats.winRate)}.`,
        weakest.stats.count,
        weakest.tradeIds,
      ),
    );
  }

  const worstMonth = minBy(
    input.months.filter((m) => m.tradeCount > 0),
    (m) => m.netPnl,
  );
  if (worstMonth) {
    out.push(
      answer(
        "worstMonth",
        `${worstMonth.month}: ${money(worstMonth.netPnl)} over ${worstMonth.tradeCount} trades.`,
        worstMonth.tradeCount,
        input.tradeIdsForMonth(worstMonth.month),
      ),
    );
  }

  return out;
}
