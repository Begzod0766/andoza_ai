/**
 * Phone QA 2026-12-03 K12: parquet picked off the floor ring at the Suvoq stage changed nothing in the
 * 3D (only Undo lit up): the floor is drawn from the Pol stage on, and nobody said so. A floor picked
 * there now moves the view forward to Pol, as a socket placed early moves it to Montaj.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import { applyFloorPick } from './applyFloorPick'

const settings = { lengthCm: 55, widthCm: 9, gapMm: 0, bevelMm: 1, variation: 0.6 } as never

describe('applyFloorPick', () => {
  beforeEach(() => { useRoomStore.setState({ roomType: 'mehmonxona', name: 'Mehmonxona' }) })

  it('lays the floor and moves the view from Suvoq to Pol, where it shows', () => {
    useRoomStore.getState().setViewStage('suvoq')
    applyFloorPick('parquet', 'chevron', settings)
    const s = useRoomStore.getState()
    expect(s.designState.floorPattern?.id).toBe('chevron')
    expect(s.designState.floorConfigured).toBe(true)
    expect(s.viewStage).toBe('pol')
  })

  it('leaves a later stage, and the finished room, where they are', () => {
    for (const view of ['mebel', 'full'] as const) {
      useRoomStore.getState().setViewStage(view)
      applyFloorPick('tile', 'grid', settings)
      expect(useRoomStore.getState().viewStage).toBe(view)
    }
  })
})
