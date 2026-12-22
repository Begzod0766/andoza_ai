// A single slow sample can recover. After sustained pressure, keep the
// fallback for this Studio mount: its faster FPS cannot prove that the
// expensive composer would run smoothly if we enabled it again.
export function nextQualityLevel(level: number, event: "incline" | "decline") {
  if (level >= 2) return 2
  return event === "decline" ? level + 1 : 0
}
