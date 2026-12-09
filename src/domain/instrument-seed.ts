/**
 * Futures instrument seed (SPEC F4): point values for the 12 required
 * roots, NT8 contract-name resolution ("ES 12-25" -> ES@CME), and a
 * seeded registry. Unknown futures keep the stub behaviour
 * (pointValue 1, isStub) — the import never blocks.
 */
import { InstrumentRegistry } from "./instruments.js";
import type { Instrument } from "./types.js";

export const FUTURES_SEED: Instrument[] = [
  { symbol: "ES@CME", name: "E-mini S&P 500", assetClass: "futures", exchange: "CME", currency: "USD", pointValue: 50, tickSize: 0.25, isStub: false },
  { symbol: "MES@CME", name: "Micro E-mini S&P 500", assetClass: "futures", exchange: "CME", currency: "USD", pointValue: 5, tickSize: 0.25, isStub: false },
  { symbol: "NQ@CME", name: "E-mini Nasdaq-100", assetClass: "futures", exchange: "CME", currency: "USD", pointValue: 20, tickSize: 0.25, isStub: false },
  { symbol: "MNQ@CME", name: "Micro E-mini Nasdaq-100", assetClass: "futures", exchange: "CME", currency: "USD", pointValue: 2, tickSize: 0.25, isStub: false },
  { symbol: "YM@CBOT", name: "E-mini Dow", assetClass: "futures", exchange: "CBOT", currency: "USD", pointValue: 5, tickSize: 1, isStub: false },
  { symbol: "MYM@CBOT", name: "Micro E-mini Dow", assetClass: "futures", exchange: "CBOT", currency: "USD", pointValue: 0.5, tickSize: 1, isStub: false },
  { symbol: "RTY@CME", name: "E-mini Russell 2000", assetClass: "futures", exchange: "CME", currency: "USD", pointValue: 50, tickSize: 0.1, isStub: false },
  { symbol: "M2K@CME", name: "Micro E-mini Russell 2000", assetClass: "futures", exchange: "CME", currency: "USD", pointValue: 5, tickSize: 0.1, isStub: false },
  { symbol: "CL@NYMEX", name: "Crude Oil", assetClass: "futures", exchange: "NYMEX", currency: "USD", pointValue: 1000, tickSize: 0.01, isStub: false },
  { symbol: "MCL@NYMEX", name: "Micro Crude Oil", assetClass: "futures", exchange: "NYMEX", currency: "USD", pointValue: 100, tickSize: 0.01, isStub: false },
  { symbol: "GC@COMEX", name: "Gold", assetClass: "futures", exchange: "COMEX", currency: "USD", pointValue: 100, tickSize: 0.1, isStub: false },
  { symbol: "MGC@COMEX", name: "Micro Gold", assetClass: "futures", exchange: "COMEX", currency: "USD", pointValue: 10, tickSize: 0.1, isStub: false },
];

const SEED_BY_ROOT = new Map(
  FUTURES_SEED.map((i) => [i.symbol.split("@")[0]!, i.symbol]),);

const SEED_SYMBOLS = new Set(FUTURES_SEED.map((i) => i.symbol));

const NT8_CONTRACT = /^([A-Z0-9]+)\s+\d{2}-\d{2}$/;

/** Resolve an NT8 contract name / bare root / canonical symbol to its
 * canonical seed symbol, or null when it is not a seeded future. */
export function resolveFuturesContract(raw: string): string | null {
  const s = raw.trim().toUpperCase();
  if (s === "") return null;
  if (SEED_SYMBOLS.has(s)) return s;
  const seedSymbol = SEED_BY_ROOT.get(s);
  if (seedSymbol) return seedSymbol;
  const contract = s.match(NT8_CONTRACT);
  if (contract) return SEED_BY_ROOT.get(contract[1]!) ?? null;
  return null;
}

export function createSeededRegistry(): InstrumentRegistry {
  return new InstrumentRegistry(FUTURES_SEED);
}

/** Resolve an instrument for P&L: seed first, existing stub behaviour
 * for anything unknown (never blocks the import). */
export function resolveInstrument(
  registry: InstrumentRegistry,
  raw: string,): Instrument {
  return (
    registry.resolve(resolveFuturesContract(raw) ?? raw) ??
    registry.resolveOrCreate(raw));
}
