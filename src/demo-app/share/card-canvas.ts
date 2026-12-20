/**
 * 2D-canvas renderer for share cards (1200×630), theme colours read from
 * the page's CSS tokens with dark fallbacks, plus feature-detected PNG
 * download and clipboard copy. Browser only; nothing leaves the device.
 */
import type { ShareCard } from "./card-model.js";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

function token(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v === "" ? fallback : v;
}

function palette() {
  return {
    bg: token("--background", "#16181d"),
    fg: token("--foreground", "#e8e9ec"),
    muted: token("--muted-foreground", "#9a9ca3"),
    border: token("--border", "#2e3038"),
    up: token("--up", "#3fbf7f"),
    down: token("--down", "#e5534b"),
  };
}

function font(size: number, weight = 400, mono = false): string {
  const family = mono ? "ui-monospace, SFMono-Regular, Menlo, monospace" : "system-ui, sans-serif";
  return `${weight} ${size}px ${family}`;
}

export function drawCard(canvas: HTMLCanvasElement, card: ShareCard): void {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (ctx === null) return;
  const c = palette();
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.strokeStyle = c.border;
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, CARD_WIDTH - 48, CARD_HEIGHT - 48);
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = c.fg;
  ctx.font = font(56, 700);
  ctx.fillText(card.title, 72, 130, CARD_WIDTH - 144);
  ctx.fillStyle = c.muted;
  ctx.font = font(30);
  ctx.fillText(card.subtitle, 72, 180, CARD_WIDTH - 144);

  const cols = Math.min(card.stats.length, 3);
  const colW = (CARD_WIDTH - 144) / Math.max(cols, 1);
  card.stats.slice(0, 6).forEach((s, i) => {
    const x = 72 + (i % 3) * colW;
    const y = 260 + Math.floor(i / 3) * 130;
    ctx.fillStyle = c.muted;
    ctx.font = font(24);
    ctx.fillText(s.label, x, y, colW - 24);
    ctx.fillStyle = s.tone === "up" ? c.up : s.tone === "down" ? c.down : c.fg;
    ctx.font = font(48, 600, true);
    ctx.fillText(s.value, x, y + 56, colW - 24);
  });

  ctx.fillStyle = c.fg;
  ctx.font = font(26, 600);
  ctx.fillText(card.sampleLine, 72, 530, CARD_WIDTH - 144);
  ctx.fillStyle = c.muted;
  ctx.font = font(22);
  ctx.fillText(card.footer, 72, 572, CARD_WIDTH - 144);
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

export async function downloadCard(canvas: HTMLCanvasElement, fileName: string): Promise<boolean> {
  const blob = await toBlob(canvas);
  if (blob === null) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

export function canCopyImage(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.write === "function" &&
    typeof ClipboardItem !== "undefined"
  );
}

export async function copyCard(canvas: HTMLCanvasElement): Promise<boolean> {
  if (!canCopyImage()) return false;
  const blob = await toBlob(canvas);
  if (blob === null) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    return false;
  }
}
