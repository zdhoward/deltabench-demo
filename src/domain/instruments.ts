import type { Instrument } from "./types.js";

/**
 * Instrument registry (DIVE3 A3).
 * Canonical format SYMBOL@VENUE. Aliases resolve at import time;
 * unknown symbols auto-create stub instruments (flagged, P&L never blocks).
 */
export class InstrumentRegistry {
  private bySymbol = new Map<string, Instrument>();
  private aliases = new Map<string, string>(); // alias -> canonical

  constructor(seed: Instrument[] = []) {
    for (const i of seed) this.upsert(i);
  }

  upsert(instr: Instrument): void {
    const canon = canonicalSymbol(instr.symbol);
    this.bySymbol.set(canon, { ...instr, symbol: canon });
  }

  addAlias(alias: string, canonical: string): void {
    this.aliases.set(normalizeAlias(alias), canonicalSymbol(canonical));
  }

  /** Resolve an alias/venue-variant to canonical, or null. */
  resolve(symbol: string): Instrument | null {
    const canon = canonicalSymbol(symbol);
    const direct = this.bySymbol.get(canon);
    if (direct) return direct;
    const viaAlias = this.aliases.get(normalizeAlias(symbol));
    if (viaAlias) return this.bySymbol.get(viaAlias) ?? null;
    return null;
  }

  /** DIVE3: unresolvable symbols auto-create a stub, guessed by pattern. */
  resolveOrCreate(symbol: string): Instrument {
    const existing = this.resolve(symbol);
    if (existing) return existing;
    const stub: Instrument = {
      symbol: canonicalSymbol(symbol),
      assetClass: guessAssetClass(symbol),
      currency: "USD",
      pointValue: 1,
      isStub: true,
    };
    this.upsert(stub);
    return stub;
  }

  all(): Instrument[] {
    return [...this.bySymbol.values()];
  }
}

export function canonicalSymbol(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  if (trimmed.includes("@")) return trimmed;
  // no venue: keep as-is (venue-less canonical for crypto/forex majors)
  return trimmed;
}

function normalizeAlias(raw: string): string {
  return raw.trim().toUpperCase();
}

export function guessAssetClass(raw: string): Instrument["assetClass"] {
  const s = raw.trim().toUpperCase();
  if (/^[A-Z]+[FGHJKMNQUVXZ]\d{1,4}$/.test(s)) return "futures"; // ESZ2026, NQH26
  if (/^\d+[CP]\d+/.test(s)) return "option"; // 240115C00150000
  if (s.includes("-C") || s.includes("-P")) {
    if (/\d/.test(s)) return "option";
  }
  if (/^[A-Z]{6}$/.test(s) && /(USD|EUR|JPY|GBP|CHF|CAD|AUD)$/.test(s))
    return "forex"; // EURUSD
  if (/^(BTC|ETH|SOL|XRP|DOGE|ADA|AVAX|LINK|DOT|MATIC)/.test(s))
    return "crypto";
  if (s.length <= 5 && /^[A-Z.]+$/.test(s)) return "stock";
  return "other";
}
