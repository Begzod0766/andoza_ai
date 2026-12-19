/**
 * The drawing's camera: which millimetre is at the centre of the canvas and
 * how many screen pixels one millimetre takes. Zooming, panning and resizing
 * the canvas only ever change this — the room's corners stay in millimetres
 * and are never rescaled.
 */
import type { Pt } from './geometry'

export interface Viewport {
  /** Canvas size, CSS px. */
  w: number
  h: number
  /** World point (mm) at the canvas centre. */
  cx: number
  cz: number
  /** px per mm. */
  scale: number
}

/** 12 px/m (a whole flat) … 600 px/m (a 5 cm step is 30 px). */
export const MIN_SCALE = 0.012
export const MAX_SCALE = 0.6
/** What a fresh canvas shows across its shorter side. */
const DEFAULT_SPAN_MM = 9000

const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s))

export function initialViewport(w: number, h: number): Viewport {
  const span = Math.max(1, Math.min(w, h))
  return { w, h, cx: 0, cz: 0, scale: clampScale(span / DEFAULT_SPAN_MM) }
}

export function toScreen(vp: Viewport, p: Pt): { x: number; y: number } {
  return { x: (p.x - vp.cx) * vp.scale + vp.w / 2, y: (p.z - vp.cz) * vp.scale + vp.h / 2 }
}

export function toWorld(vp: Viewport, x: number, y: number): Pt {
  return { x: (x - vp.w / 2) / vp.scale + vp.cx, z: (y - vp.h / 2) / vp.scale + vp.cz }
}

/** Screen px → mm at the current zoom (for finger tolerances). */
export const pxToMm = (vp: Viewport, px: number) => px / vp.scale

/** Zoom by `factor`, keeping the world point under screen (sx, sy) where it is. */
export function zoomAt(vp: Viewport, factor: number, sx: number, sy: number): Viewport {
  const before = toWorld(vp, sx, sy)
  const scale = clampScale(vp.scale * factor)
  const next = { ...vp, scale }
  const after = toWorld(next, sx, sy)
  return { ...next, cx: vp.cx + (before.x - after.x), cz: vp.cz + (before.z - after.z) }
}

export function panBy(vp: Viewport, dxPx: number, dyPx: number): Viewport {
  return { ...vp, cx: vp.cx - dxPx / vp.scale, cz: vp.cz - dyPx / vp.scale }
}

/** New canvas size; the centre and the scale stay, so the drawing doesn't move or change size. */
export function resize(vp: Viewport, w: number, h: number): Viewport {
  return { ...vp, w, h }
}

/** Frames the given corners with `padPx` margin (or resets to the default when there are none). */
export function fitTo(vp: Viewport, pts: Pt[], padPx = 72): Viewport {
  if (pts.length === 0) return initialViewport(vp.w, vp.h)
  const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z)
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minZ = Math.min(...zs), maxZ = Math.max(...zs)
  const spanX = Math.max(maxX - minX, 2000)
  const spanZ = Math.max(maxZ - minZ, 2000)
  const scale = clampScale(Math.min((vp.w - padPx * 2) / spanX, (vp.h - padPx * 2) / spanZ))
  return { ...vp, scale, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 }
}
