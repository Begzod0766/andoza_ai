/**
 * The pictures a room's draft is without (the check of PR #721). An inline picture over 64 KB is left out of what
 * this device keeps (persistableDesignState): the wall is bare in the draft, and the floor has none. Restored and
 * saved like that, the room lost them on the server as well. So the draft notes what it is without, and they come
 * back from the server's copy when it is restored.
 */
import { DEFAULT_DESIGN_STATE, isOversizedInline } from '@/store/utils/designStateHelpers'
import type { DesignState, WallCovering } from '@/store/types'

type Picture = Extract<WallCovering, { kind: 'texture' }>

/** What a draft is without. */
export interface LeftOut {
  /** By wall, how the picture lay there: the covering, with its `url` told by the length and the end of it. */
  walls: Record<string, Picture>
  /** The floor's, told the same way. */
  floor?: string
}

const tooBig = (c: WallCovering | undefined): c is Picture => c?.kind === 'texture' && isOversizedInline(c.url)
const told = (url: string) => `${url.length}:${url.slice(-64)}`
/** As a wall is in the draft whose picture was left out. */
const isBare = (c: WallCovering | undefined) => JSON.stringify(c) === JSON.stringify(DEFAULT_DESIGN_STATE.wallCoverings.ALL)

/** What a draft of `design` is without; with what the design itself is still without (`before`), restored with no
 *  copy of the server's at hand, where nothing was put in its place since. */
export function leftOutOf(design: DesignState, before?: LeftOut): LeftOut | undefined {
  const own = Object.entries(design.wallCoverings).flatMap(([id, c]) => (tooBig(c) ? [[id, { ...c, url: told(c.url) }]] : []))
  const still = Object.entries(before?.walls ?? {}).filter(([id]) => isBare(design.wallCoverings[id]))
  const walls: LeftOut['walls'] = Object.fromEntries([...still, ...own])
  const floor = isOversizedInline(design.floorTexture) ? told(design.floorTexture!) : design.floorTexture ? undefined : before?.floor
  return Object.keys(walls).length || floor ? { walls, ...(floor ? { floor } : {}) } : undefined
}

/** The same of a draft as it is read, for a restore over the server's `copy`. One kept before this was noted is
 *  taken to be without every such picture the copy has and it has not (withPictures). */
export function picturesOf(
  d: { writer?: string; leftOut?: LeftOut; payload: { state?: unknown } }, copy: DesignState | undefined,
): LeftOut | undefined {
  if (d.leftOut || d.writer || !copy?.wallCoverings) return d.leftOut
  const { walls, floor } = leftOutOf(copy) ?? { walls: {} }
  const sameFloor = (d.payload.state as { designState?: DesignState } | undefined)?.designState?.floorType === copy.floorType
  return { walls, ...(floor && sameFloor ? { floor } : {}) }
}

/**
 * `design` with the pictures it is without (`left`) from the server's `copy`, where nothing was put in their place
 * since. One that is on no wall there is not to be had: that wall keeps the picture the server has on it, if any.
 */
export function withPictures(design: DesignState, left: LeftOut | undefined, copy: DesignState | undefined): DesignState {
  if (!left || !copy?.wallCoverings) return design
  const there = Object.values(copy.wallCoverings).filter(tooBig)
  const walls = Object.entries(left.walls).flatMap(([id, lay]) => {
    if (!isBare(design.wallCoverings[id])) return []
    const same = there.find((c) => told(c.url) === lay.url)
    const other = copy.wallCoverings[id] ?? copy.wallCoverings.ALL
    return same ? [[id, { ...lay, url: same.url }]] : tooBig(other) ? [[id, other]] : []
  })
  return {
    ...design,
    wallCoverings: { ...design.wallCoverings, ...Object.fromEntries(walls) },
    floorTexture: design.floorTexture || (left.floor && isOversizedInline(copy.floorTexture) ? copy.floorTexture : design.floorTexture),
  }
}
