import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import type { ExistingFinish } from '@/lib/existingFinish'
import { ExistingFinishCard } from './ExistingFinishCard'
import { FloorSection } from './FloorSection'

vi.mock('@/lib/api', () => ({ listWallpapers: vi.fn().mockResolvedValue([]), uploadWallpaper: vi.fn() }))

const ef: ExistingFinish = {
  analyzedAt: '2026-12-10T10:00:00Z',
  walls: { ALL: { kind: 'oboy', color: '#C8B89A' }, B: { kind: 'tile', color: '#FFFFFF', tileHeightMm: 1500 } },
  floor: { type: 'linoleum', color: '#7A5A3A' },
}
const st = () => useRoomStore.getState()
const chip = () => screen.queryByRole('button', { name: 'Hozirgi holat' })

beforeEach(() => {
  useRoomStore.setState({ geometry: { walls: ['A', 'B'].map((id) => ({ id, length: 3000, elements: [] })) } })
  st().resetDesignState()
})

describe('ExistingFinishCard', () => {
  it('the chip shows only with an existing finish and restores it on tap', () => {
    const { rerender } = render(<ExistingFinishCard target="A" />)
    expect(chip()).toBeNull()
    st().setExistingFinish(ef)
    rerender(<ExistingFinishCard target="A" />)
    expect(chip()).toHaveAttribute('aria-pressed', 'true')
    expect(chip()!.className).toContain('h-11')
    expect(screen.getByText('Oboy')).toBeInTheDocument()

    st().setWallCovering('A', { kind: 'paint', color: '#0000FF' })
    rerender(<ExistingFinishCard target="A" />)
    expect(chip()).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(chip()!)
    expect(st().designState.wallCoverings.A).toEqual({ kind: 'plaster' })
    expect(chip()).toHaveAttribute('aria-pressed', 'true')
  })

  it("an old tile reads with its height; «Boshqacha» corrects that wall's kind and colour", () => {
    st().setExistingFinish(ef)
    render(<ExistingFinishCard target="B" />)
    expect(screen.getByText('Kafel 1.5 m gacha')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Boshqacha' }))
    fireEvent.click(screen.getByRole('button', { name: "Bo'yoq" }))
    expect(st().designState.existingFinish?.walls.B).toEqual({ kind: 'paint', color: '#FFFFFF' })
    fireEvent.change(screen.getByLabelText('Rang'), { target: { value: '#112233' } })
    expect(st().designState.existingFinish?.walls.B).toEqual({ kind: 'paint', color: '#112233' })
    // The room-wide reading is left as it was.
    expect(st().designState.existingFinish?.walls.ALL).toEqual(ef.walls.ALL)
  })

  it('the «Boshqacha» editor closes when another wall is picked', () => {
    st().setExistingFinish(ef)
    const { rerender } = render(<ExistingFinishCard target="A" />)
    fireEvent.click(screen.getByRole('button', { name: 'Boshqacha' }))
    expect(screen.getByLabelText('Rang')).toBeInTheDocument()
    rerender(<ExistingFinishCard target="B" />)
    expect(screen.queryByLabelText('Rang')).toBeNull()
  })

  it('the colour input always gets a #rrggbb value', () => {
    st().setExistingFinish({ ...ef, walls: { ALL: { kind: 'paint', color: 'beige' } } })
    render(<ExistingFinishCard target="A" />)
    fireEvent.click(screen.getByRole('button', { name: 'Boshqacha' }))
    expect((screen.getByLabelText('Rang') as HTMLInputElement).getAttribute('value')).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('the floor picker drops «Pol hali tanlanmagan» while the old floor shows', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const ui = () => <QueryClientProvider client={client}><FloorSection onSetFloorType={() => {}} /></QueryClientProvider>
    const { rerender } = render(ui())
    expect(screen.getByText(/Pol hali tanlanmagan/)).toBeInTheDocument()
    st().setExistingFinish(ef)
    rerender(ui())
    expect(screen.queryByText(/Pol hali tanlanmagan/)).toBeNull()
  })

  it('in the floor picker: shown with an old floor, restores it after a new pick', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const ui = () => <QueryClientProvider client={client}><FloorSection onSetFloorType={() => {}} /></QueryClientProvider>
    const { rerender } = render(ui())
    expect(chip()).toBeNull()
    st().setExistingFinish(ef)
    st().setDesignState({ floorConfigured: true, floorType: 'tile' })
    rerender(ui())
    expect(screen.getByText('Linoleum')).toBeInTheDocument()
    expect(chip()).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(chip()!)
    expect(st().designState.floorConfigured).toBe(false)
    expect(chip()).toHaveAttribute('aria-pressed', 'true')
  })
})
