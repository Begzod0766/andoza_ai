import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import { LightPanel } from './LightPanel'

const getMaterials = vi.fn()
vi.mock('@/lib/api/materials', () => ({ getMaterials: (...args: unknown[]) => getMaterials(...args) }))

/** A shop's light fixtures (seller electrical, 2026-12-14): the selected light's settings list the
 *  shop fixtures of its type; the pick (smeta:light:<type>) prices every light of that type. */
describe('LightPanel: shop fixtures for the selected light', () => {
  beforeEach(() => {
    getMaterials.mockReset()
    useRoomStore.setState({
      surfaces: {},
      lights: [{ id: 'l1', type: 'pendant', xMm: 1000, yMm: 1000 }] as never,
    })
  })

  function renderPanel() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return render(
      <QueryClientProvider client={queryClient}>
        <LightPanel selectedId="l1" />
      </QueryClientProvider>,
    )
  }

  it('asks for the fixtures of its type and keeps the pick under smeta:light:<type>', async () => {
    getMaterials.mockResolvedValue([{
      id: 'lamp', store_id: 's1', category: 'chiroq', name_uz: 'Loft osma chiroq', unit: 'dona', price_uzs: 320_000,
      color_hex: '#222222', texture_key: null, pbr_roughness: 0.4, store_name: 'Nur Savdo', smeta_key: 'light:pendant',
    }])
    renderPanel()
    const option = await screen.findByRole('option', { name: /Loft osma chiroq/ })
    expect(getMaterials).toHaveBeenCalledWith(expect.objectContaining({ smeta_key: 'light:pendant' }))
    expect(option.textContent).toContain('Nur Savdo')
    expect(screen.getByText(/barcha «Osma chiroq» uchun/)).toBeInTheDocument()
    fireEvent.click(option)
    expect(useRoomStore.getState().surfaces['smeta:light:pendant']).toBe('lamp')
  })
})
