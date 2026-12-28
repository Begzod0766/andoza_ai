// A single slow sample can recover. After sustained pressure, keep the
// fallback for this Studio mount: its faster FPS cannot prove that the
// expensive composer would run smoothly if we enabled it again.
export function nextQualityLevel(level: number, event: "incline" | "decline") {
  if (level >= 2) return 2
  return event === "decline" ? level + 1 : 0
}

// A large touch scene shouldn't need several slow samples before its first
// reduction. Keep small rooms at full density and respect 1x displays.
export function studioBudget(touch: boolean, pieces: number, level: number, mobile = false) {
  const dense = touch && pieces >= 16
  const dpr: number | [number, number] = level ? 1 : [1, (dense || mobile) ? 1.5 : 2]
  return { dpr, contact: !mobile && !dense && level < 2 }
}

// Touch gestures only. Limit both the scale and total pixels rasterized:
// the same DPR costs substantially more on a tablet than on a small phone.
// A previous FPS decline already asked for 1x. It can still benefit from a
// modest transient reduction, but never go below 0.8x for legible details.
export function movingDpr(dpr: number | [number, number], native: number, area: number) {
  const rest = typeof dpr === 'number' ? dpr : Math.min(dpr[1], Math.max(dpr[0], native))
  if (area <= 0 || !Number.isFinite(area)) return rest
  if (typeof dpr === 'number') return Math.min(rest, Math.max(0.8, rest * 0.7))
  return Math.min(rest, Math.max(1, Math.min(rest * 0.7, Math.sqrt(700_000 / area))))
}
