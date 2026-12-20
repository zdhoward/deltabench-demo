/** Prompt carry: deterministic prompt and paste validation that rejects with reasons. */
import { describe, expect, it } from "vitest";
import { ALL_TAGS } from "../../taxonomy/tags.js";
import {
  PROMPT_TEMPLATE_HASH,
  PROMPT_TEMPLATE_ID,
  buildStructuringPrompt,
  carryAllowedNumbers,
  validateCarryPaste,
  type CarryContext,
} from "./carry.js";

const CTX: CarryContext = {
  entryTs: "2026-02-13T14:30:00.000Z",
  body: "Chased the NQ breakout after the open, size 2 instead of my planned 1. Felt rushed.",
  openPositions: [
    { instrument: "NQ", direction: "long", qtyOpen: 2, avgEntry: 21450.25 },
  ],
  linkedTrades: [{ id: "t-123", instrument: "NQ", netPnl: -125.5 }],
};

function validPaste(): string {
  return JSON.stringify({
    summary: "Chased the NQ breakout after the open with size 2 instead of the planned 1.",
    setup: "opening range breakout",
    timeframe: null,
    conviction: 4,
    emotions: ["impatient", "fomo"],
    mistakes: ["chased-entry", "oversized"],
    context: { pre_news: false, after_loss: false, session_stage: "open" },
    tags: ["chased-entry", "oversized", "no-plan"],
    trade_refs: ["t-123"],
    confidence: "medium",
  });
}

describe("buildStructuringPrompt", () => {
  it("same context renders the byte-identical prompt", () => {
    expect(buildStructuringPrompt(CTX)).toBe(buildStructuringPrompt(CTX));
  });

  it("changes when the entry changes (and only then)", () => {
    const other = { ...CTX, body: `${CTX.body} ` };
    expect(buildStructuringPrompt(other)).not.toBe(buildStructuringPrompt(CTX));
  });

  it("carries the entry text, the mechanical context, and all 38 taxonomy tags", () => {
    const prompt = buildStructuringPrompt(CTX);
    expect(prompt).toContain(CTX.body);
    expect(prompt).toContain("NQ long 2 @ 21450.25");
    expect(prompt).toContain("t-123");
    expect(prompt).toContain(CTX.entryTs);
    for (const tag of ALL_TAGS) {
      expect(prompt).toContain(tag);
    }
    expect(prompt).toContain("Do not invent numbers");
  });

  it("renders an empty context as none and never re-expands placeholders in the note", () => {
    const prompt = buildStructuringPrompt({
      ...CTX,
      body: "note with {{LINKED_TRADES}} and $& inside",
      openPositions: [],
      linkedTrades: [],
    });
    expect(prompt).toContain("note with {{LINKED_TRADES}} and $& inside");
    expect(prompt).toMatch(/POSITIONS OPEN AT THE ENTRY'S TIME \(from the user's own records\):\nnone/);
  });

  it("template id and hash are recorded constants", () => {
    expect(PROMPT_TEMPLATE_ID).toBe("carry-structuring-v1");
    expect(PROMPT_TEMPLATE_HASH).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("validateCarryPaste", () => {
  it("accepts a valid paste", () => {
    const result = validateCarryPaste(validPaste(), CTX);
    expect(result.ok).toBe(true);
  });

  it("rejects non-JSON with a reason", () => {
    const result = validateCarryPaste("not json at all", CTX);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasons[0]).toMatch(/not valid JSON/);
  });

  it("rejects a bad tag with the reason — never coerces", () => {
    const paste = JSON.parse(validPaste());
    paste.tags = ["made-up-tag"];
    const result = validateCarryPaste(JSON.stringify(paste), CTX);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasons.join(" ")).toMatch(/taxonomy|made-up-tag/);
  });

  it("rejects an invented number the prompt never provided", () => {
    const paste = JSON.parse(validPaste());
    paste.summary = "Gave back 3000 dollars chasing the open.";
    const result = validateCarryPaste(JSON.stringify(paste), CTX);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reasons.join(" ")).toMatch(/3000/);
    }
  });

  it("allows numbers that appeared in the entry or context", () => {
    const paste = JSON.parse(validPaste());
    paste.summary = "NQ long 2 at 21450.25, net -125.5 — chased with unplanned size.";
    expect(validateCarryPaste(JSON.stringify(paste), CTX).ok).toBe(true);
  });

  it("rejects a trade ref that was not provided", () => {
    const paste = JSON.parse(validPaste());
    paste.trade_refs = ["t-not-linked"];
    const result = validateCarryPaste(JSON.stringify(paste), CTX);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasons[0]).toMatch(/trade_refs/);
  });

  it("rejects conviction out of range", () => {
    const paste = JSON.parse(validPaste());
    paste.conviction = 11;
    expect(validateCarryPaste(JSON.stringify(paste), CTX).ok).toBe(false);
  });

  it("rejects emotion tags from outside the emotion family", () => {
    const paste = JSON.parse(validPaste());
    paste.emotions = ["chasing"];
    const result = validateCarryPaste(JSON.stringify(paste), CTX);
    expect(result.ok).toBe(false);
  });

  it("rejects a reply wrapped in markdown fences", () => {
    expect(validateCarryPaste("```json\n" + validPaste() + "\n```", CTX).ok).toBe(false);
  });
});

describe("carryAllowedNumbers", () => {
  it("collects exactly the numbers the prompt provided", () => {
    const allowed = carryAllowedNumbers(CTX);
    expect(allowed.has(2)).toBe(true);
    expect(allowed.has(21450.25)).toBe(true);
    expect(allowed.has(-125.5)).toBe(true);
    expect(allowed.has(9999)).toBe(false);
  });
});
