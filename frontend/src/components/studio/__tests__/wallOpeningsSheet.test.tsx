/**
 * Holding a door or a window opens its own bottom sheet (owner's design, 2026-12-09) instead of the
 * floating «O'chirish» / «Ko'chirish» buttons — when the studio gives WallOpenings a sheet to open.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'

vi.mock('@react-three/fiber', () => ({
  useFrame: () => {},
  useThree: () => ({ invalidate: () => {} }),
}))
vi.mock('@react-three/drei', () => ({
  Html: ({ children }: { children: ReactNode }) => <div data-testid="html">{children}</div>,
}))

import { WallOpenings, type OpeningSel } from '../WallOpenings'
import { HoldDeleteButton, resetHoldToDelete } from '@/hooks/useHoldToDelete'
import { HOLD_DELETE_MS } from '@/lib/holdToDelete'
import { roomExtents } from '@/lib/roomDims'
import { rect, win } from './wallOpeningsKit'

function reactProps(node: Element): Record<string, (e: unknown) => void> {
  const key = Object.keys(node).find((k) => k.startsWith('__reactProps$'))!
  return (node as unknown as Record<string, Record<string, (e: unknown) => void>>)[key]
}

beforeEach(() => { resetHoldToDelete(); vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

function holdWindow(onOpenSheet?: (sel: OpeningSel) => void) {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const g = rect(5000, 4000, { C: [win('w1', 1000, false)] })
  const { W, D } = roomExtents(g)
  const onSelect = vi.fn()
  const view = render(
    <>
      <WallOpenings
        geometry={g} W={W} D={D} H={2.7}
        selected={null} onSelect={onSelect} removeElement={() => {}} onInteracting={() => {}}
        updateElement={() => {}} onArm={() => {}} onOpenSheet={onOpenSheet}
      />
      <HoldDeleteButton />
    </>,
  )
  const mesh = view.container.querySelector('mesh')!
  act(() => {
    reactProps(mesh).onPointerDown({ pointerId: 1, clientX: 200, clientY: 300, stopPropagation: () => {}, target: {} })
  })
  act(() => { vi.advanceTimersByTime(HOLD_DELETE_MS) })
  return { onSelect }
}

describe('holding a window', () => {
  it('opens its sheet, selected, with no floating buttons', () => {
    const onOpenSheet = vi.fn()
    const { onSelect } = holdWindow(onOpenSheet)
    expect(onOpenSheet).toHaveBeenCalledWith({ wallId: 'C', elId: 'w1' })
    expect(onSelect).toHaveBeenCalledWith({ wallId: 'C', elId: 'w1' })
    expect(screen.queryByRole('button', { name: "O'chirish" })).toBeNull()
    expect(screen.queryByRole('button', { name: "Ko'chirish" })).toBeNull()
  })

  it('without a sheet to open, still shows the floating buttons', () => {
    holdWindow(undefined)
    expect(screen.getByRole('button', { name: "O'chirish" })).toBeTruthy()
    expect(screen.getByRole('button', { name: "Ko'chirish" })).toBeTruthy()
  })
})
