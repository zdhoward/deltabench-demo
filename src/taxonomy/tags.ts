/**
 * DIVE5 §2 — bounded tag taxonomy v1.
 * The structuring model may only emit from these lists (enum-constrained
 * decoding + output validation). Recurring unknown-but-relevant labels go to
 * weekly admin review for promotion; taxonomy_version is stamped on every
 * structured entry so version bumps can trigger re-structuring.
 */

export const TAXONOMY_VERSION = 1;

export const EMOTION_TAGS = [
  "confident",
  "hesitant",
  "frustrated",
  "relieved",
  "greedy",
  "fearful",
  "fomo",
  "bored",
  "impatient",
  "revenge",
  "euphoric",
  "resigned",
] as const;

export const MISTAKE_TAGS = [
  "chased-entry",
  "no-stop",
  "moved-stop",
  "oversized",
  "early-exit",
  "late-entry",
  "revenge-trade",
  "overtraded",
  "no-plan",
  "broke-rules",
  "ignored-setup",
  "tipped-out",
] as const;

export const DISCIPLINE_TAGS = [
  "followed-plan",
  "high-conviction",
  "low-conviction",
  "risk-well-sized",
  "patience",
  "cut-loss-fast",
  "let-winner-run",
  "good-process",
] as const;

export const CONTEXT_TAGS = [
  "pre-news",
  "after-loss",
  "after-win",
  "end-of-session",
  "revenge-window",
  "size-up",
] as const;

export type EmotionTag = (typeof EMOTION_TAGS)[number];
export type MistakeTag = (typeof MISTAKE_TAGS)[number];
export type DisciplineTag = (typeof DISCIPLINE_TAGS)[number];
export type ContextTag = (typeof CONTEXT_TAGS)[number];
export type TaxonomyTag = EmotionTag | MistakeTag | DisciplineTag | ContextTag;

export const ALL_TAGS: readonly TaxonomyTag[] = [
  ...EMOTION_TAGS,
  ...MISTAKE_TAGS,
  ...DISCIPLINE_TAGS,
  ...CONTEXT_TAGS,
];

export const TAG_COUNT = ALL_TAGS.length; // 38 in v1

const TAG_SET = new Set<string>(ALL_TAGS);

export type TagFamily = "emotion" | "mistake" | "discipline" | "context";

export function tagFamily(tag: string): TagFamily | null {
  if ((EMOTION_TAGS as readonly string[]).includes(tag)) return "emotion";
  if ((MISTAKE_TAGS as readonly string[]).includes(tag)) return "mistake";
  if ((DISCIPLINE_TAGS as readonly string[]).includes(tag)) return "discipline";
  if ((CONTEXT_TAGS as readonly string[]).includes(tag)) return "context";
  return null;
}

/** True only for tags inside the bounded v1 taxonomy. */
export function isTaxonomyTag(tag: string): boolean {
  return TAG_SET.has(tag);
}
