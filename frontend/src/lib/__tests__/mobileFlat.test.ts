import { expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { focusFraming } from '../focusFraming'
import { flatBounds } from '../flatBoxes'
import { topDownFraming } from '../moveModeLayout'
import { fitRoomDistance } from '../orbitZoom'
import { applyChipStack } from '../roomChipStack'

const start = {
  position: [-4, 3, -2] as [number, number, number],
  target: [0, 1, 0] as [number, number, number],
}

// Same floor dimensions as the 10-room QA apartment, measured from either
// the first room or a sibling, along either axis of the plan.
const dimensions = [[5, 4], [4, 3.4], [3.5, 3.2], [4.2, 3.4], [3.5, 3], [3, 2.6], [3.5, 1.9], [3.5, 2.3], [4.5, 3.7], [6, 5]]
function chain(horizontal: boolean) {
  let edge = -2
  return dimensions.map(([width, depth], i) => {
    const centre = edge + depth / 2
    edge += depth + 0.2
    return { id: String(i), cx: horizontal ? centre : 0, cz: horizontal ? 0 : centre, w: horizontal ? depth : width, d: horizontal ? width : depth }
  })
}

it.each([[375, 812], [320, 568], [812, 375], [1280, 720]])('frames the full chain in overview and move/resize at %i × %i', (width, height) => {
  const aspect = width / height
  for (const rooms of [chain(true), chain(false)]) {
    const maxDistance = fitRoomDistance({ ...flatBounds(rooms), H: 3 }, 68, aspect)
    const viewport = { aspect, fovDeg: 68, maxDistance, heightM: 3 }
    for (const pose of [focusFraming(start, rooms, null, 3, viewport), topDownFraming(rooms, start, viewport)]) {
      const camera = new PerspectiveCamera(68, aspect, 0.1, 100)
      camera.position.set(...pose.position)
      camera.lookAt(...pose.target)
      camera.updateMatrixWorld()
      expect(camera.position.distanceTo(new Vector3(...pose.target))).toBeLessThanOrEqual(maxDistance + 0.001)
      for (const r of rooms) for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0, 3.3]) {
        const point = new Vector3(r.cx + x * r.w / 2, y, r.cz + z * r.d / 2).project(camera)
        expect(Math.abs(point.x)).toBeLessThan(1)
        expect(Math.abs(point.y)).toBeLessThan(1)
        expect(Math.abs(point.z)).toBeLessThan(1)
      }
    }
  }
})

it('keeps long room names and delete buttons reachable at both edges without drifting on remeasure', () => {
  const elements = dimensions.map(() => document.createElement('div'))
  const rect = (el: HTMLElement) => {
    const i = elements.indexOf(el)
    return {
      width: 160, height: 26,
      left: (i === 0 ? -70 : i === 9 ? 280 : 95) + Number(el.dataset.chipDx ?? 0),
      top: 670 + i * 10 + Number(el.dataset.chipDy ?? 0),
    }
  }
  const viewport = { left: 0, top: 0, width: 375, height: 812 }
  applyChipStack(elements, rect, viewport)
  const once = elements.map(rect)
  applyChipStack(elements, rect, viewport)
  expect(elements.map(rect)).toEqual(once)
  for (const a of once) {
    expect(a.left).toBeGreaterThanOrEqual(8)
    expect(a.left + a.width).toBeLessThanOrEqual(367)
    expect(a.top + a.height).toBeLessThanOrEqual(744)
    for (const b of once) if (a !== b) {
      expect(Math.abs(a.left - b.left) >= a.width || Math.abs(a.top - b.top) >= a.height).toBe(true)
    }
  }
})
