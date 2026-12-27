/**
 * In Montaj a wall tap is for the electrics (kitchen QA 2026-11-18, K6): the page says so with
 * `radialOpenOn`. The wall's menu never got it, so it opened on the whole list (2026-12-27).
 */
import { describe, it, expect, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import type { RadialItem } from '@/components/studio/SurfaceRadialMenu'

vi.mock('@/components/studio/AddObjectSheet', () => ({ AddObjectSheet: () => null }))
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/NewWindowSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/AiBuilderSheet', () => ({ AiBuilderSheet: () => null }))

import { ThreeDOverlaySheets } from '../ThreeDOverlaySheets'

const items: RadialItem[] = [
  { key: 'paint', label: 'Rang', icon: <svg />, onSelect: () => {} },
  { key: 'elektr', label: 'Elektr', icon: <svg />, onSelect: () => {}, children: [
    { key: 'el:socket', label: 'Rozetka', icon: <svg />, onSelect: () => {} },
  ] },
]
const wallTap = (radialOpenOn?: string) => render(<ThreeDOverlaySheets {...{
  showAddSheet: false, scanSwap: null, ownedReplace: null, elementsSheetOpen: false, pendingWindowSpot: null,
  showAiSheet: false, roomId: 'r1', aptId: null, wallGeom: () => null,
  radial: { x: 100, y: 100, surface: 'wall', wallId: 'A', point: { x: 0, y: 1, z: 0 } },
  radialItems: () => items, closeRadial: () => {}, dismissRadial: () => {}, radialOpenOn,
} as unknown as ComponentProps<typeof ThreeDOverlaySheets>} />)

describe('a tapped wall\'s menu', () => {
  it('opens on the item the stage asks for, with the whole list behind Back', () => {
    wallTap('elektr')
    expect(screen.getByRole('button', { name: 'Rozetka' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Orqaga' }))
    expect(screen.getByRole('button', { name: 'Rang' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Elektr' })).toBeVisible()
  })

  it('opens on the whole list in the other stages', () => {
    wallTap()
    expect(screen.getByRole('button', { name: 'Rang' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Orqaga' })).toBeNull()
  })
})
