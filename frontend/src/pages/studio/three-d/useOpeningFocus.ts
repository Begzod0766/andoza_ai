import { ownOpeningProjection } from './PhoneFraming'
import { useLayoutEffect, type RefObject } from 'react'
import type { OrbitControls } from 'three-stdlib'
import { PerspectiveCamera } from 'three'
import type { OpeningSel } from '@/components/studio/WallOpenings'
import { openingCentreOnWall, openingWallFrames } from '@/lib/openingFrames'
import { useRoomStore } from '@/store/roomStore'

export function openingFit(w: number, h: number, right: number, bottom: number, width: number, height: number, fov: number) {
  const top = Math.min(76, h * 0.13)
  const clearW = Math.max(w * 0.25, w - right)
  const clearH = Math.max(h * 0.12, h - bottom - top)
  const distance = Math.max(width / clearW, height / clearH) * h * 0.61 / Math.tan(fov * Math.PI / 360)
  return { distance, x: right / 2, y: (bottom - top) / 2 }
}

/** The opening is on a wall facing its inward normal. Shift the projection so
 * the whole leaf fits the usable region without tilting the verticals. */
export function useOpeningFocus(ref: RefObject<OrbitControls | null>, sel: OpeningSel | null) {
  const wallId = sel?.wallId
  const elId = sel?.elId
  const el = useRoomStore(s => wallId ? s.geometry.walls.find(w => w.id === wallId)?.elements.find(e => e.id === elId) : undefined)
  useLayoutEffect(() => {
    const c = ref.current
    const panel = document.querySelector<HTMLElement>('[data-testid="opening-sheet"]')
    if (!wallId || !el || !c || !panel || !(c.object instanceof PerspectiveCamera)) return
    const frame = openingWallFrames(useRoomStore.getState().geometry)[wallId]
    if (!frame) return
    const camera = c.object
    const position = camera.position.clone()
    const target = c.target.clone()
    const oldMax = c.maxPolarAngle
    const oldZoom = camera.zoom
    const enabled = c.enabled
    const damping = c.enableDamping
    const fit = () => {
      const box = c.domElement?.getBoundingClientRect()
      if (!box?.width || !box.height) return
      const side = panel.offsetWidth < box.width * 0.85
      const { distance, x, y } = openingFit(box.width, box.height,
        side ? panel.offsetWidth + 24 : 0, side ? 0 : panel.offsetHeight, el.width / 1000, el.height / 1000, camera.fov)
      const depth = Math.max(c.minDistance, Math.min(distance, 2.2, c.maxDistance))
      c.enabled = false
      c.enableDamping = false
      c.maxPolarAngle = Math.PI
      c.update()
      c.target.set(...openingCentreOnWall(frame, frame.elements.find(item => item.id === elId) ?? el))
      camera.position.copy(c.target)
      camera.position.x += frame.nX * depth
      camera.position.z += frame.nZ * depth
      camera.zoom = depth / distance
      camera.setViewOffset(box.width, box.height, x, y, box.width, box.height)
      c.update()
      c.dispatchEvent({ type: 'change', target: c })
    }
    const release = ownOpeningProjection(camera, fit)
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(panel)
    if (c.domElement) observer.observe(c.domElement)
    return () => {
      observer.disconnect()
      camera.zoom = oldZoom
      const box = c.domElement?.getBoundingClientRect()
      release(box?.width || camera.aspect, box?.height || 1)
      camera.position.copy(position)
      c.target.copy(target)
      c.maxPolarAngle = oldMax
      c.enabled = enabled
      c.enableDamping = damping
      c.update()
      c.dispatchEvent({ type: 'change', target: c })
    }
  }, [ref, wallId, elId, el])
}
