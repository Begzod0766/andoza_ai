/**
 * The shop's brightness slider for an oboy photo — the same curve the server applies
 * (backend app/services/wallpaper_tone.py, spec 2026-12-19-wallpaper-brightness).
 *
 * With x = v/255 and t = x·b: b ≤ 1 → y = t; b > 1 → y = t up to the knee 0.8, above it
 * y = 0.8 + 0.2·(1 − e^(−(t−0.8)/0.2)): highlights eased in, white never clipped flat.
 */
export const BRIGHTNESS_MIN = 0.6;
export const BRIGHTNESS_MAX = 1.8;
export const BRIGHTNESS_STEP = 0.05;
const KNEE = 0.8;

export function toneValue(x: number, b: number): number {
  const t = x * b;
  if (b <= 1 || t <= KNEE) return t;
  return KNEE + (1 - KNEE) * (1 - Math.exp(-(t - KNEE) / (1 - KNEE)));
}

/** The 8-bit curve, exactly as the server builds it. */
export function toneLut(b: number): number[] {
  return Array.from({ length: 256 }, (_, v) => Math.min(255, Math.max(0, Math.round(255 * toneValue(v / 255, b)))));
}

export function isNeutralBrightness(b: number | null | undefined): boolean {
  return b == null || Math.abs(b - 1) < 1e-3;
}

/** `tableValues` for an SVG feComponentTransfer: *n* evenly spaced samples, linearly interpolated
 *  by the browser — close to the server's curve (within ~1/255 at 33 samples). */
export function toneTableValues(b: number, n = 33): string {
  return Array.from({ length: n }, (_, i) => toneValue(i / (n - 1), b).toFixed(4)).join(" ");
}

/** The slider value as the seller reads it: "+30%", "−20%", or "" at 1. */
export function brightnessLabel(b: number): string {
  const pct = Math.round((b - 1) * 100);
  if (pct === 0) return "";
  return pct > 0 ? `+${pct}%` : `−${-pct}%`;
}
