import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { LightPanel } from './LightPanel'

const getMaterials = vi.fn()
vi.mock('@/lib/api/materials', () => ({ getMaterials: (...args: unknown[]) => getMaterials(...args) }))

/** A shop's light fixtures (seller electrical, 2026-12-14): the selected light's settings list the
 *  shop fixtures of its type; the pick (smeta:light:<type>) prices every light of that type. */
describe('LightPanel: shop fixtures for the selected light', () => {
  beforeEach(() => {
    getMaterials.mockReset().mockResolvedValue([])
    useRoomStore.setState({
      surfaces: {},
      lights: [{ id: 'l1', type: 'pendant', xMm: 1000, yMm: 1000 }] as never,
    })
  })

  function renderPanel() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return render(
      <QueryClientProvider client={queryClient}>
        <ConfirmProvider><LightPanel selectedId="l1" /></ConfirmProvider>
      </QueryClientProvider>,
    )
  }

  it('switching all off retains every lamp and only a confirmed removal clears them', async () => {
    renderPanel()
    const count = () => useRoomStore.getState().lights.length
    fireEvent.click(screen.getByRole('button', { name: 'Barcha chiroqlarni o‘chirish' }))
    expect(useRoomStore.getState().lights[0].off).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Barchasini yoqish' }))
    expect(useRoomStore.getState().lights[0].off).toBe(false)
    const remove = '1 ta chiroqni olib tashlash'
    fireEvent.click(screen.getByRole('button', { name: remove }))
    const dialog = await screen.findByRole('dialog')
    expect(count()).toBe(1)
    fireEvent.click(within(dialog).getByRole('button', { name: /Bekor/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(count()).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: remove }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: remove }))
    await waitFor(() => expect(count()).toBe(0))
  })

  it('keeps exact light data available without placing a fixture', () => {
    renderPanel()
    const toggle = screen.getByRole('button', { name: "Texnik ma'lumot" })
    expect(screen.getByText('Tor nurli spot')).toBeVisible()
    expect(screen.queryByText(/2400 lm/)).toBeNull()
    fireEvent.click(toggle)
    expect(screen.getByText(/2400 lm/)).toBeVisible()
    expect(useRoomStore.getState().lights).toHaveLength(1)
  })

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
