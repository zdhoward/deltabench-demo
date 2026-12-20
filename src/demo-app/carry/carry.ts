/**
 * Prompt carry for journal notes: builds a deterministic structuring prompt
 * the user takes to an assistant of their choosing, then validates the
 * pasted reply in the browser (schema shape, taxonomy membership, numbers
 * limited to the prompt, trade refs limited to the linked trades). Pure; no
 * network. Invalid pastes are rejected with reasons, never coerced.
 */
import { createHash } from "node:crypto";
import {
  CONTEXT_TAGS,
  DISCIPLINE_TAGS,
  EMOTION_TAGS,
  MISTAKE_TAGS,
  TAG_COUNT,
  TAXONOMY_VERSION,
} from "../../taxonomy/tags.js";
import {
  StructuredEntrySchema,
  refIsAllowed,
  validateNumericClaims,
  type StructuredEntry,
  type StructuringContext,
} from "./contract.js";

export const PROMPT_TEMPLATE_ID = "carry-structuring-v1";

const TEMPLATE_SOURCE = `DeltaBench journal structuring prompt (template: ${PROMPT_TEMPLATE_ID}, taxonomy v${TAXONOMY_VERSION}, ${TAG_COUNT} tags).

You are structuring a trading journal entry into a fixed JSON shape. The entry and the mechanical context below are ALL the information you have.

JOURNAL ENTRY (timestamp: {{ENTRY_TS}}):
{{ENTRY_BODY}}

POSITIONS OPEN AT THE ENTRY'S TIME (from the user's own records):
{{OPEN_POSITIONS}}

TRADES LINKED TO THIS ENTRY:
{{LINKED_TRADES}}

TAXONOMY (use ONLY these tags, exactly as written):
emotion: {{EMOTION_TAGS}}
mistake: {{MISTAKE_TAGS}}
discipline: {{DISCIPLINE_TAGS}}
context: {{CONTEXT_TAGS}}

Reply with ONLY a JSON object of exactly this shape:
{
  "summary": "<=500 chars of prose",
  "setup": "<=120 chars, or null",
  "timeframe": "<=60 chars, or null",
  "conviction": <integer 1-10, or null if the entry does not say>,
  "emotions": ["up to 6 emotion tags"],
  "mistakes": ["up to 6 mistake tags"],
  "context": { "pre_news": <true|false>, "after_loss": <true|false>, "session_stage": "open"|"mid"|"close"|"off_hours"|null },
  "tags": ["up to 12 tags from any family above"],
  "trade_refs": ["only the linked trade ids listed above, if any"],
  "confidence": "high"|"medium"|"low"
}

RULES:
- Every tag must come from the taxonomy above, exactly as written. Do not invent or translate tags.
- conviction is an integer 1-10, or null when the entry does not state one.
- Do not invent numbers: every number in "summary" must appear in this prompt (the entry text, the positions, or the linked trades). Do not compute new numbers.
- "trade_refs" may only contain the linked trade ids listed above; use [] when there are none.
- Reply with the JSON object only — no markdown fences, no commentary.`;

export const PROMPT_TEMPLATE_HASH: string = createHash("sha256")
  .update(TEMPLATE_SOURCE)
  .digest("hex");

export interface CarryContext {
  entryTs: string;
  body: string;
  openPositions: {
    instrument: string;
    direction: "long" | "short";
    qtyOpen: number;
    avgEntry: number;
  }[];
  linkedTrades: { id: string; instrument: string; netPnl: number }[];
}

function renderPositions(positions: CarryContext["openPositions"]): string {
  if (positions.length === 0) return "none";
  return positions
    .map((p) => `- ${p.instrument} ${p.direction} ${p.qtyOpen} @ ${p.avgEntry}`)
    .join("\n");
}

function renderTrades(trades: CarryContext["linkedTrades"]): string {
  if (trades.length === 0) return "none";
  return trades.map((t) => `- ${t.id} (${t.instrument}, net ${t.netPnl})`).join("\n");
}

export function buildStructuringPrompt(ctx: CarryContext): string {
  const values: Record<string, string> = {
    ENTRY_TS: ctx.entryTs,
    ENTRY_BODY: ctx.body,
    OPEN_POSITIONS: renderPositions(ctx.openPositions),
    LINKED_TRADES: renderTrades(ctx.linkedTrades),
    EMOTION_TAGS: EMOTION_TAGS.join(", "),
    MISTAKE_TAGS: MISTAKE_TAGS.join(", "),
    DISCIPLINE_TAGS: DISCIPLINE_TAGS.join(", "),
    CONTEXT_TAGS: CONTEXT_TAGS.join(", "),
  };
  // A single pass so a "{{...}}" or "$&" inside the user's note is never re-expanded.
  return TEMPLATE_SOURCE.replace(/\{\{([A-Z_]+)\}\}/g, (m, key: string) => values[key] ?? m);
}

export function carryAllowedNumbers(ctx: CarryContext): Set<number> {
  const allowed = new Set<number>();
  for (const source of [ctx.body, renderPositions(ctx.openPositions), renderTrades(ctx.linkedTrades)]) {
    for (const token of source.match(/-?\d+(\.\d+)?/g) ?? []) {
      allowed.add(Number(token));
    }
  }
  return allowed;
}

export function carryStructuringContext(ctx: CarryContext): StructuringContext {
  return {
    allowedNumbers: carryAllowedNumbers(ctx),
    allowedTradeRefs: new Set(ctx.linkedTrades.map((t) => t.id)),
  };
}

export type PasteValidation =
  | { ok: true; entry: StructuredEntry }
  | { ok: false; reasons: string[] };

export function validateCarryPaste(text: string, ctx: CarryContext): PasteValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reasons: ["the paste is not valid JSON"] };
  }
  const shaped = StructuredEntrySchema.safeParse(parsed);
  if (!shaped.success) {
    return {
      ok: false,
      reasons: shaped.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    };
  }
  const entry = shaped.data;
  const structuring = carryStructuringContext(ctx);
  const numbers = validateNumericClaims(entry, structuring);
  if (!numbers.ok) return { ok: false, reasons: numbers.violations };
  if (!refIsAllowed(entry, structuring)) {
    return { ok: false, reasons: ["trade_refs contains ids that were not provided in the prompt"] };
  }
  return { ok: true, entry };
}
