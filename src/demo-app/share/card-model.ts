/**
 * Share cards: pure builders that turn figures a page already shows into
 * a small card for a trade, a trading day or a habit finding. No account
 * name, number or balance enters a card. Money appears only when the
 * caller opts in, always with its currency and never summed across
 * currencies. Every card carries the sample-size line and the
 * not-advice footer.
 */
import { formatMoney, formatR } from "../../lib/format.js";
import type { MistakeCostRow } from "../../behavioral/engine.js";
import { sampleBadge } from "../../metrics/dimensions.js";

export const PRODUCT_NAME = "DeltaBench";
export const FOOTER = "Statistics on your own past trades. Not investment advice.";
export const SHARE_FOOTER = `${FOOTER} · ${PRODUCT_NAME}`;

export interface CardStat { label: string; value: string; tone: "up" | "down" | "neutral" }
export interface ShareCard { kind: "trade" | "day" | "habit"; title: string; subtitle: string; stats: CardStat[]; sampleLine: string; footer: string }
export interface CardOptions { showDollars: boolean }
export interface CardTrade { instrument: string; direction: string; qty: number; entryPrice: number; exitPrice: number; netPnl: number; rMultiple: number | null; currency: string; localDate: string }

function tone(x: number): CardStat["tone"] {
  return x > 0 ? "up" : x < 0 ? "down" : "neutral";
}

function outcome(pnl: number): string {
  return pnl > 0 ? "Win" : pnl < 0 ? "Loss" : "Flat";
}

function trades(n: number): string {
  return `${n} trade${n === 1 ? "" : "s"}`;
}

export function sampleLine(n: number): string {
  const badge = sampleBadge(n);
  if (badge === null) return `Sample: ${trades(n)}`;
  return `Sample: ${trades(n)} (${badge === "too_few" ? "too few" : "low sample"})`;
}

function points(t: CardTrade): string {
  const sign = /short/i.test(t.direction) ? -1 : 1;
  const pts = (t.exitPrice - t.entryPrice) * sign;
  return `${pts >= 0 ? "+" : ""}${pts.toFixed(2)} pts`;
}

export function tradeCard(t: CardTrade, opts: CardOptions): ShareCard {
  const stats: CardStat[] = [{ label: "Result", value: outcome(t.netPnl), tone: tone(t.netPnl) }];
  if (opts.showDollars) {
    stats.push({ label: "Net P&L", value: formatMoney(t.netPnl, t.currency), tone: tone(t.netPnl) });
  }
  if (t.rMultiple !== null) {
    stats.push({ label: "R", value: formatR(t.rMultiple), tone: tone(t.rMultiple) });
  } else {
    stats.push({ label: "Move", value: points(t), tone: tone(t.netPnl) });
  }
  stats.push({ label: "Entry → exit", value: `${t.entryPrice} → ${t.exitPrice}`, tone: "neutral" });
  stats.push({ label: "Quantity", value: String(t.qty), tone: "neutral" });
  return {
    kind: "trade",
    title: `${t.instrument} ${t.direction}`,
    subtitle: t.localDate,
    stats,
    sampleLine: sampleLine(1),
    footer: SHARE_FOOTER,
  };
}

export function dayCard(date: string, currency: string, rows: readonly CardTrade[], opts: CardOptions): ShareCard {
  const same = rows.filter((r) => r.currency === currency);
  const wins = same.filter((r) => r.netPnl > 0).length;
  const losses = same.filter((r) => r.netPnl < 0).length;
  const net = same.reduce((s, r) => s + r.netPnl, 0);
  const stats: CardStat[] = [
    { label: "Trades", value: String(same.length), tone: "neutral" },
    { label: "Wins / losses", value: `${wins} / ${losses}`, tone: tone(wins - losses) },
  ];
  if (opts.showDollars) {
    stats.push({ label: "Net P&L", value: formatMoney(net, currency), tone: tone(net) });
  }
  const rs = same.map((r) => r.rMultiple);
  if (same.length > 0 && rs.every((r): r is number => r !== null)) {
    const totalR = rs.reduce((s, r) => s + r, 0);
    stats.push({ label: "Net R", value: formatR(totalR), tone: tone(totalR) });
  }
  return {
    kind: "day",
    title: "Trading day",
    subtitle: date,
    stats,
    sampleLine: sampleLine(same.length),
    footer: SHARE_FOOTER,
  };
}

export function habitCard(row: MistakeCostRow, currency: string, opts: CardOptions): ShareCard {
  const stats: CardStat[] = [{ label: "Occurrences", value: String(row.occurrences), tone: "neutral" }];
  if (row.pctOfGrossLosses !== null) {
    stats.push({ label: "% of gross losses", value: `${row.pctOfGrossLosses.toFixed(1)}%`, tone: "down" });
  }
  if (opts.showDollars) {
    stats.push({ label: "Total cost", value: formatMoney(row.totalCost, currency), tone: tone(row.totalCost) });
    stats.push({
      label: "Cost/occurrence",
      value: formatMoney(row.costPerOccurrence, currency),
      tone: tone(row.costPerOccurrence),
    });
  }
  return {
    kind: "habit",
    title: `Habit: ${row.tag}`,
    subtitle: "Mistake cost (heuristic, not diagnosis)",
    stats,
    sampleLine: sampleLine(row.occurrences),
    footer: SHARE_FOOTER,
  };
}

export function cardStrings(card: ShareCard): string[] {
  return [card.title, card.subtitle, card.sampleLine, card.footer, ...card.stats.flatMap((s) => [s.label, s.value])];
}

export function cardFileName(card: ShareCard): string {
  const slug = `${card.kind}-${card.subtitle}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return `deltabench-${slug.replace(/^-|-$/g, "")}.png`;
}
