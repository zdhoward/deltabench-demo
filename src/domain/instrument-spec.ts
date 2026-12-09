/**
 * Instrument-spec lookup for the calculator's contracts mode
 * — PURE, through the SAME shipped resolution the
 * matcher uses (seed registry + NT8 contract-name aliases).
 * Unknown symbols resolve to an honest stub (point value 1,
 * isStub true) — never a fabricated spec. Client-safe: no DB, no
 * node builtins (the repo layer re-exports this for its API).
 */
import {
  createSeededRegistry,
  resolveInstrument,
} from "./instrument-seed.js";

export interface InstrumentSpec {
  symbol: string;
  assetClass: string;
  pointValue: number;
  tickSize: number | null;
  isStub: boolean;
}

export function instrumentSpecFor(raw: string): InstrumentSpec {
  const registry = createSeededRegistry();
  const instr = resolveInstrument(registry, raw);
  return {
    symbol: instr.symbol,
    assetClass: instr.assetClass,
    pointValue: instr.pointValue,
    tickSize: instr.tickSize ?? null,
    isStub: instr.isStub ?? false,
  };
}
