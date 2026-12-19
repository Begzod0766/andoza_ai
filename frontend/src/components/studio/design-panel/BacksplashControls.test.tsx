/** The kitchen backsplash block in the wall panel (spec 2026-11-14). */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Backsplash, RoomGeometry } from '@/store/types'
import { useRoomStore } from '@/store/roomStore'
import { BacksplashControls } from './BacksplashControls'
import { WallSection } from './WallSection'

vi.mock('@/lib/api/materials', () => ({ getMaterials: vi.fn().mockResolvedValue([]) }))

const geometry = { walls: (['A', 'B', 'C', 'D'] as const).map((id, i) => ({ id, length: i % 2 ? 2000 : 4000, elements: [] })) } as unknown as RoomGeometry
const one: Backsplash = { id: 'f1', wallId: 'A', material: 'tile', startMm: 0, lengthMm: 3000, bottomMm: 850, topMm: 1450, color: '#F2EFE9' }

function controls(value: Backsplash[] | undefined, targetWall = 'B', setWall?: string | null) {
  const onChange = vi.fn()
  // The shops' glass and tile-work lists ask the server (react-query, seller catalogue step 7).
  render(<QueryClientProvider client={new QueryClient()}><BacksplashControls geometry={geometry} ceilingMm={2700} targetWall={targetWall} value={value} onChange={onChange} setWall={setWall} /></QueryClientProvider>)
  return onChange
}
const last = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)![0] as Backsplash[]

describe('BacksplashControls', () => {
  it('"add" puts one on the picked wall with the usual sizes', () => {
    const onChange = controls(undefined)
    fireEvent.click(screen.getByRole('button', { name: "Fartuk qo'shish" }))
    expect(last(onChange)).toEqual([expect.objectContaining({ wallId: 'B', material: 'tile', startMm: 0, lengthMm: 2000, bottomMm: 850, topMm: 1450 })])
  })

  it('with "all walls" picked and no kitchen set it goes on the first wall', () => {
    const onChange = controls(undefined, 'ALL')
    fireEvent.click(screen.getByRole('button', { name: "Fartuk qo'shish" }))
    expect(last(onChange)[0].wallId).toBe('A')
  })

  it('with "all walls" picked it goes on the wall the kitchen set stands against (mobile QA 2026-11-21, #335)', () => {
    const onChange = controls(undefined, 'ALL', 'C')
    fireEvent.click(screen.getByRole('button', { name: "Fartuk qo'shish" }))
    expect(last(onChange)[0].wallId).toBe('C')
  })

  it('a wall the user picked still wins over the set\'s', () => {
    const onChange = controls(undefined, 'B', 'C')
    fireEvent.click(screen.getByRole('button', { name: "Fartuk qo'shish" }))
    expect(last(onChange)[0].wallId).toBe('B')
  })

  it('shows its area and switches to skinali, taking the glass colour', () => {
    const onChange = controls([one])
    expect(screen.getByText('1.80 m²')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Skinali' }))
    expect(last(onChange)[0]).toMatchObject({ material: 'skinali', color: '#FFFFFF' })
  })

  it('a height chip sets both edges', () => {
    const onChange = controls([one])
    fireEvent.click(screen.getByRole('button', { name: '90–150 sm' }))
    expect(last(onChange)[0]).toMatchObject({ bottomMm: 900, topMm: 1500 })
  })

  it('the length is typed in cm, kept on the wall', () => {
    const onChange = controls([one])
    const field = screen.getByLabelText('Uzunligi, sm')
    fireEvent.change(field, { target: { value: '250' } })
    fireEvent.blur(field)
    expect(last(onChange)[0].lengthMm).toBe(2500)
    fireEvent.change(field, { target: { value: '900' } })
    fireEvent.blur(field)
    expect(last(onChange)[0].lengthMm).toBe(4000)
  })

  it('another wall can be picked, and it can be removed', () => {
    const onChange = controls([one])
    fireEvent.change(screen.getByLabelText('Devor'), { target: { value: 'C' } })
    expect(last(onChange)[0].wallId).toBe('C')
    fireEvent.click(screen.getByRole('button', { name: 'Olib tashlash' }))
    expect(last(onChange)).toEqual([])
  })
})

describe('WallSection: the backsplash block', () => {
  function setup(roomType: string | null, name: string) {
    useRoomStore.getState().resetDesignState()
    useRoomStore.setState({ roomType: roomType as never, geometry })
    const syncToApi = vi.fn()
    render(
      <QueryClientProvider client={new QueryClient()}>
        <WallSection
          room={{ id: 'r1', name } as never} selectedWall={'A' as never} onWallChange={() => {}} syncToApi={syncToApi}
          applyWallCovering={() => {}} handleSetPaintColor={() => {}} handleSetFloorType={() => {}}
          renderTexturePicker={() => null} applyWallpaper={() => {}}
        />
      </QueryClientProvider>,
    )
    return syncToApi
  }
  beforeEach(() => useRoomStore.temporal.getState().clear())

  it('is there in a kitchen, and adding saves it in the design', () => {
    const syncToApi = setup('oshxona', 'Oshxona')
    fireEvent.click(screen.getByRole('button', { name: "Fartuk qo'shish" }))
    expect(useRoomStore.getState().designState.backsplashes).toHaveLength(1)
    expect(syncToApi.mock.calls.at(-1)![0].backsplashes).toHaveLength(1)
  })

  it('a room named a kitchen counts as one', () => {
    setup(null, 'Oshxona')
    expect(screen.getByRole('button', { name: "Fartuk qo'shish" })).toBeTruthy()
  })

  it('is not there in a bedroom', () => {
    setup('yotoqxona', 'Yotoqxona')
    expect(screen.queryByRole('button', { name: "Fartuk qo'shish" })).toBeNull()
  })
})

describe('BacksplashControls on a phone (mobile QA 2026-11-21, #335): nothing runs past the half-width panel', () => {
  it('the wall row and every centimetre field wrap rather than push their right end out', () => {
    controls([one])
    const wall = screen.getByRole('combobox')
    expect(wall.closest('div')!.className).toMatch(/\bflex-wrap\b/)
    for (const input of screen.getAllByRole('textbox')) {
      expect(input.closest('label')!.className).toMatch(/\bflex-wrap\b/)
      expect(input.className).toMatch(/\bmax-w-full\b/)
    }
  })
})

describe('BacksplashControls wall picker on a phone (mobile QA 2026-11-21, #365)', () => {
  it('shows the wall letter itself next to the "Devor" label, wide enough not to be cut', () => {
    controls([{ ...one, wallId: 'B' }])
    const wall = screen.getByRole('combobox', { name: 'Devor' }) as HTMLSelectElement
    // "Devor ⌃" with the letter cut off: the label already says "Devor", the option says only which.
    expect(wall.selectedOptions[0].textContent).toBe('B')
    expect(wall.className).toMatch(/\bmin-w-\[/)
  })
})
