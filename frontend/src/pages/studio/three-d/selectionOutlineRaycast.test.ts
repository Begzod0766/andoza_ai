/**
 * Phone QA 2026-12-21 F4: a tap on the empty sky above the room opened the «Devor» ring of a wall that was
 * not there to see. The selected wall's blue outline is a line, and three's lines catch any ray that passes
 * within Raycaster.params.Line.threshold (1 m) of them; drawn with no depth test, it stayed on a wall the
 * cutaway had hidden as well. The outline takes no taps now, and a faded wall's lines leave the taps with
 * its meshes.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { outlineRaycast } from './SelectionOutline'
import { applyFade } from '@/features/studio/diorama'

/** A 4 x 2.7 m wall's outline, as SelectionOutline draws it, and a ray passing 0.5 m over its top edge. */
function wallOutline(raycast?: THREE.Object3D['raycast']) {
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(4, 2.7)), new THREE.LineBasicMaterial())
  if (raycast) lines.raycast = raycast
  lines.updateMatrixWorld()
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 1.35 + 0.5, 5), new THREE.Vector3(0, 0, -1))
  return { lines, hits: () => ray.intersectObject(lines) }
}

describe('a selected surface\'s outline takes no taps (F4)', () => {
  it('a plain line catches a ray half a metre off it: the sky over the wall', () => {
    expect(wallOutline().hits().length).toBeGreaterThan(0)
  })

  it('the outline does not', () => {
    expect(wallOutline(outlineRaycast).hits()).toEqual([])
  })
})

describe('a hidden wall leaves the taps, lines and all (F4)', () => {
  function wall() {
    const g = new THREE.Group()
    const face = new THREE.Mesh(new THREE.PlaneGeometry(4, 2.7), new THREE.MeshStandardMaterial())
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial())
    const ownDecalRaycast = () => {}
    decal.raycast = ownDecalRaycast
    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(4, 2.7)), new THREE.LineBasicMaterial())
    g.add(face, decal, outline)
    return { g, face, decal, outline, ownDecalRaycast }
  }

  it('while it fades out, nothing of it is hit', () => {
    const { g, face, outline } = wall()
    applyFade(g, 0.6, false)
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1))
    expect(ray.intersectObject(g, true)).toEqual([])
    expect(face.raycast).not.toBe(THREE.Mesh.prototype.raycast)
    expect(outline.raycast).not.toBe(THREE.LineSegments.prototype.raycast)
  })

  it('shown again, each piece has its own raycast back: a decal that never took taps still does not', () => {
    const { g, face, decal, outline, ownDecalRaycast } = wall()
    applyFade(g, 0, false)
    applyFade(g, 1, true)
    expect(face.raycast).toBe(THREE.Mesh.prototype.raycast)
    expect(outline.raycast).toBe(THREE.LineSegments.prototype.raycast)
    expect(decal.raycast).toBe(ownDecalRaycast)
  })

  it('a room fading for focus keeps its taps until it is gone (the default)', () => {
    const { g, face } = wall()
    applyFade(g, 0.5)
    expect(face.raycast).toBe(THREE.Mesh.prototype.raycast)
    applyFade(g, 0)
    expect(face.raycast).not.toBe(THREE.Mesh.prototype.raycast)
  })
})
