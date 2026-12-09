/** Per-currency money formatting (SPEC C4): one line per currency,
 * never a combined total across currencies. */
export interface CurrencyTotalLine {
  currency: string;
  netPnl: number;
  tradeCount: number;
}

export function formatCurrencyTotals(totals: CurrencyTotalLine[]): string[] {
  return [...totals]
    .sort((a, b) => a.currency.localeCompare(b.currency))
    .map(
      (t) =>
        `${t.currency} ${t.netPnl.toFixed(2)} · ${t.tradeCount} trade${t.tradeCount === 1 ? "" : "s"}`,);
}

/** Always 2 dp, always with the currency code, sign after the code. */
export function formatMoney(amount: number, currency: string): string {
  return `${currency} ${amount.toFixed(2)}`;
}

/** R multiple: an em dash when there is no known point value. */
export function formatR(r: number | null): string {
  return r === null ? "—" : `${r.toFixed(2)}R`;
}

/** Trade duration: largest two units that fit, e.g. 11m 5s / 2h 30m / 45s. */
export function formatDuration(secs: number): string {
  if (secs < 60) return `${Math.floor(secs)}s`;
  const minutes = Math.floor(secs / 60);
  const hours = Math.floor(minutes / 60);
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  return `${minutes}m ${Math.floor(secs % 60)}s`;
}
