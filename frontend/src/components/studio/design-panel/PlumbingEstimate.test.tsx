import { cleanup, render, act } from '@testing-library/react'
import { beforeEach, afterEach, expect, it } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import type { PlumbingPoint, RoomGeometry } from '@/store/types'
import { formatUZS } from '@/lib/utils'
import money from '@/lib/__tests__/fixtures/pipeCost.json'
import schemes from '@/lib/__tests__/fixtures/pipeScheme.json'
import { PlumbingEstimate } from './PlumbingEstimate'

const example = schemes.cases.find(row => row.name === money.cases[0].caseName)!
const props = {
  geometry: example.geometry as unknown as RoomGeometry,
  points: example.points as PlumbingPoint[],
  riser: example.riser,
}

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ plumbingPrices: money.prices })
})
afterEach(cleanup)

it('updates the pipe subtotal and delta against the backend fixture when chasing changes', () => {
  render(<PlumbingEstimate {...props} />)
  expect(document.body.textContent).toContain(formatUZS(396020))
  act(() => useRoomStore.getState().setDesignState({ pipesInWall: false }))
  expect(document.body.textContent).toContain(formatUZS(144020))
  expect(document.body.textContent).toContain('−' + formatUZS(252000))
  act(() => useRoomStore.getState().setDesignState({ pipesInWall: true }))
  expect(document.body.textContent).not.toContain('−')
})

it('does not invent a zero price without rates, or show an empty panel subtotal', () => {
  const { rerender } = render(<PlumbingEstimate {...props} points={[]} />)
  expect(document.body.textContent).toBe('')
  act(() => useRoomStore.setState({ plumbingPrices: null }))
  rerender(<PlumbingEstimate {...props} />)
  expect(document.body.textContent).not.toMatch(/\d/)
})
