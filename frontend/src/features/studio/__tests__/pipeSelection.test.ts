/** A pipe's selection (PR4, 2026-11-24): one more exclusive kind beside furniture, openings, lights and fixtures. */
import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import * as THREE from 'three'
import { useRoomStore } from '@/store/roomStore'
import type { RoomGeometry } from '@/store/types'
import { wallWalk } from '@/lib/plumbingRuns'
import { useFixtureSelection } from '../fixtureSelection'
import { usePipeSelection, pipeSpotAt, type PipeSel } from '../pipeSelection'
import { useExclusiveSelection } from '@/pages/studio/three-d/useExclusiveSelection'

const geometry = { walls: [
  { id: 'A', length: 2500, elements: [] }, { id: 'B', length: 2000, elements: [] },
  { id: 'C', length: 2500, elements: [] }, { id: 'D', length: 2000, elements: [] },
] } as unknown as RoomGeometry

const sel: PipeSel = { kind: 'cold', group: 'water', at: { wallId: 'B', positionMm: 500 }, world: [0, 0.2, 0], key: 'trunk-cold' }

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ geometry })
  useFixtureSelection.getState().select(null)
  usePipeSelection.getState().select(null)
})

describe('the pipe selection among the exclusive ones', () => {
  it('furniture, a part, a door, a light and an opening each clear it', () => {
    const { result } = renderHook(() => useExclusiveSelection())
    const calls: Array<() => void> = [
      () => result.current.selectFurniture('f'),
      () => result.current.selectFurniturePart({ furnitureId: 'f', partId: 'p' } as never),
      () => result.current.selectDoor('d'),
      () => result.current.selectLight('l'),
      () => result.current.selectOpening({ wallId: 'A', elementId: 'e' } as never),
    ]
    for (const call of calls) {
      usePipeSelection.getState().select(sel)
      act(call)
      expect(usePipeSelection.getState().sel).toBeNull()
    }
  })

  it('a fixture clears it, and a pipe clears a fixture and the rest', () => {
    const { result } = renderHook(() => useExclusiveSelection())
    usePipeSelection.getState().select(sel)
    act(() => result.current.selectFixture({ kind: 'rail', id: 'r' }))
    expect(usePipeSelection.getState().sel).toBeNull()
    act(() => result.current.selectFurniture('f'))
    act(() => result.current.selectPipe(sel))
    expect(usePipeSelection.getState().sel).toEqual(sel)
    expect(useFixtureSelection.getState().sel).toBeNull()
    expect(result.current.selectedFurId).toBeNull()
  })

  it('clearAll clears it; a null select of something else leaves it', () => {
    const { result } = renderHook(() => useExclusiveSelection())
    act(() => result.current.selectPipe(sel))
    act(() => result.current.selectFurniture(null))
    expect(usePipeSelection.getState().sel).toEqual(sel)
    act(() => result.current.clearAll())
    expect(usePipeSelection.getState().sel).toBeNull()
  })

  it('a switch of stage clears it', () => {
    usePipeSelection.getState().select(sel)
    useRoomStore.getState().setViewStage('suvoq')
    expect(usePipeSelection.getState().sel).toBeNull()
  })
})

describe('pipeSpotAt', () => {
  it('a point 40 mm off wall B at 500 mm is wall B at 500', () => {
    const w = wallWalk(geometry).find((x) => x.id === 'B')!
    const p = new THREE.Vector3(w.startX + w.dirX * 0.5 + w.nx * 0.04, 1.1, w.startZ + w.dirZ * 0.5 + w.nz * 0.04)
    expect(pipeSpotAt(geometry, p)).toEqual({ wallId: 'B', positionMm: 500 })
  })
  it('clamps past a wall end', () => {
    const w = wallWalk(geometry).find((x) => x.id === 'B')!
    const p = new THREE.Vector3(w.startX - w.dirX * 0.3, 0, w.startZ - w.dirZ * 0.3)
    expect(pipeSpotAt(geometry, p).positionMm).toBeGreaterThanOrEqual(0)
  })
})
