import { describe, expect, it } from "vitest";
import type { SessionStats } from "./sessions";
import {
  SESSION_DEFINITION_COPY,
  SESSION_ORDER,
  bucketBySession,
  sessionForEntry,
} from "./sessions";

/** session bucketing — one attribution
 * per trade, the precedence named, "outside" never force-fit, the
 * DST approximation stated. */

const utc = (h: number, m = 0) => new Date(Date.UTC(2026, 9, 5, h, m));

describe("session bucketing ", () => {
  it("attributes the four fixed UTC windows by ENTRY ts", () => {
    // the coverage map under the precedence rule: 0–6 Tokyo (over
    // Sydney), 6–7 outside, 7–9 London (over Tokyo), 9–12 London,
    // 12–16 NY (over London), 16–21 NY, 21–24 Sydney
    expect(sessionForEntry(utc(23))).toBe("sydney"); // wraps midnight
    expect(sessionForEntry(utc(1))).toBe("tokyo");
    expect(sessionForEntry(utc(3))).toBe("tokyo"); // Sydney/Tokyo overlap → Tokyo
    expect(sessionForEntry(utc(6))).toBe("tokyo"); // Tokyo's [0,9) owns the gap after Sydney closes
    expect(sessionForEntry(utc(7))).toBe("london");
    expect(sessionForEntry(utc(8, 59))).toBe("london"); // Tokyo/London overlap → London
    expect(sessionForEntry(utc(10))).toBe("london");
    expect(sessionForEntry(utc(13))).toBe("newyork");
    expect(sessionForEntry(utc(16))).toBe("newyork"); // London closed at 16
    expect(sessionForEntry(utc(20, 59))).toBe("newyork");
  });

  it("resolves the overlaps by the NAMED precedence — NY > London > Tokyo > Sydney", () => {
    expect(sessionForEntry(utc(12))).toBe("newyork"); // London/NY overlap → NY
    expect(sessionForEntry(utc(14))).toBe("newyork");
    expect(sessionForEntry(utc(8))).toBe("london"); // Tokyo/London overlap → London
    expect(sessionForEntry(utc(2))).toBe("tokyo"); // Sydney/Tokyo overlap → Tokyo
    expect(sessionForEntry(utc(21))).toBe("sydney"); // NY half-open [12,21) → 21 is Sydney's
  });

  it("the four fixed windows tile the full 24 hours — no entry hour is left 'outside'", () => {
    // the honest truth about these industry windows: sessions cover
    // the whole day, so 'outside' never fires with this definition.
    // The bucket stays in the type for window changes, rendered as
    // honest zeros — never force-fit, never invented.
    for (let h = 0; h < 24; h++) {
      expect(sessionForEntry(utc(h))).not.toBe("outside");
    }
  });

  it("states the definition + DST approximation in the surface copy", () => {
    expect(SESSION_DEFINITION_COPY).toContain("fixed UTC windows");
    expect(SESSION_DEFINITION_COPY).toContain("do not shift with daylight saving");
    expect(SESSION_DEFINITION_COPY).toContain("later-opened session wins");
    expect(SESSION_DEFINITION_COPY).toContain("entry time");
  });

  it("buckets trades in the fixed order with per-currency-safe stats", () => {
    const stats = bucketBySession([
      { entryTs: utc(2), netPnl: 100 }, // tokyo win
      { entryTs: utc(4), netPnl: -40 }, // tokyo loss
      { entryTs: utc(13), netPnl: 250 }, // newyork win (overlap → NY)
      { entryTs: utc(10), netPnl: -10 }, // london loss
      { entryTs: utc(6, 30), netPnl: 5 }, // tokyo, +5 (win)
    ]);
    expect(stats.map((s) => s.session)).toEqual(SESSION_ORDER);
    const g = (id: string) =>
      stats.find((s) => s.session === id) as SessionStats;
    expect(g("tokyo").count).toBe(3);
    expect(g("tokyo").netPnl).toBe(65);
    expect(g("tokyo").winRate).toBeCloseTo(66.67);
    expect(g("newyork").count).toBe(1);
    expect(g("london").count).toBe(1);
    expect(g("london").winRate).toBe(0);
    expect(g("outside").count).toBe(0);
    expect(g("outside").winRate).toBeNull(); // no trades — null, never 0%
    expect(g("sydney").count).toBe(0);
    expect(g("sydney").winRate).toBeNull(); // no trades — null, never 0%
  });
});
