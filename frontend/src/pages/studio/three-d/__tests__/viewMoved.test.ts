/**
 * Tester item 6 (spec 2026-12-04): once the user turns the camera themselves, no ready view is
 * pressed any more and ⟲ shows. A tap (press and release without moving) is not a turn.
 */
import { describe, it, expect, vi } from 'vitest'
import * as THREE from 'three'
import { watchViewMoved } from '../CameraControls'

function setup() {
  const listeners: Record<string, () => void> = {}
  const controls = {
    target: new THREE.Vector3(0, 1, 0),
    addEventListener: (t: string, f: () => void) => { listeners[t] = f },
    removeEventListener: (t: string) => { delete listeners[t] },
  }
  const camera = new THREE.PerspectiveCamera()
  camera.position.set(0, 5, 8)
  const onMoved = vi.fn()
  const stop = watchViewMoved(controls, camera, onMoved)
  return { listeners, controls, camera, onMoved, stop }
}

describe('watchViewMoved', () => {
  it('a drag that turned the camera counts', () => {
    const { listeners, camera, onMoved } = setup()
    listeners.start()
    camera.position.set(3, 5, 7)
    listeners.end()
    expect(onMoved).toHaveBeenCalledTimes(1)
  })

  it('a pan that moved only the pivot counts too', () => {
    const { listeners, controls, onMoved } = setup()
    listeners.start()
    controls.target.set(0.5, 1, 0)
    listeners.end()
    expect(onMoved).toHaveBeenCalledTimes(1)
  })

  it('a tap does not', () => {
    const { listeners, onMoved } = setup()
    listeners.start()
    listeners.end()
    expect(onMoved).not.toHaveBeenCalled()
  })

  it('lets go of the controls when stopped', () => {
    const { listeners, stop } = setup()
    stop()
    expect(listeners.start).toBeUndefined()
    expect(listeners.end).toBeUndefined()
  })
})
