import { describe, expect, it } from "vitest";
import { MAX_SCREENSHOT_BYTES, MAX_SCREENSHOTS_PER_TRADE, checkScreenshot } from "./screenshots.js";

const png = { name: "chart.png", type: "image/png", size: 1000 };

describe("checkScreenshot", () => {
  it("accepts PNG, JPEG and WebP under the limits", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp"]) {
      expect(checkScreenshot({ ...png, type }, 0)).toEqual({ ok: true });
    }
  });

  it("rejects other types", () => {
    const r = checkScreenshot({ ...png, name: "x.gif", type: "image/gif" }, 0);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("x.gif");
  });

  it("accepts exactly the size limit and rejects one byte over", () => {
    expect(checkScreenshot({ ...png, size: MAX_SCREENSHOT_BYTES }, 0).ok).toBe(true);
    expect(checkScreenshot({ ...png, size: MAX_SCREENSHOT_BYTES + 1 }, 0).ok).toBe(false);
  });

  it("rejects once the per-trade count is reached", () => {
    expect(checkScreenshot(png, MAX_SCREENSHOTS_PER_TRADE - 1).ok).toBe(true);
    expect(checkScreenshot(png, MAX_SCREENSHOTS_PER_TRADE).ok).toBe(false);
  });
});
