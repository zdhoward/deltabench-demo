import { describe, expect, it } from "vitest";
import { ALL_TAGS, TAG_COUNT, isTaxonomyTag, tagFamily, TAXONOMY_VERSION } from "./tags.js";

describe("taxonomy v1", () => {
  it("has exactly 38 bounded tags", () => {
    expect(TAG_COUNT).toBe(38);
    expect(ALL_TAGS.length).toBe(38);
  });

  it("families split 12/12/8/6", () => {
    const counts = { emotion: 0, mistake: 0, discipline: 0, context: 0 };
    for (const tag of ALL_TAGS) {
      const family = tagFamily(tag);
      if (family) counts[family]++;
    }
    expect(counts).toEqual({ emotion: 12, mistake: 12, discipline: 8, context: 6 });
  });

  it("contains no duplicates", () => {
    expect(new Set(ALL_TAGS).size).toBe(ALL_TAGS.length);
  });

  it("recognizes members and rejects non-members", () => {
    expect(isTaxonomyTag("revenge-trade")).toBe(true);
    expect(isTaxonomyTag("revenge-tradee")).toBe(false);
    expect(isTaxonomyTag("random-user-label")).toBe(false);
  });

  it("stamps a version", () => {
    expect(TAXONOMY_VERSION).toBe(1);
  });
});
