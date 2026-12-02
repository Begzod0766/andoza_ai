/**
 * What tells apart catalog pieces that share a name. Shop names repeat — a kitchen's floor
 * «Santexnika» showed four «Oshxona rakovinasi» with no picture (prod QA #453) — and a ring's name
 * is cut at two lines, so the difference rides apart from it, as a short tag: the piece's size
 * (footprint, cm: "90×64"), and a number when that still repeats ("90×64·2", or "2" with no size).
 * A piece whose name is its own gets no tag (undefined).
 */
export function distinctTags<T extends { footprint_w: number | null; footprint_d: number | null }>(
  items: readonly T[],
  nameOf: (item: T) => string,
): (string | undefined)[] {
  const count = (list: string[]) => list.reduce((m, l) => m.set(l, (m.get(l) ?? 0) + 1), new Map<string, number>())
  const names = items.map(nameOf)
  const nameCount = count(names)
  const sizes = items.map(({ footprint_w: w, footprint_d: d }) =>
    w != null && d != null && w > 0 && d > 0 ? `${Math.round(w)}×${Math.round(d)}` : '')
  // A piece's name and size together: what still repeats is numbered.
  const keys = names.map((n, i) => `${n}\u0000${sizes[i]}`)
  const keyCount = count(keys)
  const seen = new Map<string, number>()
  return names.map((n, i) => {
    if (nameCount.get(n)! < 2) return undefined
    if (keyCount.get(keys[i])! < 2) return sizes[i]
    const k = (seen.get(keys[i]) ?? 0) + 1
    seen.set(keys[i], k)
    return sizes[i] ? `${sizes[i]}·${k}` : String(k)
  })
}
