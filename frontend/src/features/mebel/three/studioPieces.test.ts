import { describe, expect, it } from "vitest"
import { computeProject, newCabinet, newProject, RULES, type FurnitureProject } from "../engine"
import { studioPieces, studioStatus, visibleParts } from "./studioPieces"
import { cabinetGlb } from "./sendGlb"

const labels = { floor: "pastki qator", wall: "tepa qator" }
function draw(p: FurnitureProject, total: number | null = null) {
  const result = computeProject(p, null, {})
  expect(result.errors).toEqual([])
  const parts = visibleParts(p, result, RULES)
  return studioPieces(p, parts, { ...result, total }, labels)
}

describe("private cabinets in Studio", () => {
  it("splits the total exactly, including the last sum, and keeps the hanging row separate", () => {
    const project = newProject("🚪".repeat(120))
    project.cabinets.push(newCabinet("M2", 0, "wall"))
    const model = draw(project, 1234567)
    const [floor, wall] = model.rows.map(r => r.meta)
    expect(floor).toMatchObject({ part: "floor", has_base: true, size_w_m: 0.6 })
    expect(wall).toMatchObject({ part: "wall", has_base: false })
    expect(floor.price_uzs! + wall.price_uzs!).toBe(1234567)
    for (const row of model.rows) {
      expect(Array.from(row.meta.name)).toHaveLength(120)
      expect(Math.min(...row.specs.map(s => s.position[1] - s.size[1] / 2))).toBeCloseTo(0)
    }
    const state = { pieces: model.rows.map(r => ({ part: r.meta.part, state_key: model.key, is_empty: false })) }
    expect(studioStatus(state, draw(project, 1234567))).toBe("done")
    expect(studioStatus(state, draw(project, 1234568))).toBe("update")
    state.pieces[0].is_empty = true
    expect(studioStatus(state, model)).toBe("update")
    state.pieces[1].is_empty = true
    expect(studioStatus(state, model)).toBe("add")
  })

  it("shows ordered fronts on the model only and leaves missing prices unknown", () => {
    const project = newProject("Oshxona")
    project.defaults.facade.kind = "mdf"
    const result = computeProject(project, null, {})
    const parts = visibleParts(project, result, RULES)
    const front = parts.find(p => p.material === "facade")
    expect(front?.placement.sz).toBe(project.defaults.facade.thickness)
    expect(result.parts.some(p => p.material === "facade")).toBe(false)
    expect(draw(project).rows[0].meta).toMatchObject({ price_uzs: null, price_incomplete: true, name: project.name })
  })

  it("refuses an overlong row, never stretching it or drawing loose boards", () => {
    const project = newProject("M")
    project.cabinets.push(newCabinet("M2", 9600))
    expect(draw(project).invalid).toBe(true)
    const result = computeProject(project, null, {})
    expect(studioPieces(project, result.parts.map(p => ({ ...p, role: "free" })), result, labels).rows).toEqual([])
  })

  it("writes a binary GLB with stable node slots even without fronts", async () => {
    const p = newProject("Shkaf")
    p.defaults.facade.kind = "none"
    const file = await cabinetGlb(draw(p).rows[0].specs)
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.onerror = reject
      reader.readAsArrayBuffer(file)
    })
    const data = new DataView(bytes)
    expect(data.getUint32(0, true)).toBe(0x46546c67)
    expect(data.getUint32(8, true)).toBe(bytes.byteLength)
    const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, data.getUint32(12, true))))
    expect(gltf.nodes.map((n: {name: string}) => n.name)).toEqual(["korpus", "orqa devor", "fasad"])
    expect(gltf.nodes[2].mesh).toBeUndefined()
  })
})
