/**
 * Which trades belong to which playbook setup. A trade belongs to a
 * setup when a journal note linked to it either names the setup with
 * a "[Setup: name]" marker or carries the setup's match tag. A named
 * marker wins over a tag match when one trade fits several setups.
 */
import type { Trade } from "../../domain/types.js";
import type { PlaybookSetup } from "../components/PlaybookPanel.js";
import type { ComputedPersonaState } from "../types.js";

type SetupSource = Pick<ComputedPersonaState, "journal" | "trades">;

function marker(setup: PlaybookSetup): string {
  return `[Setup: ${setup.name}]`.toLowerCase();
}

export function setupTradeIds(persona: SetupSource, setup: PlaybookSetup): Set<string> {
  const m = marker(setup);
  const ids = new Set<string>();
  for (const j of persona.journal) {
    if (j.tradeId === null) continue;
    if (j.body.toLowerCase().includes(m) || j.tags.includes(setup.matchTag)) ids.add(j.tradeId);
  }
  return ids;
}

export function setupTrades(persona: SetupSource, setup: PlaybookSetup): Trade[] {
  const ids = setupTradeIds(persona, setup);
  return persona.trades.filter((t) => ids.has(t.id));
}

export function setupForTrade(
  persona: SetupSource,
  setups: readonly PlaybookSetup[],
  tradeId: string,
): PlaybookSetup | null {
  const notes = persona.journal.filter((j) => j.tradeId === tradeId);
  if (notes.length === 0) return null;
  const named = setups.find((s) => notes.some((j) => j.body.toLowerCase().includes(marker(s))));
  if (named) return named;
  return setups.find((s) => notes.some((j) => j.tags.includes(s.matchTag))) ?? null;
}
