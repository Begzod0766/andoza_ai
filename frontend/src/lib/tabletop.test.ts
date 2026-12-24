import { it, expect } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import { tablesFor } from './tabletop'
import { calibratedSize } from './modelSize'
import type { PlacedBox } from './placement'

const lamp = { id: 'lamp', furniture_id: 'lamp', x: 120, y: 120, rotation: 1 }
const table = { id: 'table', furniture_id: 'table', x: 900, y: 900, rotation: 0 }
const boxes: PlacedBox[] = [{ ...lamp, role: 'decor', w: .3, d: .3, h: .48 },
  { ...table, role: 'desk', w: 1.2, d: .6, h: .75 }]

it('offers a clear supporting surface only with sufficient footprint and headroom', () => {
  expect(tablesFor('lamp', boxes, [], 2500)).toEqual([boxes[1]])
  expect(tablesFor('lamp', boxes, [], 1200)).toEqual([])
  expect(tablesFor('lamp', [boxes[0], { ...boxes[1], d: .31 }], [], 2500)).toEqual([])
})

it('follows the table and restores the original floor pose on removal', () => {
  useRoomStore.setState({ furniture: [lamp, table] })
  const state = useRoomStore.getState
  state().setTabletop('lamp', {id: 'table', heightMm: 750})
  expect(tablesFor('lamp', boxes, state().furniture, 2500)).toEqual([])
  state().moveFurniture('table', 405, 510, 2)
  expect(state().furniture[0]).toMatchObject({ x: 405, y: 510, rotation: 2, elevationMm: 750 })
  state().removeFurniture('table')
  expect(state().furniture).toEqual([lamp])
})

it('calibrates a turned model uniformly without accepting impossible dimensions', () => {
  const size = { width_cm: 60, depth_cm: 100, height_cm: 80 }
  expect(calibratedSize(size, '30,6')).toEqual({ width_cm: 30.6, depth_cm: 51, height_cm: 40.8 })
  for (const width of ['0', '-1', 'NaN', '300']) expect(calibratedSize(size, width)).toBeNull()
})
