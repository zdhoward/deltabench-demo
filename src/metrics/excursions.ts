/**
 * Excursion analytics (v0.2-005): descriptive MFE/MAE statistics over
 * the trades that HAVE recorded excursions — honest by construction:
 * every view carries the coverage label (recorded N of M) and never
 * presents partial data as complete. Absent excursions are excluded,
 * never zero-filled. No best-exit analysis, no dataset joins, no
 * auto-computation from market data (v0.3+ when datasets exist; §47
 * forbids guessing what the file does not contain).
 */
export interface ExcursionTrade {
  netPnl: number;
  mfe: number | null;
  mae: number | null;
  strategyId: string | null;
  /** v0.3 slice-09: the value's SOURCE — auto (dataset-engine
   * bars, with provenance) or manual (recorded observation).
   * Optional: pre-slice-09 callers omit it and count as manual. */
  source?: "auto" | "manual";
}

export interface ExcursionDistribution {
  median: number;
  mean: number;
  spread: number;
  n: number;
}

export interface ExcursionOutcomeGroup {
  count: number;
  medianMfe: number | null;
  medianMae: number | null;
}

export interface ExcursionStrategyRow {
  strategyId: string;
  count: number;
  medianMfe: number | null;
  medianMae: number | null;
}

export interface ExcursionStats {
  /** the honest data-coverage label: "based on N of M trades";
   * sources splits the recorded values by origin — the mixing is
   * NEVER silent (v0.3 slice-09) */
  coverage: {
    recorded: number;
    total: number;
    sources?: { auto: number; manual: number };
  };
  mfe: ExcursionDistribution | null;
  mae: ExcursionDistribution | null;
  /** excursion vs outcome: did winners run, did losers cut early */
  winners: ExcursionOutcomeGroup | null;
  losers: ExcursionOutcomeGroup | null;
  byStrategy: ExcursionStrategyRow[];
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
 : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function distribution(values: number[]): ExcursionDistribution | null {
  if (values.length === 0) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return {
    median: median(values),
    mean,
    spread: Math.max(...values) - Math.min(...values),
    n: values.length,
  };
}

function outcomeGroup(
  trades: ExcursionTrade[],): { count: number; medianMfe: number | null; medianMae: number | null } {
  const mfes = trades.map((t) => t.mfe).filter((v): v is number => v !== null);
  const maes = trades.map((t) => t.mae).filter((v): v is number => v !== null);
  return {
    count: trades.length,
    medianMfe: mfes.length > 0 ? median(mfes) : null,
    medianMae: maes.length > 0 ? median(maes) : null,
  };
}

/** Descriptive excursion statistics for one scope. Trades without
 * recorded excursions count toward `total` and toward neither
 * distribution — the coverage label states the gap. */
export function excursionStats(trades: ExcursionTrade[]): ExcursionStats {
  const withMfe = trades.filter((t) => t.mfe !== null);
  const withMae = trades.filter((t) => t.mae !== null);
  const winnersAll = trades.filter((t) => t.netPnl > 0);
  const losersAll = trades.filter((t) => t.netPnl < 0);
  const winners = winnersAll.filter((t) => t.mfe !== null || t.mae !== null);
  const losers = losersAll.filter((t) => t.mfe !== null || t.mae !== null);

  const byStrategy = new Map<string, ExcursionTrade[]>();
  for (const t of trades) {
    if (t.strategyId === null) continue;
    if (t.mfe === null && t.mae === null) continue;
    const list = byStrategy.get(t.strategyId) ?? [];
    list.push(t);
    byStrategy.set(t.strategyId, list);
  }

  const recordedTrades = trades.filter((t) => t.mfe !== null || t.mae !== null);
  const autoCount = recordedTrades.filter((t) => t.source === "auto").length;
  const manualCount = recordedTrades.length - autoCount;
  return {
    coverage: {
      recorded: withMfe.length > 0 || withMae.length > 0
        ? Math.max(withMfe.length, withMae.length)
 : 0,
      total: trades.length,
      // the split carries information ONLY when auto values exist
      // (pre-slice-09 callers are all-manual — unchanged shape)
      ...(autoCount > 0
        ? { sources: { auto: autoCount, manual: manualCount } }
 : {}),
    },
    mfe: distribution(withMfe.map((t) => t.mfe!)),
    mae: distribution(withMae.map((t) => t.mae!)),
    winners: winners.length > 0 ? outcomeGroup(winners) : null,
    losers: losers.length > 0 ? outcomeGroup(losers) : null,
    byStrategy: [...byStrategy.entries()]
      .map(([strategyId, list]) => ({
        strategyId,
        ...outcomeGroup(list),
      }))
      .sort((a, b) => b.count - a.count),
  };
}
