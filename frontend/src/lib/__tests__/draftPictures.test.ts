import { describe, expect, it } from 'vitest'
import { leftOutOf, picturesOf, withPictures } from '@/lib/draftPictures'
import { DEFAULT_DESIGN_STATE, persistableDesignState } from '@/store/roomStore'
import type { DesignState, WallCovering } from '@/store/types'

const big = (letter: string) => `data:image/jpeg;base64,${letter.repeat(600_000)}`
const paper = (url: string, more: object = {}): WallCovering =>
  ({ kind: 'texture', url, color: '#fff', repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0, ...more })
const design = (wallCoverings: object, more: object = {}): DesignState =>
  ({ ...DEFAULT_DESIGN_STATE, ...more, wallCoverings: { ...DEFAULT_DESIGN_STATE.wallCoverings, ...wallCoverings } })
const paint: WallCovering = { kind: 'paint', color: '#abcdef' }

/** `here` as it comes back from a draft restored over the server's `there`. */
const restored = (here: DesignState, there: DesignState) => withPictures(persistableDesignState(here), leftOutOf(here), there)

describe('the pictures a draft is without', () => {
  it('nothing too big: nothing is noted', () => {
    expect(leftOutOf(design({ A: paper('/uploads/a.jpg'), B: paint }, { floorTexture: 'data:image/png;base64,AAAA' }))).toBeUndefined()
  })

  it('are noted without themselves: the note is small', () => {
    const note = leftOutOf(design({ A: paper(big('A')) }, { floorTexture: big('F') }))
    expect(note).toMatchObject({ walls: { A: { kind: 'texture', repeatX: 1 } }, floor: expect.stringMatching(/^600023:F{64}$/) })
    expect(JSON.stringify(note).length).toBeLessThan(500)
  })

  it('come back from the server, for a wall, every wall at once and the floor', () => {
    const room = design({ ALL: paper(big('L')), A: paper(big('A')) }, { floorTexture: big('F') })
    expect(restored(room, room)).toEqual(room)
  })

  it('with what was changed of them here: how the picture lies is in the draft', () => {
    const there = design({ A: paper(big('A')) })
    const here = design({ A: paper(big('A'), { offsetX: 0.4, rotation: 90 }) })
    expect(restored(here, there)).toEqual(here)
  })

  it('on a wall they were moved to here', () => {
    const here = design({ A: paint, B: paper(big('A')) })
    expect(restored(here, design({ A: paper(big('A')) }))).toEqual(here)
  })

  it("one the server never had: the wall keeps the server's picture, as it lies there", () => {
    const there = design({ A: paper(big('A'), { finish: 'tile', shopMaterialId: 'm1' }) })
    const here = design({ A: paper(big('B'), { finish: 'tile', shopMaterialId: 'm2' }) })
    expect(restored(here, there).wallCoverings.A).toEqual(there.wallCoverings.A)
    // the same wall, covered there with all the others
    expect(restored(here, design({ ALL: paper(big('L')) })).wallCoverings.A).toEqual(paper(big('L')))
  })

  it('not there any more: nothing comes', () => {
    const here = design({ A: paper(big('A')) }, { floorTexture: big('F') })
    expect(restored(here, design({ A: paint }))).toEqual(persistableDesignState(here))
    expect(withPictures(persistableDesignState(here), leftOutOf(here), undefined)).toEqual(persistableDesignState(here))
  })

  it('a wall bare here because it was made so, and a floor: they stay', () => {
    const here = design({}, { floorTexture: null })
    expect(restored(here, design({ A: paper(big('A')) }, { floorTexture: big('F') }))).toEqual(here)
  })

  it('a wall covered anew since the draft was restored without them: that stays', () => {
    const was = design({ A: paper(big('A')), B: paper(big('B')) }, { floorTexture: big('F') })
    const now = design({ ...persistableDesignState(was).wallCoverings, A: paint }, { floorTexture: '/uploads/f.jpg' })
    expect(withPictures(now, leftOutOf(was), was)).toEqual(design({ A: paint, B: paper(big('B')) }, { floorTexture: '/uploads/f.jpg' }))
  })

  it('still without them, and kept on the device again: still noted, with what is left out now', () => {
    const was = leftOutOf(design({ A: paper(big('A')) }, { floorTexture: big('F') }))
    const bare = DEFAULT_DESIGN_STATE.wallCoverings.ALL // as the draft has it
    const note = leftOutOf(design({ A: bare, B: paper(big('B')) }), was)
    expect(Object.keys(note!.walls).sort()).toEqual(['A', 'B'])
    expect(note!.floor).toBe(was!.floor)
    expect(leftOutOf(design({}, { floorTexture: '/uploads/f.jpg' }), was)?.floor).toBeUndefined()
    expect(leftOutOf(design({ A: paint }, { floorTexture: '/uploads/f.jpg' }), was)).toBeUndefined() // covered anew since
  })
})

describe('a draft from before they were noted', () => {
  const draft = (d: DesignState, more: object = {}) => ({ payload: { state: { designState: persistableDesignState(d) } }, ...more })
  const there = design({ A: paper(big('A')), B: paint }, { floorTexture: big('F') })

  it('bare where the server has one too big for the device: it was left out', () => {
    expect(Object.keys(picturesOf(draft(there), there)!.walls)).toEqual(['A'])
    expect(picturesOf(draft(there), there)!.floor).toBeTruthy()
  })

  it('another floor picked here: no picture is laid over it', () => {
    expect(picturesOf(draft(design({}, { floorType: 'laminate', floorTexture: null })), there)?.floor).toBeUndefined()
  })

  it('a later one with no note was without none', () => {
    expect(picturesOf(draft(there, { writer: 'tab' }), there)).toBeUndefined()
  })
})
