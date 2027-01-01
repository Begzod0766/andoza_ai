import { describe, expect, it, vi } from 'vitest'
import { ExtrudeGeometry } from 'three'
import { backdropPixels, studioFog } from '../StudioBackdrop'
import { baseFootprint, baseShape, contactDecal, shadeSlab } from '../StudioBase'
import { BASE_DEPTH_M, CUT_EDGE_M } from '../constants'

describe('matte studio background', () => {
  it('keeps the gradient opaque and smooth on a 64 KiB texture', () => {
    for (const pixels of [backdropPixels('night', true), backdropPixels('day', true), backdropPixels('day', false)]) {
      expect(pixels.byteLength).toBe(65536)
      let maxStep = 0, transparent = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i+3] !== 255) transparent++
        if (i % 512) maxStep = Math.max(maxStep, Math.abs(pixels[i] - pixels[i-4]))
        if (i >= 512) maxStep = Math.max(maxStep, Math.abs(pixels[i] - pixels[i-512]))
      }
      expect(maxStep).toBeLessThan(4)
      expect(transparent).toBe(0)
      expect(pixels[(128 * 40 + 64) * 4]).toBeGreaterThan(pixels[0])
    }
    expect(backdropPixels('day', true)[0]).toBeGreaterThan(backdropPixels('night', true)[0])
    expect(studioFog('day', false)).toBe(studioFog('night', false))
  })
})

describe('room base', () => {
  const outline = [[0, 0], [7, 0], [7, 2], [3, 2], [3, 4], [0, 4]] as const
  it('extends beneath the cut edges without changing the floor coordinates', () => {
    const points = baseFootprint({ width: 4, depth: 3 })
    expect(points[0]).toEqual([-2 - CUT_EDGE_M, -1.5 - CUT_EDGE_M])
    expect(BASE_DEPTH_M).toBe(0.12)
    for (const corners of [outline, [...outline].reverse()]) {
      const base = baseFootprint({ outline: corners })
      const shape = baseShape(base)
      expect(shape.getPoints().map(p => [p.x, -p.y])).toEqual(base)
      const slab = new ExtrudeGeometry(shape, { depth: BASE_DEPTH_M - 0.004, bevelEnabled: false })
      shadeSlab(slab)
      slab.rotateX(-Math.PI/2).translate(0, -BASE_DEPTH_M, 0)
      slab.computeBoundingBox()
      expect(slab.boundingBox!.max.z).toBeCloseTo(4 + CUT_EDGE_M)
      expect(slab.boundingBox!.max.y).toBeCloseTo(-0.004, 4)
      expect(slab.boundingBox!.min.y).toBeCloseTo(-BASE_DEPTH_M, 4)
      expect(slab.attributes.color.count).toBe(slab.attributes.position.count)
      slab.dispose()
    }
  })

  it('bounds the two contact shadow passes even on long or scanned floors', () => {
    const ctx = { beginPath: vi.fn(), closePath: vi.fn(), lineTo: vi.fn(), fill: vi.fn() }
    const mock = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    try {
      mock.mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
      const shade = contactDecal(outline)!
      expect([shade.x, shade.z]).toEqual([3.5, 2])
      expect(ctx.lineTo).toHaveBeenCalledTimes(outline.length)
      expect(ctx.fill).toHaveBeenCalledTimes(2)
      for (const [width, depth] of [[2, 24], [100, 4], [12, 12]]) {
        const { canvas } = contactDecal(baseFootprint({ width, depth }))!
        expect(Math.max(canvas.width, canvas.height)).toBe(256)
      }
      expect(contactDecal(outline, true)!.canvas.width).toBe(128)
      mock.mockReturnValue(null)
      expect(contactDecal(outline)).toBeNull()
    } finally { mock.mockRestore() }
  })
})
