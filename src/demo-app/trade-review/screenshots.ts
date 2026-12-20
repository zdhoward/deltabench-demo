/**
 * Screenshot attachments for the trade review page. They live only in
 * the open browser tab: nothing is uploaded or stored. The limits match
 * the full app's journal attachments.
 */
export interface SessionScreenshot {
  id: string;
  name: string;
  type: string;
  size: number;
  url: string;
}

export const SCREENSHOT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const MAX_SCREENSHOTS_PER_TRADE = 8;

export type ScreenshotCheck = { ok: true } | { ok: false; reason: string };

export function checkScreenshot(
  file: { name: string; type: string; size: number },
  currentCount: number,
): ScreenshotCheck {
  if (!(SCREENSHOT_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, reason: `${file.name} is not a PNG, JPEG or WebP image.` };
  }
  if (file.size > MAX_SCREENSHOT_BYTES) {
    return { ok: false, reason: `${file.name} is larger than 5 MB.` };
  }
  if (currentCount >= MAX_SCREENSHOTS_PER_TRADE) {
    return { ok: false, reason: `A trade can hold at most ${MAX_SCREENSHOTS_PER_TRADE} screenshots.` };
  }
  return { ok: true };
}
