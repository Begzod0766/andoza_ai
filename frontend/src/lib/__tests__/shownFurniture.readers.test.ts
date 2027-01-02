/**
 * An empty made piece is nowhere (lib/shownFurniture), and one reader that takes the store's list as it is
 * brings it back: an invisible box in the way, a name in a list. So each place that reads the list itself is
 * here, with why it may; any other fails. The number is how many such reads the file has; the store's own
 * slices, which write the list, may have any.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '../..')

/** The ones that may: [file, how many, why]. A new reader belongs in lib/shownFurniture or hooks/useShownFurniture, not here. */
const WHOLE_LIST: Array<[string, number | 'any', string]> = [
  ['store/roomStore.ts', 'any', 'undo and the device keep the room as it is'],
  ['store/slices/furnitureSlice.ts', 'any', 'writes the list back; a piece is looked up by its id'],
  ['store/slices/geometrySlice.ts', 'any', 'writes the points again; lib/madePiece leaves the made ones out'],
  ['store/slices/plumbingSlice.ts', 'any', 'the same'],
  ['store/slices/lifecycleSlice.ts', 'any', 'opens the saved room'],
  ['pages/studio/StudioPage.tsx', 1, "the body of the room's save"],
  ['pages/studio/roomSaving.ts', 1, 'counts what was saved'],
  ['pages/studio/three-d/useResizeRoom.ts', 2, 'a resized room is written back whole'],
  ['lib/renderSnapshot.ts', 1, 'the room as saved with a render, put back later'],
  ['lib/tourHistory.ts', 1, 'the ids an undo after the tour may not drop'],
  ['lib/applyToRooms.ts', 1, 'the saved design of another room, written back; designRoomState leaves the empty ones out'],
  ['lib/aiDesign.ts', 2, 'the room before a design, to put back; designRoomState leaves the empty ones out'],
  ['features/studio/plannerSession.ts', 3, 'writes the moved pieces into the whole list, and sees that nobody else did'],
  ['components/studio/RenderProducts.tsx', 1, 'writes the swapped piece into the whole list'],
  ['components/studio/AiBuilderSheet.tsx', 2, 'the layout before the planner, to put back'],
  ['components/studio/ScanReviewSheet.tsx', 2, "the scan's own pieces"],
  ['components/studio/StudioTour.tsx', 3, 'the ids of what was added during the tour'],
  ['pages/studio/three-d/useDropHiddenSelection.ts', 1, 'asks of the selected piece whether it is hidden or empty'],
  ['features/studio/useMadeSizeNotice.ts', 1, 'sees that the list changed; what is in it goes through the rule'],
  ['pages/studio/three-d/studioQuality.ts', 1, "whether another room's saved list is a list"],
  ['pages/share/sharedRoomSession.ts', 1, 'a room shared with anyone: it knows no shelf and no made piece'],
  ['pages/studio/three-d/ThreeDOverlaySheets.tsx', 1, "the scan's own piece, by its id"],
]

/** `s.furniture`, `state?.furniture`, `getState().furniture`, `room.state as X).furniture`, and `{ furniture } = …getState()`. */
const READ = /(?:\b(?:s|st|state|store|now|saved)\b|getState\(\)|\)|(?<=useRoomStore\(\(?\w+\)?\s*=>\s*)\w+)\??\.furniture\b/g
/** A list handed to the rule is no read of its own. */
const THROUGH = /\bshownFurniture\(\{[^{}]*\}\)/g
const TAKEN = /\{[^{}]*\bfurniture\b[^{}]*\}\s*=\s*useRoomStore\b/g

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'mebel' ? [] : sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}
const reads = () => new Map(sources(SRC).flatMap((path): Array<[string, number]> => {
  const text = readFileSync(path, 'utf8').replace(THROUGH, '')
  const n = (text.match(READ) ?? []).length + (text.match(TAKEN) ?? []).length
  return n ? [[relative(SRC, path), n]] : []
}))

describe("who reads the room's furniture as it is", () => {
  it('only the ones that write it back, each with its reason', () => {
    expect(Object.fromEntries(reads())).toEqual(Object.fromEntries(WHOLE_LIST.map(([file, n]) => [file, n === 'any' ? expect.any(Number) : n])))
  })
})
