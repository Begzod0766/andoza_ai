/** The owned piece's «Almashtiriladi» picker: «+» hands the model back instead of placing it. */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import type { CatalogFurniture } from '@/lib/api'
import { useRoomStore } from '@/store/roomStore'
import { AddObjectSheet } from '../AddObjectSheet'

vi.mock('@/lib/api', () => ({ getMaterials: vi.fn().mockResolvedValue([]) }))

const CHAIR = {
  id: 'cat-chair', name_uz: 'Stul A', category: 'stul', room_type: null,
  footprint_w: 45, footprint_d: 50, height_cm: 90, price_uzs: 300000, thumbnail_url: null,
} as unknown as CatalogFurniture

function renderSheet(props: Partial<React.ComponentProps<typeof AddObjectSheet>>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AddObjectSheet onClose={vi.fn()} initialSection="furniture" initialCategory="stul" {...props} />
    </QueryClientProvider>,
  )
}

describe('AddObjectSheet — onPick', () => {
  beforeEach(() => {
    useRoomStore.setState({ catalogFurniture: [CHAIR], furniture: [] })
  })

  it('calls onPick and onClose, and places nothing', () => {
    const onPick = vi.fn()
    const onClose = vi.fn()
    const placeFurniture = vi.spyOn(useRoomStore.getState(), 'placeFurniture')
    renderSheet({ onPick, onClose })
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.add.add_item', { name: 'Stul A' }) }))
    expect(onPick).toHaveBeenCalledWith('cat-chair')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(placeFurniture).not.toHaveBeenCalled()
    expect(useRoomStore.getState().furniture).toHaveLength(0)
  })
})
