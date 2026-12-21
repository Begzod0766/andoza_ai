import { Children, isValidElement, type ReactNode } from 'react'
import { Object3D, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { LightFixture } from '../LightFixtures'
import { beamGeometry } from '@/lib/beamGeometry'
import { lightType } from '@/lib/lightCatalog'

type Props = { position?: [number, number, number]; rotation?: [number, number, number]; children?: ReactNode }

/** Read actual face transforms from the fixture, independent of the light calculation. */
function facesOf(root: ReactNode) {
  const faces: Object3D[] = []
  function visit(node: ReactNode, parent: Object3D) {
    if (!isValidElement<Props>(node)) return
    const object = new Object3D()
    if (node.props.position) object.position.set(...node.props.position)
    if (node.props.rotation) object.rotation.set(...node.props.rotation)
    parent.add(object)
    if (node.type === 'circleGeometry' || node.type === 'planeGeometry') faces.push(parent)
    Children.forEach(node.props.children, child => visit(child, object))
  }
  visit(root, new Object3D())
  return faces
}

describe.each(['downlight', 'spotlight', 'ies', 'led_panel', 'led_linear', 'track', 'led_track'])('%s', type => {
  it.each([0, 45, 75])('aligns every lit face and beam at %d°', degrees => {
    const t = lightType(type)
    const tiltRad = degrees * Math.PI / 180
    const light = { type, id: 'l', xMm: 0, zMm: 0, tiltRad }
    const faces = facesOf(LightFixture({ light, on: true }))
    const { origins, direction } = beamGeometry(light, t)
    expect(faces).toHaveLength(t.mount === 'track' ? 4 : 1)
    expect(new Set(origins.map(o => o[0])).size).toBe(faces.length)
    const beam = new Vector3(...direction)
    expect(beam.length()).toBeCloseTo(1)
    expect(beam.angleTo(new Vector3(0, -1, 0))).toBeCloseTo(t.aimable ? tiltRad : 0)
    faces.forEach((face, i) => {
      expect(face.getWorldPosition(new Vector3()).distanceTo(new Vector3(...origins[i]))).toBeLessThan(1e-8)
      expect(face.getWorldDirection(new Vector3()).distanceTo(beam)).toBeLessThan(1e-8)
    })
  })
})
