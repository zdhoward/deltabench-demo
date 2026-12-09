/**
 * Display money formatter with thousands separators, currency symbols,
 * and optional explicit +/- signs for P&L surfaces (always paired with tnum).
 */

const SYMBOLS: Record<string, string> = {
  USD: "$",
  CAD: "CA$",
  EUR: "€",
  GBP: "£",
};

export function fmtCurrency(
  amount: number,
  currency: string,
  opts: { signed?: boolean; decimals?: number } = {},
): string {
  const { signed = false, decimals = 2 } = opts;
  const normalized = Math.abs(amount) < 0.005 ? 0 : amount;
  const sign =
    normalized < 0 ? "-" : signed && normalized > 0 ? "+" : "";
  const sym = SYMBOLS[currency] ?? `${currency} `;
  const formatted = Math.abs(normalized).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}${sym}${formatted}`;
}

export function fmtCompactCurrency(
  amount: number,
  currency: string,
  opts: { signed?: boolean } = {},
): string {
  const { signed = true } = opts;
  const normalized = Math.abs(amount) < 0.005 ? 0 : amount;
  const sign = normalized < 0 ? "-" : signed && normalized > 0 ? "+" : "";
  const sym = SYMBOLS[currency] ?? "";
  const abs = Math.abs(normalized);
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}${sym}${(abs / 1_000).toFixed(1)}k`;
  if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(2)}k`;
  return `${sign}${sym}${Math.round(abs)}`;
}
