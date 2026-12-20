/**
 * The structured-output contract for a journal note: one Zod schema the
 * prompt describes and the paste validator enforces.
 */
import { z } from "zod";
import { EMOTION_TAGS, MISTAKE_TAGS, isTaxonomyTag } from "../../taxonomy/tags.js";

export const SessionStageEnum = z.enum(["open", "mid", "close", "off_hours"]);

export const StructuredEntrySchema = z.object({
  summary: z.string().max(500),
  setup: z.string().max(120).nullable(),
  timeframe: z.string().max(60).nullable(),
  conviction: z.number().int().min(1).max(10).nullable(),
  emotions: z.array(z.enum(EMOTION_TAGS)).max(6),
  mistakes: z.array(z.enum(MISTAKE_TAGS)).max(6),
  context: z.object({
    pre_news: z.boolean(),
    after_loss: z.boolean(),
    session_stage: SessionStageEnum.nullable(),
  }),
  tags: z
    .array(z.string())
    .max(12)
    .refine((tags) => tags.every(isTaxonomyTag), {
      message: "tags must come from the bounded taxonomy",
    }),
  trade_refs: z.array(z.string()).max(20),
  confidence: z.enum(["high", "medium", "low"]),
});

export type StructuredEntry = z.infer<typeof StructuredEntrySchema>;

export interface StructuringContext {
  allowedNumbers: Set<number>;
  allowedTradeRefs: Set<string>;
}

export function validateNumericClaims(
  entry: StructuredEntry,
  context: StructuringContext,
): { ok: true } | { ok: false; violations: string[] } {
  const violations: string[] = [];
  for (const token of entry.summary.match(/-?\d+(\.\d+)?/g) ?? []) {
    if (!context.allowedNumbers.has(Number(token))) {
      violations.push(`summary references ${token}, which is not in the provided context`);
    }
  }
  return violations.length === 0 ? { ok: true } : { ok: false, violations };
}

export function refIsAllowed(entry: StructuredEntry, context: StructuringContext): boolean {
  return entry.trade_refs.every((r) => context.allowedTradeRefs.has(r));
}
