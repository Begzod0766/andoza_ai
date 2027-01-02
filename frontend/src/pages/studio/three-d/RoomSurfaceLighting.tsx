import { useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useProgress } from '@react-three/drei'
import * as THREE from 'three'
import { shownFurniture } from '@/lib/shownFurniture'
import { useRoomStore } from '@/store/roomStore'
import { placedFurnitureBoxes } from '@/features/studio/nextFurnitureSpot'
import { cameraSpotWorld } from '@/lib/roomCentre'
import { prepareAreaLights, windowEmitters } from '@/lib/windowDaylight'
import { bindRoomReflection, captureRoomCube, wantsRoomReflection } from '@/lib/roomReflections'

type Props = { width: number; depth: number; height: number; daylight: boolean }

/** One probe per active room. Neither camera motion nor selecting a piece
 * changes the actual room, so only edits and late loads request a new cube. */
export function RoomSurfaceLighting({ width, depth, height, daylight }: Props) {
  const { scene, gl } = useThree()
  const root = useRef<THREE.Group>(null)
  const refresh = useRef<(() => void) | null>(null)
  useFrame(() => refresh.current?.())
  useLayoutEffect(() => {
    const parent = root.current?.parent
    if (!parent) return
    const canvas = gl.domElement
    const size = window.matchMedia?.('(pointer: coarse)').matches ? 64 : 128
    let cube: THREE.WebGLCubeRenderTarget | undefined
    let prefilter: THREE.PMREMGenerator | undefined
    let filtered: THREE.WebGLRenderTarget | undefined
    let lamps: THREE.RectAreaLight[] = []
    const releaseMaterials: (() => void)[] = []
    function reset() {
      for (const restore of releaseMaterials) restore()
      releaseMaterials.length = 0
      for (const light of lamps) light.removeFromParent()
      lamps = []
      delete canvas.dataset.windowLights
      delete canvas.dataset.roomReflections
    }
    function dispose() {
      reset()
      cube?.dispose()
      filtered?.dispose()
      prefilter?.dispose()
      cube = filtered = prefilter = undefined
    }
    function update(room: THREE.Object3D) {
      reset()
      const state = useRoomStore.getState()
      lamps = windowEmitters(room, state.geometry, daylight)
      if (lamps.length) prepareAreaLights()
      for (const light of lamps) scene.add(light)
      canvas.dataset.windowLights = String(lamps.length)
      // PMREM needs a float colour attachment. Unsupported devices keep the
      // standard environment and window lighting without a second renderer.
      if (!gl.extensions.has('EXT_color_buffer_float')) return
      const surfaces = new Set<THREE.MeshStandardMaterial>()
      room.traverseVisible(node => {
        if (!(node instanceof THREE.Mesh)) return
        const slots = Array.isArray(node.material) ? node.material : [node.material]
        for (const slot of slots) if (wantsRoomReflection(slot)) surfaces.add(slot)
      })
      if (!surfaces.size) return

      const spot = cameraSpotWorld(state.geometry, placedFurnitureBoxes(state), { W: width, D: depth })
      const centre = room.getWorldPosition(new THREE.Vector3())
      const eye = centre.clone().add(new THREE.Vector3(spot.x, Math.min(1.45, height * 0.58), spot.z))
      centre.y += height / 2
      const halfSize = new THREE.Vector3(width, height, depth).multiplyScalar(0.5)
      cube ??= new THREE.WebGLCubeRenderTarget(size, {
        type: THREE.HalfFloatType,
        colorSpace: THREE.LinearSRGBColorSpace,
        generateMipmaps: false,
        minFilter: THREE.LinearFilter,
      })
      const camera = new THREE.CubeCamera(0.065, Math.max(30, 2 * Math.hypot(width, depth)), cube)
      camera.position.copy(eye)
      const generator = prefilter ??= new THREE.PMREMGenerator(gl)
      filtered = captureRoomCube(gl, scene, camera, texture => generator.fromCubemap(texture, filtered))
      for (const material of surfaces) {
        releaseMaterials.push(bindRoomReflection(material, filtered.texture, { centre, halfSize, eye }))
      }
      canvas.dataset.roomReflections = String(size)
    }
    let due = performance.now() + 250
    let earliest = 0
    const queue = () => { due = Math.max(earliest, performance.now() + 350) }
    const unsubscribe = useRoomStore.subscribe((state, prev) => {
      if (shownFurniture(state) !== shownFurniture(prev) || state.geometry !== prev.geometry ||
          state.designState !== prev.designState || state.lights !== prev.lights ||
          state.washers !== prev.washers || state.catalogFurniture !== prev.catalogFurniture) queue()
    })
    const loaded = useProgress.subscribe((next, prev) => {
      if (!next.active && (prev.active || prev.loaded !== next.loaded)) queue()
    })
    canvas.addEventListener('webglcontextrestored', queue)
    refresh.current = () => {
      const now = performance.now()
      if (now < due) return
      // A cube costs six scene draws and a prefilter. Let in-flight furniture
      // settle before capturing it. A stalled asset cannot block lighting.
      if (now < due + 2000 && useProgress.getState().active) return
      if (gl.getContext().isContextLost()) return
      due = Infinity
      earliest = now + 1200
      try {
        update(parent)
      } catch (error) {
        dispose()
        refresh.current = null
        console.warn('Studio room reflections unavailable', error)
      }
    }
    return () => {
      refresh.current = null
      unsubscribe()
      loaded()
      canvas.removeEventListener('webglcontextrestored', queue)
      dispose()
    }
  }, [scene, gl, width, height, depth, daylight])
  return <group ref={root} />
}

export default RoomSurfaceLighting
