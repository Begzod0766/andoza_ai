import type { SavedRender } from "./api/render"

// A relight is a new look. Only resolution copies of that look share a card.
// The list can end in the middle of a family, or its parent may be deleted.
export function renderGroups(rows: SavedRender[]) {
  const byKey = new Map(rows.map(row => [row.key, row]))
  const groups = new Map<string, SavedRender[]>()
  for (const row of rows) {
    let root = row
    const seen = new Set<string>()
    while (root.kind === "upscale" && root.parent_key && !seen.has(root.key)) {
      seen.add(root.key)
      const parent = byKey.get(root.parent_key)
      if (!parent) break
      root = parent
    }
    const items = groups.get(root.key) ?? []
    items.push(row)
    groups.set(root.key, items)
  }
  return Array.from(groups, ([key, items]) => ({
    key, items, base: byKey.get(key)!,
    best: items.find(item => item.kind === "upscale") ?? items[0],
  }))
}
