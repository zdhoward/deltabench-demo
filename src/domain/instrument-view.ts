/**
 * The instrument view (SPEC F4): what the trades list and dashboard
 * show for a raw stored name — root, contract, canonical symbol, and
 * whether the point value is known (P&L in R is only offered then).
 */
import { resolveFuturesContract } from "./instrument-seed.js";
import { canonicalSymbol } from "./instruments.js";
import type { Instrument } from "./types.js";

export interface InstrumentView {
  root: string;
  contract: string | null;
  canonical: string;
  pointValueKnown: boolean;
}

const NT8_CONTRACT = /^([A-Z0-9]+)\s+\d{2}-\d{2}$/;

/** `contract` keeps the uppercased raw name when it differs from the
 * root — a bare root or a venue-less symbol has no contract suffix. */
export function describeInstrument(
  raw: string,
  known: Map<string, Instrument>,): InstrumentView {
  const upper = raw.trim().toUpperCase();
  const resolved = resolveFuturesContract(raw);
  const canonical = resolved ?? canonicalSymbol(raw);
  const root = resolved
    ? canonical.split("@")[0]!
 : (upper.match(NT8_CONTRACT)?.[1] ?? canonical);
  return {
    root,
    contract: upper !== root ? upper : null,
    canonical,
    pointValueKnown:
      known.get(canonical)?.isStub === false || resolved !== null,
  };
}
