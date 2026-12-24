// A single slow sample can recover. After sustained pressure, keep the
// fallback for this Studio mount: its faster FPS cannot prove that the
// expensive composer would run smoothly if we enabled it again.
export function nextQualityLevel(level: number, event: "incline" | "decline") {
  if (level >= 2) return 2
  return event === "decline" ? level + 1 : 0
}

// A large touch scene shouldn't need several slow samples before its first
// reduction. Keep small rooms at full density and respect 1x displays.
export function studioBudget(touch: boolean, pieces: number, level: number) {
  const dense = touch && pieces >= 16
  const dpr: number | [number, number] = level ? 1 : [1, dense ? 1.5 : 2]
  return { dpr, contact: !dense && level < 2 }
}
