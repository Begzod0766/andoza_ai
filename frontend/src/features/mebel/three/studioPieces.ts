import { textMark } from "@/lib/textMark"
import { normalizeProject, type FurnitureProject, type Part, type Result, type RulesNumber } from "../engine"
import { resolveDefaults } from "../engine/rules/baseCabinet"
import { doorParts } from "../engine/rules/doors"
import { drawerCount, drawerParts } from "../engine/rules/drawers"
import { meshSpecs, type MeshSpec } from "./scene"

/** Ordered MDF fronts do not go on the saw. Draw them in the same places as
 * cut fronts, preserving the ordered thickness. Never mutate the workshop BOM. */
export function visibleParts(project: FurnitureProject, result: Result, rules: RulesNumber): Part[] {
  if (result.errors.length || !result.facadeOrder.length) return result.parts
  const p = normalizeProject(project)
  const extra = p.cabinets.flatMap(c => {
    const d = resolveDefaults(p, c, rules)
    if (d.facade.kind !== "mdf") return []
    const parts = drawerCount(c) ? drawerParts : doorParts
    return parts(c, { ...d, facade: { ...d.facade, kind: "ldsp" } }, 0)
      .filter(x => x.material === "facade")
      .map((x, index) => ({ ...x, id: `mdf:${c.id}:${index}` }))
  })
  return result.parts.concat(extra)
}

type Half = "floor" | "wall"
export interface StudioState {
  pieces: { part: Half; state_key: string | null; is_empty: boolean }[]
}
function bounds(specs: MeshSpec[]) {
  const lengths = [0, 1, 2].map(axis => {
    const low = Math.min(...specs.map(s => s.position[axis] - s.size[axis] / 2))
    const high = Math.max(...specs.map(s => s.position[axis] + s.size[axis] / 2))
    if (axis === 1) for (const box of specs) box.position[1] -= low
    return Math.round((high - low) * 1e6) / 1e6
  })
  return { size_w_m: lengths[0], size_h_m: lengths[1], size_d_m: lengths[2] }
}
export function studioPieces(project: FurnitureProject, parts: Part[], result: Result, labels: Record<Half, string>) {
  const types = new Map(project.cabinets.map(c => [c.id, c.type ?? "base"]))
  const halves = (["floor", "wall"] as const).flatMap(part => {
    const placed = parts.filter(p => p.role !== "free" && types.has(p.cabinetId)
      && (types.get(p.cabinetId) === "wall") === (part === "wall"))
    const specs = meshSpecs(placed, null, { center: true })
    if (!specs.length) return []
    const area = placed.reduce((sum, p) => sum + p.finished.length * p.finished.width * p.qty, 0)
    const has_base = placed.some(p => types.get(p.cabinetId) === "base")
    return [{ part, specs, area, has_base, size: bounds(specs) }]
  })
  const area = halves.reduce((a, b) => a + b.area, 0)
  const total = result.total
  let left = total
  const rows = halves.map(({ part, specs, area: own, has_base, size }, index) => {
    const suffix = halves.length > 1 ? " · " + labels[part] : ""
    const name = Array.from(project.name.trim()).slice(0, 120 - Array.from(suffix).length).join("").trimEnd() + suffix
    const price_uzs = total === null ? null : index + 1 === halves.length ? left : Math.round(total * own / area)
    if (left !== null && price_uzs !== null) left -= price_uzs
    return { specs, meta: { part, name, price_uzs, price_incomplete: result.hasUnpriced || total == null, has_base, ...size } }
  })
  const invalid = rows.some(({ meta: m }) =>
    [m.size_w_m, m.size_h_m, m.size_d_m].some(side => !(side > 0 && side <= 10)))
  // A label, a position or a price matters. The cutting marker and generated part ids do not.
  const key = textMark(JSON.stringify(rows.map(r => [r.meta, r.specs.map(b => [b.color, b.position, b.size])])))
  return { rows, key, invalid }
}
export type StudioPieces = ReturnType<typeof studioPieces>

export function studioStatus(state: StudioState | undefined, model: StudioPieces) {
  const active = state?.pieces.filter(p => !p.is_empty)
  if (!active?.length) return "add"
  return active.length === model.rows.length && model.rows.every(r =>
    active.some(p => p.part === r.meta.part && p.state_key === model.key)) ? "done" : "update"
}
