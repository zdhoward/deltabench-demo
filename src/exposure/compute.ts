/**
 * The ONE exposure engine ( audit §6):
 * a pure rollup over the DERIVED open-position data.
 *
 * Laws encoded here:
 * - PER-CURRENCY, never blended: the output is one section per
 *   currency; a symbol never crosses sections.
 * - COMPUTED FROM IMPORTED DATA ONLY: value = qty × the account+
 *   instrument's LAST IMPORTED FILL price × the instruments
 *   registry pointValue (unknown instruments default 1, the
 *   matcher's own law). There is no market feed and none is
 *   invented — every consumer labels this "at last fill".
 * - CONCENTRATION warns on GROSS (never net — a hedged dominating
 *   symbol is still concentration), at >= 50% of the currency's
 *   gross exposure (default judgment call, named in the SPEC; no
 *   config surface).
 * - Zero open positions = the honest empty (no fabricated rows).
 */

export const CONCENTRATION_THRESHOLD = 0.5;

export type ExposurePositionInput = {
  readonly positionId: string;
  readonly accountId: string;
  readonly accountName: string;
  readonly currency: string;
  readonly instrument: string;
  readonly assetClass: string;
  readonly direction: "long" | "short";
  readonly qtyOpen: number;
  readonly avgEntry: number;
  /** the account+instrument's latest IMPORTED fill price */
  readonly lastPrice: number;
  readonly pointValue: number;
};

export type SymbolExposure = {
  readonly instrument: string;
  readonly assetClass: string;
  readonly currency: string;
  /** the symbol's OPEN position ids — exactly one means the fold
   * links the CONCRETE position detail  */
  readonly positionIds: readonly string[];
  readonly side: "long" | "short" | "flat";
  /** net signed qty across the symbol's positions in this currency */
  readonly qty: number;
  /** sum of qtyOpen × avgEntry × pointValue (the imported cost) */
  readonly costBasis: number;
  /** net signed qty × lastPrice × pointValue, aggregated per position */
  readonly valueAtLast: number;
  /** sum of |per-position values| — the concentration measure
   * (GROSS, never net: a hedged dominating symbol is still
   * concentration) */
  readonly grossValue: number;
};

export type AssetClassRollup = {
  readonly assetClass: string;
  readonly gross: number;
  readonly net: number;
};

export type CurrencyExposure = {
  readonly currency: string;
  readonly long: number;
  readonly short: number;
  readonly gross: number;
  readonly net: number;
  readonly symbols: readonly SymbolExposure[];
  readonly byAssetClass: readonly AssetClassRollup[];
  /** symbols at >= 50% of this currency's gross exposure */
  readonly concentrated: readonly string[];
};

/** signed value of one position at its last imported fill */
function positionValue(p: ExposurePositionInput): number {
  const v = p.qtyOpen * p.lastPrice * p.pointValue;
  return p.direction === "short" ? -v : v;
}

export function computeExposure(
  positions: readonly ExposurePositionInput[],): CurrencyExposure[] {
  // group by currency — the never-blend law starts here
  const byCurrency = new Map<string, ExposurePositionInput[]>();
  for (const p of positions) {
    const arr = byCurrency.get(p.currency);
    if (arr) arr.push(p);
    else byCurrency.set(p.currency, [p]);
  }

  const out: CurrencyExposure[] = [];
  for (const [currency, group] of byCurrency) {
    let long = 0;
    let short = 0;

    // symbol rows: group by instrument within the currency
    const symbolAgg = new Map<
      string,
      { instrument: string; assetClass: string; positionIds: string[]; netQty: number; costBasis: number; value: number; gross: number }
    >();
    for (const p of group) {
      const signed = p.direction === "short" ? -p.qtyOpen : p.qtyOpen;
      const v = positionValue(p);
      if (p.direction === "long") long += Math.abs(v);
      else short += Math.abs(v);
      const row = symbolAgg.get(p.instrument) ?? {
        instrument: p.instrument,
        assetClass: p.assetClass,
        positionIds: [] as string[],
        netQty: 0,
        costBasis: 0,
        value: 0,
        gross: 0,
      };
      row.positionIds.push(p.positionId);
      row.netQty += signed;
      row.costBasis += p.qtyOpen * p.avgEntry * p.pointValue;
      row.value += v;
      row.gross += Math.abs(v);
      symbolAgg.set(p.instrument, row);
    }

    const gross = long + short;

    const symbols: SymbolExposure[] = [...symbolAgg.values()]
      .map((row) => ({
        instrument: row.instrument,
        assetClass: row.assetClass,
        positionIds: row.positionIds,
        currency,
        side: row.netQty > 0 ? ("long" as const) : row.netQty < 0 ? ("short" as const) : ("flat" as const),
        qty: row.netQty,
        costBasis: row.costBasis,
        valueAtLast: row.value,
        grossValue: row.gross,
      }))
      .sort((a, b) => Math.abs(b.valueAtLast) - Math.abs(a.valueAtLast));

    // asset-class rollups on gross/net
    const classAgg = new Map<string, { assetClass: string; gross: number; net: number }>();
    for (const s of symbols) {
      const row = classAgg.get(s.assetClass) ?? {
        assetClass: s.assetClass,
        gross: 0,
        net: 0,
      };
      row.gross += Math.abs(s.valueAtLast);
      row.net += s.valueAtLast;
      classAgg.set(s.assetClass, row);
    }

    // concentration on GROSS per symbol (the hedged-dominating law)
    const concentrated =
      gross > 0
        ? symbols
            .filter((s) => s.grossValue >= CONCENTRATION_THRESHOLD * gross)
            .map((s) => s.instrument)
 : [];

    out.push({
      currency,
      long,
      short,
      gross,
      net: long - short,
      symbols,
      byAssetClass: [...classAgg.values()].sort((a, b) => b.gross - a.gross),
      concentrated,
    });
  }
  return out.sort((a, b) => b.gross - a.gross);
}
