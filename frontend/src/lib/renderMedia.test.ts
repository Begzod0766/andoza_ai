import { describe, expect, it } from "vitest"
import { tourView } from "./renderMedia"
import { walkStep } from "./roomCentre"
import type { RoomBounds } from "./furnitureBounds"

const room: RoomBounds = { W: 4000, D: 4000, inner: null, outline: null }

describe("render camera", () => {
  it("turns exactly once from the chosen angle without a zoom jump", () => {
    const start = {yaw: 1.2, pitch: 0, fov: 85}
    const a = tourView(start, 0), b = tourView(start, 1)
    expect(a.yaw).toBe(start.yaw)
    expect(a.yaw - b.yaw).toBeCloseTo(2*Math.PI)
    expect(a.fov).toBeCloseTo(b.fov)
  })

  it("walks forwards and back along the viewing direction", () => {
    const start = {x:2000,z:2000}
    const next = walkStep(room, [], start, Math.PI/2, 1)
    expect(next.x).toBe(1680)
    expect(walkStep(room, [], next, Math.PI/2, -1)).toEqual(start)
  })

  it("cannot cross the wall, a notch, or a thin piece", () => {
    expect(walkStep(room, [], {x:1000,z:280}, 0, 1).z).toBe(200)
    const l: RoomBounds = {...room,outline:[[0,0],[4000,0],[4000,2000],[2000,2000],[2000,4000],[0,4000]]}
    expect(walkStep(l, [], {x:3000,z:1720}, 0, -1).z).toBe(1800)
    const box = {x:1000,z:1000,w:900,d:40,rotation:0}
    expect(walkStep(room, [box], {x:1000,z:1400}, 0, 1).z).toBe(1200)
  })
})
