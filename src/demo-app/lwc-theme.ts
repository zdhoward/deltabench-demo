/**
 * OKLCH -> RGB color converter for TradingView Lightweight Charts so chart
 * series always read DeltaBench's CSS design tokens at render time.
 */

export function canvasColor(css: string): string {
  const m = css.match(/oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)\s*\)/i);
  if (m === null) return css;
  const L = m[1]!.endsWith("%") ? parseFloat(m[1]!) / 100 : parseFloat(m[1]!);
  const C = parseFloat(m[2]!);
  const Hdeg = parseFloat(m[3]!);
  const hRad = (Hdeg * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894831771 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const mm = m_ * m_ * m_;
  const ss = s_ * s_ * s_;

  const rL = +4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * ss;
  const gL = -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * ss;
  const bL = -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * ss;

  const gamma = (c: number): number => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, v)) * 255);
  };
  return `rgb(${gamma(rL)}, ${gamma(gL)}, ${gamma(bL)})`;
}

export function withAlpha(color: string, alpha: number): string {
  const rgbMatch = color.match(/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }
  if (color.startsWith("#") && color.length === 7) {
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}
