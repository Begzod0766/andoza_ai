import { describe, expect, it, afterEach } from 'vitest'
import { act } from '@testing-library/react'
import * as THREE from 'three'
import { createRoot, extend, useThree } from '@react-three/fiber'
import { useRoomStore, type PlacedLight } from '@/store/roomStore'
import { PlacedLights } from '../LightingComponents'

extend(THREE)

function stubRenderer(canvas: HTMLCanvasElement) {
  return {
    domElement: canvas,
    render: () => {}, setSize: () => {}, setPixelRatio: () => {}, setClearColor: () => {},
    setAnimationLoop: () => {}, getContext: () => null, dispose: () => {},
    outputColorSpace: '', toneMapping: 0,
    shadowMap: { enabled: false, type: 0, needsUpdate: false },
    info: { autoReset: true, reset: () => {}, render: { frame: 0 } },
    capabilities: { isWebGL2: true },
  } as unknown as THREE.WebGLRenderer
}

const xyz = (obj: THREE.Object3D) => obj.getWorldPosition(new THREE.Vector3())
const fixture = { id: 'test', xMm: 2000, zMm: 1500 }
let cleanup: () => void
afterEach(() => { cleanup?.(); useRoomStore.setState({ lights: [] }) })

function renderLights(lights: PlacedLight[], highQuality = true, lightsOn = true) {
  useRoomStore.setState({ lights })
  let scene!: THREE.Scene
  function Grab() { scene = useThree(s => s.scene); return null }
  const root = createRoot(document.createElement('canvas'))
  root.configure({ gl: stubRenderer, frameloop: 'never', size: { width: 100, height: 100, top: 0, left: 0 } })
  cleanup = () => act(() => { root.unmount() })
  act(() => { root.render(<><Grab /><PlacedLights roomW={4} roomD={3} roomH={2.7} lightsOn={lightsOn} highQuality={highQuality} /></>) })
  scene.updateMatrixWorld(true)
  const sources: THREE.Light[] = []
  const faces: THREE.Mesh[] = []
  scene.traverse(obj => {
    if (obj instanceof THREE.Light) sources.push(obj)
    if (obj instanceof THREE.Mesh && obj.material.emissive?.getHex() &&
      ['PlaneGeometry', 'CircleGeometry', 'SphereGeometry'].includes(obj.geometry.type)) faces.push(obj)
  })
  return { sources, faces }
}

describe('actual fixture lights in room coordinates', () => {
  it.each(['bra', 'pendant', 'floor_lamp'])('%s emits at its bulb above the floor', type => {
    const {sources, faces} = renderLights([{...fixture, type}])
    expect(sources).toHaveLength(1)
    expect(xyz(sources[0]).distanceTo(xyz(faces[0]))).toBeLessThan(1e-6)
    expect(xyz(sources[0]).y).toBeGreaterThan(1)
  })
  it.each(['A', 'B', 'C', 'D'])('bath on %s faces into the room', wallId => {
    const {sources, faces} = renderLights([{...fixture, type: 'bath', wallId}])
    const origin = xyz(sources[0])
    expect(origin.distanceTo(xyz(faces[0]))).toBeLessThan(1e-6)
    const beam = xyz((sources[0] as THREE.SpotLight).target).sub(origin)
    expect(beam.dot(faces[0].getWorldDirection(new THREE.Vector3()))).toBeCloseTo(1)
    expect(beam.dot(origin)).toBeLessThan(0)
  })
  it.each(['spotlight','ies','downlight','track','led_track','led_linear','led_panel'])('%s follows yaw and tilt', type => {
    const tiltRad = 75 * Math.PI / 180
    const {sources, faces} = renderLights([{...fixture, type, rotation: 1.23, tiltRad}], false)
    expect(sources).toHaveLength(type.includes('track') ? 4 : 1)
    for (const source of sources) {
      const origin = xyz(source)
      const face = faces.find(f => xyz(f).distanceTo(origin) < 1e-6)!
      const beam = xyz((source as THREE.SpotLight).target).sub(origin)
      expect(beam.dot(face.getWorldDirection(new THREE.Vector3()))).toBeCloseTo(1)
      expect(beam.angleTo(new THREE.Vector3(0,-1,0))).toBeCloseTo(['downlight','led_panel'].includes(type) ? 0 : tiltRad)
    }
  })
  it('keeps the only enabled light between two disabled fixtures', () => {
    const lamps = [0,1,2].map(i => ({...fixture, id: String(i), off: i !== 1}))
    expect(renderLights(lamps, false).sources).toHaveLength(1)
  })
  it('respects the room switch', () => {
    expect(renderLights([{...fixture, type:'track'}], true, false).sources).toHaveLength(0)
  })
})
