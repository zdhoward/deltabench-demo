/** Forex pip math — the pure layer.
 *
 * The honesty law: pips are DIMENSIONLESS (a price-distance unit),
 * never money. Trades surfaces show pip distance beside the
 * account-currency P&L AS GIVEN by the statement — no conversion,
 * no blend, no fabricated rate. Pip VALUE (money per pip) depends
 * on the pair and conversion; without live rates it stays the
 * founder's declared number in the calculator (slice 07's law).
 *
 * The convention here is the industry standard, NAMED on every
 * surface that uses it: a pair quoted in JPY pip = 0.01; every
 * other FX pair pip = 0.0001. Derived from the pair's structure,
 * never silently overridden. */

export const PIP_CONVENTION_COPY =
  "Pip size by pair convention: JPY-quoted pairs 0.01, all other FX pairs 0.0001.";

/** ISO-4217 active currency codes — the closed, stable standard.
 * A pair's both halves must be on it (BTCUSD is CRYPTO, XAUUSD
 * is a metal — neither is an FX pair, never a pip guess). */
const ISO4217 = new Set([
  "AED", "AFN", "ALL", "AMD", "ANG", "AOA", "ARS", "AUD", "AWG", "AZN",
  "BAM", "BBD", "BDT", "BGN", "BHD", "BIF", "BMD", "BND", "BOB", "BRL",
  "BSD", "BTN", "BWP", "BYN", "BZD", "CAD", "CDF", "CHF", "CLP", "CNY",
  "COP", "CRC", "CUP", "CVE", "CZK", "DJF", "DKK", "DOP", "DZD", "EGP",
  "ERN", "ETB", "EUR", "FJD", "FKP", "GBP", "GEL", "GHS", "GIP", "GMD",
  "GNF", "GTQ", "GYD", "HKD", "HNL", "HRK", "HTG", "HUF", "IDR", "ILS",
  "INR", "IQD", "IRR", "ISK", "JMD", "JOD", "JPY", "KES", "KGS", "KHR",
  "KMF", "KPW", "KRW", "KWD", "KYD", "KZT", "LAK", "LBP", "LKR", "LRD",
  "LSL", "LYD", "MAD", "MDL", "MGA", "MKD", "MMK", "MNT", "MOP", "MRU",
  "MUR", "MVR", "MWK", "MXN", "MYR", "MZN", "NAD", "NGN", "NIO", "NOK",
  "NPR", "NZD", "OMR", "PAB", "PEN", "PGK", "PHP", "PKR", "PLN", "PYG",
  "QAR", "RON", "RSD", "RUB", "RWF", "SAR", "SBD", "SCR", "SDG", "SEK",
  "SGD", "SHP", "SLE", "SOS", "SRD", "SSP", "STN", "SVC", "SYP", "SZL",
  "THB", "TJS", "TMT", "TND", "TOP", "TRY", "TTD", "TWD", "TZS", "UAH",
  "UGX", "USD", "UYU", "UZS", "VES", "VND", "VUV", "WST", "XAF", "XCD",
  "XOF", "XPF", "YER", "ZAR", "ZMW",
]);

/** A recognizable FX pair: six-letter SYMBOL/symbol or SYMBOLsymbol
 * with a 3-letter base and a 3-letter quote (EURUSD, EUR/USD,
 * eurusd). Not a forex instrument → null, never a guess. */
export function fxPair(raw: string): { base: string; quote: string } | null {
  const s = raw.trim().toUpperCase().replace("/", "").replace(":", "");
  if (!/^[A-Z]{6}$/.test(s)) return null;
  const base = s.slice(0, 3);
  const quote = s.slice(3, 6);
  if (!ISO4217.has(base) || !ISO4217.has(quote)) return null;
  return { base, quote };
}

/** Is this an account's or trade's FOREX instrument? (assetClass
 * 'forex' OR a recognizable six-letter FX pair symbol.) */
export function isForexInstrument(
  symbol: string,
  assetClass: string | null | undefined,): boolean {
  if (assetClass === "forex") return true;
  if (assetClass != null && assetClass !== "forex") return false;
  return fxPair(symbol) != null;
}

/** The pip size for an FX pair — the industry convention, named on
 * the surface: JPY-quoted pairs 0.01, everything else 0.0001.
 * A non-FX symbol → null (never a guess). */
export function pipSizeForPair(symbol: string): number | null {
  const pair = fxPair(symbol);
  if (!pair) return null;
  return pair.quote === "JPY" ? 0.01 : 0.0001;
}

/** Pip distance between two prices — DIMENSIONLESS pips, absolute.
 * Null inputs → null (never fabricated). */
export function pipDistance(
  entry: number | null,
  exit: number | null,
  symbol: string,): number | null {
  const pipSize = pipSizeForPair(symbol);
  if (pipSize == null || entry == null || exit == null) return null;
  return round2(Math.abs(exit - entry) / pipSize);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
