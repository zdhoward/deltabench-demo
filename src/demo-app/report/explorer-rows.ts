/**
 * Explorer and strategy-table inputs for the report view. Only decides
 * which trades go where; every figure comes from the metrics catalog.
 */
import { computeStats, type StatSet } from "../../metrics/catalog.js";
import { sampleBadge, type ExplorerInput, type SampleBadge } from "../../metrics/dimensions.js";
import type { PlaybookSetup } from "../components/PlaybookPanel.js";
import { setupForTrade, setupTrades } from "../strategies/model.js";
import type { ComputedPersonaState } from "../types.js";

export type ReportSource = Pick<ComputedPersonaState, "trades" | "journal" | "instruments"> & {
  meta: { account: { timeZone: string; currency: string } };
};

export function explorerRows(
  persona: ReportSource,
  setups: readonly PlaybookSetup[],
): ExplorerInput[] {
  const { timeZone, currency } = persona.meta.account;
  return persona.trades.map((trade) => ({
    trade,
    timezone: timeZone,
    currency: persona.instruments.get(trade.instrument)?.currency ?? currency,
    strategyLabel: setupForTrade(persona, setups, trade.id)?.name ?? null,
  }));
}

export interface StrategyRow {
  key: string;
  label: string;
  stats: StatSet;
  badge: SampleBadge;
  tradeIds: string[];
}

export function strategyRows(
  persona: Pick<ComputedPersonaState, "trades" | "journal">,
  setups: readonly PlaybookSetup[],
): StrategyRow[] {
  return setups.map((setup) => {
    const trades = setupTrades(persona, setup);
    const stats = computeStats(trades);
    return {
      key: setup.id,
      label: setup.name,
      stats,
      badge: sampleBadge(stats.count),
      tradeIds: trades.map((t) => t.id),
    };
  });
}

export function badgeText(badge: SampleBadge): string | null {
  return badge === "too_few" ? "too few" : badge === "low_sample" ? "low sample" : null;
}
