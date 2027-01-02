import type { PlacedFurniture } from '@/store/types'
import type { PlacedBox } from './placement'
import { isHidden } from './ownedItems'

export function tablesFor(id: string, boxes: PlacedBox[], pieces: PlacedFurniture[], ceilingMm: number) {
  const item = boxes.find(b => b.id === id)
  if (!item || item.hung || item.role !== 'decor' || !item.h || item.h > 1 || Math.max(item.w, item.d) > 0.85) return []
  const height = item.h
  const occupied = new Set(pieces.map(f => f.tabletop?.id))
  const distance = (b: PlacedBox) => Math.hypot(b.x - item.x, b.y - item.y)
  return boxes.filter(b => b.id && b.id !== id && !occupied.has(b.id) && !b.hung &&
    ['coffee_table', 'dining_table', 'desk', 'nightstand'].includes(b.role ?? '') &&
    b.w >= item.w + 0.04 && b.d >= item.d + 0.04 && b.h && b.h > 0 &&
    (height + b.h) * 1000 <= ceilingMm - 20).sort((a, b) => distance(a) - distance(b))
}

export function onFloor(f: PlacedFurniture): PlacedFurniture {
  if (!f.tabletop) return f
  const { tabletop, elevationMm: _e, ...rest } = f
  const { x, y, rotation } = tabletop
  return { ...rest, x, y, rotation }
}

/** Where a thing stands on its table, in the room. */
export function onTable(f: PlacedFurniture, table: PlacedFurniture): PlacedFurniture {
  const { dx = 0, dy = 0 } = f.tabletop ?? {}
  const c = Math.cos(table.rotation)
  const s = Math.sin(table.rotation)
  return { ...f, x: table.x + dx * c + dy * s, y: table.y - dx * s + dy * c, rotation: table.rotation }
}

/** Keep the saved world pose in sync for the floor plan, AI and the 3D viewer. */
export function followTables(pieces: PlacedFurniture[]): PlacedFurniture[] {
  if (!pieces.some(f => f.tabletop)) return pieces
  return pieces.map(f => {
    const link = f.tabletop
    if (!link) return f
    const table = pieces.find(p => p.id === link.id && !isHidden(p))
    return table ? onTable(f, table) : onFloor(f)
  })
}
