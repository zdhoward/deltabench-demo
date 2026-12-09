import type { CurrencyCashSummary } from "./types.js";
import {
  largestRemainderAllocation,
  type Holding,
} from "../metrics/holdings.js";
import { xirr } from "../metrics/catalog.js";
import type { AssetClass, Instrument, Trade } from "../domain/types.js";

export interface AllocationSleeveRow {
  holding: Holding;
  weightPct: number;
  currency: string;
  assetClass: AssetClass;
}

export interface CurrencyHoldingsSleeve {
  currency: string;
  rows: AllocationSleeveRow[];
  totalMark: number;
  totalCostBasis: number;
  totalUnrealized: number;
}

export interface CurrencyValuation {
  currency: string;
  holdingsMark: number;
  holdingsCostBasis: number;
  holdingsUnrealized: number;
  realizedPnl: number;
  dividendsAndInterest: number;
  netContributions: number;
  uninvestedCash: number;
  totalEquity: number;
}

export interface CurrencyXirrResult {
  currency: string;
  rate: number | null;
  flowCount: number;
  terminalValue: number;
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Group holdings strictly by currency and compute largest-remainder weights
 * within each currency sleeve so currencies are NEVER summed unconverted (SC-01).
 */
export function groupHoldingsByCurrency(
  holdings: Holding[],
  instruments: Map<string, Instrument>,
  defaultCurrency: string,
): CurrencyHoldingsSleeve[] {
  const byCcy = new Map<string, { holding: Holding; assetClass: AssetClass }[]>();
  for (const h of holdings) {
    const inst = instruments.get(h.symbol);
    const ccy = inst?.currency ?? defaultCurrency;
    const assetClass = inst?.assetClass ?? "stock";
    const list = byCcy.get(ccy) ?? [];
    list.push({ holding: h, assetClass });
    byCcy.set(ccy, list);
  }

  const sleeves: CurrencyHoldingsSleeve[] = [];
  for (const [ccy, entries] of byCcy.entries()) {
    const allocs = largestRemainderAllocation(
      entries.map((e) => Math.abs(e.holding.currentValue)),
    );
    const totalMark = r2(
      entries.reduce((s, e) => s + Math.abs(e.holding.currentValue), 0),
    );
    const totalCostBasis = r2(
      entries.reduce(
        (s, e) => s + Math.abs(e.holding.currentValue - e.holding.unrealized),
        0,
      ),
    );
    const totalUnrealized = r2(
      entries.reduce((s, e) => s + e.holding.unrealized, 0),
    );
    sleeves.push({
      currency: ccy,
      rows: entries.map((e, idx) => ({
        holding: e.holding,
        weightPct: allocs[idx]?.display ?? 0,
        currency: ccy,
        assetClass: e.assetClass,
      })),
      totalMark,
      totalCostBasis,
      totalUnrealized,
    });
  }

  // Account primary currency first, then alphabetical
  sleeves.sort((a, b) => {
    if (a.currency === defaultCurrency) return -1;
    if (b.currency === defaultCurrency) return 1;
    return a.currency.localeCompare(b.currency);
  });
  return sleeves;
}

/**
 * Compute internally consistent per-currency equity valuation (SC-01 & SC-04):
 *   totalEquity = uninvestedCash + holdingsMark
 * where uninvestedCash never double-counts or drops cash when holdings exist,
 * and deposits alone never register as investment profit.
 */
export function computePerCurrencyValuations(input: {
  accountCurrency: string;
  startingBalance: number;
  trades: Trade[];
  instruments: Map<string, Instrument>;
  holdingsByCurrency: CurrencyHoldingsSleeve[];
  cashByCurrency: CurrencyCashSummary[];
}): CurrencyValuation[] {
  const {
    accountCurrency,
    startingBalance,
    trades,
    instruments,
    holdingsByCurrency,
    cashByCurrency,
  } = input;

  const currencies = new Set<string>([accountCurrency]);
  for (const h of holdingsByCurrency) currencies.add(h.currency);
  for (const c of cashByCurrency) currencies.add(c.currency);

  const realizedByCcy = new Map<string, number>();
  for (const t of trades) {
    const ccy = instruments.get(t.instrument)?.currency ?? accountCurrency;
    currencies.add(ccy);
    realizedByCcy.set(ccy, (realizedByCcy.get(ccy) ?? 0) + t.netPnl);
  }

  const holdingsMap = new Map(holdingsByCurrency.map((s) => [s.currency, s]));
  const cashMap = new Map(cashByCurrency.map((c) => [c.currency, c]));

  const out: CurrencyValuation[] = [];
  for (const ccy of currencies) {
    const hSleeve = holdingsMap.get(ccy);
    const cSleeve = cashMap.get(ccy);
    const holdingsMark = hSleeve?.totalMark ?? 0;
    const holdingsCostBasis = hSleeve?.totalCostBasis ?? 0;
    const holdingsUnrealized = hSleeve?.totalUnrealized ?? 0;
    const realizedPnl = r2(realizedByCcy.get(ccy) ?? 0);

    const hasCashFlows = Boolean(
      cSleeve && cSleeve.items.some((i) => i.type === "deposit" || i.type === "withdrawal"),
    );
    const netContributions = cSleeve
      ? r2(cSleeve.deposits - cSleeve.withdrawals)
      : 0;
    const dividendsAndInterest = cSleeve
      ? r2(cSleeve.dividends + cSleeve.interestAndFees)
      : 0;

    // Capital base in this currency: if explicit deposit/withdrawal rows exist, use them;
    // otherwise fall back to startingBalance for the primary account currency only.
    const capitalBase = hasCashFlows
      ? netContributions
      : ccy === accountCurrency
        ? startingBalance
        : 0;

    // Cash remaining after paying open holdings' cost basis (clamped at 0 for margin/short demos)
    const rawUninvested = r2(
      capitalBase + realizedPnl + dividendsAndInterest - holdingsCostBasis,
    );
    const uninvestedCash = Math.max(0, rawUninvested);
    const totalEquity = r2(uninvestedCash + holdingsMark);

    out.push({
      currency: ccy,
      holdingsMark,
      holdingsCostBasis,
      holdingsUnrealized,
      realizedPnl,
      dividendsAndInterest,
      netContributions,
      uninvestedCash,
      totalEquity,
    });
  }

  out.sort((a, b) => {
    if (a.currency === accountCurrency) return -1;
    if (b.currency === accountCurrency) return 1;
    return a.currency.localeCompare(b.currency);
  });
  return out;
}

/**
 * Compute single-currency XIRR strictly from external flows in `currency`
 * and the matching single-currency terminal valuation (SC-01 & SC-04).
 */
export function computeCurrencyXirr(input: {
  currency: string;
  cashSummary: CurrencyCashSummary | undefined;
  valuation: CurrencyValuation | undefined;
  terminalTs: Date;
}): CurrencyXirrResult {
  const { currency, cashSummary, valuation, terminalTs } = input;
  const flowItems = (cashSummary?.items ?? []).filter(
    (c) => c.type === "deposit" || c.type === "withdrawal",
  );
  const terminalValue = valuation?.totalEquity ?? 0;

  if (flowItems.length < 2 || terminalValue <= 0) {
    return {
      currency,
      rate: null,
      flowCount: flowItems.length,
      terminalValue,
    };
  }

  const flows: { ts: Date; amount: number }[] = flowItems.map((c) => ({
    ts: new Date(c.ts),
    amount: c.type === "deposit" ? -Math.abs(c.amount) : Math.abs(c.amount),
  }));
  flows.push({ ts: terminalTs, amount: terminalValue });

  return {
    currency,
    rate: xirr(flows),
    flowCount: flowItems.length,
    terminalValue,
  };
}
