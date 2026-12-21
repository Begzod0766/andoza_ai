import { describe, it, expect, vi, beforeEach } from 'vitest'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@/lib/api/client'
import { SellerWallpapers } from './SellerWallpapers'

const api = vi.hoisted(() => ({
  listMyWallpapers: vi.fn(),
  uploadMyWallpaper: vi.fn(),
  updateMyWallpaper: vi.fn(),
  deleteMyWallpaper: vi.fn(),
  suggestWallpaperBrightness: vi.fn(),
}))
vi.mock('@/lib/api', () => ({
  ...Object.fromEntries(Object.entries(api).map(([k, v]) => [k, (...a: unknown[]) => v(...a)])),
}))

const wp = (over: Record<string, unknown> = {}) => ({
  id: 'w1', name: 'Klassik gul', kind: 'oboy', store_id: 's1', store_name: 'Mebel Plus',
  price_uzs: 120000, description: null, width_cm: 106, height_cm: null, total_length_m: 10,
  url: 'http://x/w.jpg', content_type: 'image/jpeg', size_bytes: 1, created_at: '2026-11-15',
  status: 'approved', moderation_note: null, ...over,
})

function renderIt(props: { openNew?: boolean; onOpenNewChange?: (o: boolean) => void } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider><SellerWallpapers openNew={props.openNew ?? false} onOpenNewChange={props.onOpenNewChange ?? (() => {})} /></FeedbackProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  // No suggestion by default (an older server, or the photo could not be read): the server decides.
  api.suggestWallpaperBrightness.mockRejectedValue(new Error('no suggestion'))
})

describe('SellerWallpapers', () => {
  it('lists name, roll price, size, status and the rejection reason', async () => {
    api.listMyWallpapers.mockResolvedValue([
      wp(),
      wp({ id: 'w2', name: 'Rad', status: 'rejected', moderation_note: 'Rasm xira' }),
    ])
    renderIt()
    expect(await screen.findByText('Klassik gul')).toBeInTheDocument()
    expect(screen.getAllByText("1 rulon: 120 000 so'm").length).toBe(2)
    expect(screen.getAllByText('106 sm × 10 m').length).toBe(2)
    expect(screen.getByText('Tasdiqlangan')).toBeInTheDocument()
    expect(screen.getByText(/Rasm xira/)).toBeInTheDocument()
  })

  it('keeps Save disabled until every field is filled, then uploads', async () => {
    api.listMyWallpapers.mockResolvedValue([])
    api.uploadMyWallpaper.mockResolvedValue(wp({ status: 'pending' }))
    renderIt({ openNew: true })
    const save = await screen.findByRole('button', { name: 'Saqlash' })
    expect(save).toBeDisabled()
    const file = new File(['x'], 'a.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('Rasm'), { target: { files: [file] } })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: ' Gul ' } })
    fireEvent.change(screen.getByLabelText("1 rulon narxi (so'm)"), { target: { value: '120000' } })
    fireEvent.click(screen.getByRole('radio', { name: '106 sm' }))
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Rulon uzunligi (m)'), { target: { value: '10' } })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(api.uploadMyWallpaper).toHaveBeenCalledWith({ file, name: 'Gul', priceUzs: 120000, widthCm: 106, totalLengthM: 10, rapportCm: null, brightnessMode: 'auto' }))
    expect(await screen.findByText("Admin tasdiqlagach Studio'da ko'rinadi.")).toBeInTheDocument()
  })

  it('offers the image field only for pending or rejected wallpapers', async () => {
    api.listMyWallpapers.mockResolvedValue([wp({ id: 'a', name: 'Appr' }), wp({ id: 'p', name: 'Pend', status: 'pending' })])
    renderIt()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Tahrirlash' }))[0])
    expect(await screen.findByLabelText('Nomi')).toHaveValue('Appr')
    expect(screen.queryByLabelText('Rasm')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Bekor qilish' }))
    await waitFor(() => expect(screen.queryByLabelText('Nomi')).not.toBeInTheDocument())
    fireEvent.click(screen.getAllByRole('button', { name: 'Tahrirlash' })[1])
    expect(await screen.findByLabelText('Rasm')).toBeInTheDocument()
  })

  it('shows the 409 message from the server', async () => {
    api.listMyWallpapers.mockResolvedValue([])
    api.uploadMyWallpaper.mockRejectedValue(new ApiError(JSON.stringify({ detail: "Bu oboy ro'yxatingizda bor, uni tahrirlang" }), 409))
    renderIt({ openNew: true })
    fireEvent.change(await screen.findByLabelText('Rasm'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Gul' } })
    fireEvent.change(screen.getByLabelText("1 rulon narxi (so'm)"), { target: { value: '1000' } })
    fireEvent.click(screen.getByRole('radio', { name: '106 sm' }))
    fireEvent.change(screen.getByLabelText('Rulon uzunligi (m)'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    expect(await screen.findByText("Bu oboy ro'yxatingizda bor, uni tahrirlang")).toBeInTheDocument()
  })

  const removed = () => wp({ id: 'r1', name: 'Olingan', status: 'rejected', moderation_note: "Do'kon olib tashladi" })

  // The pattern's repeat height (2026-12-13): optional, 1–200 cm.
  it('sends the rapport when given and refuses a nonsense one', async () => {
    api.listMyWallpapers.mockResolvedValue([])
    api.uploadMyWallpaper.mockResolvedValue(wp({ status: 'pending' }))
    renderIt({ openNew: true })
    const save = await screen.findByRole('button', { name: 'Saqlash' })
    const file = new File(['x'], 'a.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('Rasm'), { target: { files: [file] } })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Gul' } })
    fireEvent.change(screen.getByLabelText("1 rulon narxi (so'm)"), { target: { value: '120000' } })
    fireEvent.click(screen.getByRole('radio', { name: '53 sm' }))
    fireEvent.change(screen.getByLabelText('Rulon uzunligi (m)'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText('Rapport (sm, ixtiyoriy)'), { target: { value: '500' } })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Rapport (sm, ixtiyoriy)'), { target: { value: '64' } })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(api.uploadMyWallpaper).toHaveBeenCalledWith({ file, name: 'Gul', priceUzs: 120000, widthCm: 53, totalLengthM: 10, rapportCm: 64, brightnessMode: 'auto' }))
  })

  it('shows a shop-removed row as removed, not rejected, and restores it by saving it as it is', async () => {
    api.listMyWallpapers.mockResolvedValue([removed()])
    api.updateMyWallpaper.mockResolvedValue(wp())
    renderIt()
    expect(await screen.findByText('Olib tashlangan')).toBeInTheDocument()
    expect(screen.queryByText('Rad etildi')).toBeNull()
    expect(screen.queryByText(/Sabab/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Qaytarish' }))
    await waitFor(() => expect(api.updateMyWallpaper).toHaveBeenCalledWith('r1', { name: 'Olingan' }))
  })

  it('keeps Save disabled for a width or length outside the allowed range', async () => {
    api.listMyWallpapers.mockResolvedValue([])
    renderIt({ openNew: true })
    fireEvent.change(await screen.findByLabelText('Rasm'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Gul' } })
    fireEvent.change(screen.getByLabelText("1 rulon narxi (so'm)"), { target: { value: '1000' } })
    fireEvent.change(screen.getByLabelText('Rulon uzunligi (m)'), { target: { value: '10' } })
    const save = screen.getByRole('button', { name: 'Saqlash' })
    fireEvent.click(screen.getByRole('radio', { name: 'Boshqa' }))
    fireEvent.change(screen.getByLabelText('Boshqa eni (sm)'), { target: { value: '20' } })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Boshqa eni (sm)'), { target: { value: '106.5' } })
    expect(save).toBeEnabled()
    fireEvent.change(screen.getByLabelText('Rulon uzunligi (m)'), { target: { value: '51' } })
    expect(save).toBeDisabled()
  })

  it('offers no edit button on a shop-removed row, only Qaytarish', async () => {
    api.listMyWallpapers.mockResolvedValue([removed(), wp({ id: 'a', name: 'Appr' })])
    renderIt()
    await screen.findByText('Olingan')
    expect(screen.getAllByRole('button', { name: 'Tahrirlash' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Qaytarish' })).toBeInTheDocument()
  })

  it('groups the price by three as it is typed and uploads the clean number', async () => {
    api.listMyWallpapers.mockResolvedValue([])
    api.uploadMyWallpaper.mockResolvedValue(wp({ status: 'pending' }))
    renderIt({ openNew: true })
    const file = new File(['x'], 'a.png', { type: 'image/png' })
    fireEvent.change(await screen.findByLabelText('Rasm'), { target: { files: [file] } })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Gul' } })
    const price = screen.getByLabelText("1 rulon narxi (so'm)")
    fireEvent.change(price, { target: { value: '1,250,000' } })
    expect(price).toHaveValue('1 250 000')
    expect(price).toHaveAttribute('inputmode', 'numeric')
    fireEvent.click(screen.getByRole('radio', { name: '106 sm' }))
    fireEvent.change(screen.getByLabelText('Rulon uzunligi (m)'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.uploadMyWallpaper).toHaveBeenCalledWith({ file, name: 'Gul', priceUzs: 1250000, widthCm: 106, totalLengthM: 10, rapportCm: null, brightnessMode: 'auto' }))
  })

  it('keeps the price whole: a typed decimal part never gets in', async () => {
    api.listMyWallpapers.mockResolvedValue([])
    renderIt({ openNew: true })
    fireEvent.change(await screen.findByLabelText('Rasm'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Gul' } })
    fireEvent.click(screen.getByRole('radio', { name: '106 sm' }))
    fireEvent.change(screen.getByLabelText('Rulon uzunligi (m)'), { target: { value: '10' } })
    const save = screen.getByRole('button', { name: 'Saqlash' })
    fireEvent.change(screen.getByLabelText("1 rulon narxi (so'm)"), { target: { value: '0' } })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText("1 rulon narxi (so'm)"), { target: { value: '120000.5' } })
    expect(screen.getByLabelText("1 rulon narxi (so'm)")).toHaveValue('120 000')
    expect(save).toBeEnabled()
  })

  it('tells the owner a rejected wallpaper is back in review after editing it', async () => {
    api.listMyWallpapers.mockResolvedValue([wp({ id: 'x', name: 'Rad', status: 'rejected', moderation_note: 'Xira' })])
    api.updateMyWallpaper.mockResolvedValue(wp({ status: 'pending' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
    fireEvent.change(await screen.findByLabelText('Nomi'), { target: { value: 'Yangi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyWallpaper).toHaveBeenCalled())
    expect(await screen.findByText("Admin tasdiqlagach Studio'da ko'rinadi.")).toBeInTheDocument()
  })

  // 2026-12-17: «Asl oboy», a shop photo lit in bands, quilted on the wall. Evening it out is the
  // shop's (or the admin's) choice per wallpaper, never automatic.
  it('sends «Fotoni tekislash» only when the switch is changed', async () => {
    api.listMyWallpapers.mockResolvedValue([wp({ flattened: false })])
    api.updateMyWallpaper.mockResolvedValue(wp({ flattened: true }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
    const sw = await screen.findByRole('switch', { name: 'Fotoni tekislash' })
    expect(sw).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(sw)
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyWallpaper).toHaveBeenCalledWith('w1', expect.objectContaining({ flattened: true })))
  })

  it('leaves the switch out of an edit that did not touch it', async () => {
    api.listMyWallpapers.mockResolvedValue([wp({ flattened: true })])
    api.updateMyWallpaper.mockResolvedValue(wp({ flattened: true }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
    expect(await screen.findByRole('switch', { name: 'Fotoni tekislash' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Yangi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyWallpaper).toHaveBeenCalled())
    expect(api.updateMyWallpaper.mock.calls[0][1]).not.toHaveProperty('flattened')
  })

  // 2026-12-19: «Almaty», a white paper photographed grey. The shop brightens it with a slider; a
  // tone-only edit of an approved oboy is allowed and keeps it approved (spec wallpaper-brightness).
  it('sends the brightness of an approved oboy and previews it on the base picture', async () => {
    api.listMyWallpapers.mockResolvedValue([wp({ brightness: 1.2, url: 'http://x/w.jpg?v=2', brightness_base_url: 'http://x/pre-tone/w.jpg?v=2' })])
    api.updateMyWallpaper.mockResolvedValue(wp({ brightness: 1.5 }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
    const slider = await screen.findByRole('slider')
    expect(slider).toHaveValue('1.2')
    const img = screen.getByAltText("Yorqinlik ko'rinishi")
    expect(img).toHaveAttribute('src', 'http://x/pre-tone/w.jpg?v=2')
    expect(img.getAttribute('style')).toMatch(/filter: url\(#wp-tone-/)
    fireEvent.change(slider, { target: { value: '1.5' } })
    expect(screen.getByText('+50%')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyWallpaper).toHaveBeenCalledWith('w1', expect.objectContaining({ brightness: 1.5 })))
  })

  it('leaves the brightness out of an edit that did not touch it', async () => {
    api.listMyWallpapers.mockResolvedValue([wp({ brightness: 1.3 })])
    api.updateMyWallpaper.mockResolvedValue(wp())
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
    fireEvent.change(await screen.findByLabelText('Nomi'), { target: { value: 'Yangi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyWallpaper).toHaveBeenCalled())
    expect(api.updateMyWallpaper.mock.calls[0][1]).not.toHaveProperty('brightness')
  })

  it('«Asl» puts the slider back to 1 and sends it', async () => {
    api.listMyWallpapers.mockResolvedValue([wp({ brightness: 1.3 })])
    api.updateMyWallpaper.mockResolvedValue(wp())
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Asl' }))
    expect(screen.getByRole('slider')).toHaveValue('1')
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyWallpaper).toHaveBeenCalledWith('w1', expect.objectContaining({ brightness: 1 })))
  })

  it('closes silently after editing an approved wallpaper', async () => {
    api.listMyWallpapers.mockResolvedValue([wp()])
    api.updateMyWallpaper.mockResolvedValue(wp())
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
    fireEvent.change(await screen.findByLabelText('Nomi'), { target: { value: 'Yangi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(screen.queryByLabelText('Nomi')).not.toBeInTheDocument())
    expect(screen.queryByText("Admin tasdiqlagach Studio'da ko'rinadi.")).toBeNull()
  })

  // 2026-12-13: eight shop papers said 100 cm, a width nobody measured. Nothing is chosen for the seller.
  it('chooses no width for the seller: Save waits until 53, 106 or another width is picked', async () => {
    api.listMyWallpapers.mockResolvedValue([])
    api.uploadMyWallpaper.mockResolvedValue(wp({ status: 'pending' }))
    renderIt({ openNew: true })
    const file = new File(['x'], 'a.png', { type: 'image/png' })
    fireEvent.change(await screen.findByLabelText('Rasm'), { target: { files: [file] } })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Gul' } })
    fireEvent.change(screen.getByLabelText("1 rulon narxi (so'm)"), { target: { value: '1000' } })
    fireEvent.change(screen.getByLabelText('Rulon uzunligi (m)'), { target: { value: '10' } })
    const save = screen.getByRole('button', { name: 'Saqlash' })
    for (const r of screen.getAllByRole('radio')) expect(r).toHaveAttribute('aria-checked', 'false')
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: 'Boshqa' }))
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Boshqa eni (sm)'), { target: { value: '70' } })
    fireEvent.click(save)
    await waitFor(() => expect(api.uploadMyWallpaper).toHaveBeenCalledWith(expect.objectContaining({ widthCm: 70 })))
  })

  it('opens an edit on Boshqa with the width it has when that is no usual roll width', async () => {
    api.listMyWallpapers.mockResolvedValue([wp({ width_cm: 100 })])
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
    expect(await screen.findByRole('radio', { name: 'Boshqa' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByLabelText('Boshqa eni (sm)')).toHaveValue(100)
    fireEvent.click(screen.getByRole('radio', { name: '53 sm' }))
    expect(screen.queryByLabelText('Boshqa eni (sm)')).toBeNull()
  })

  it('marks a paper whose width is missing or not 53/106 cm as not checked', async () => {
    api.listMyWallpapers.mockResolvedValue([
      wp({ id: 'a', name: 'Yuz', width_cm: 100 }),
      wp({ id: 'b', name: 'Yoq', width_cm: null }),
      wp({ id: 'c', name: 'Toza', width_cm: 106 }),
      wp({ id: 'd', name: 'Yarim', width_cm: 53 }),
    ])
    renderIt()
    await screen.findByText('Yuz')
    expect(screen.getAllByText('Eni tekshirilmagan')).toHaveLength(2)
  })

  // 2026-12-20: «home», a white marble, was set to 0.85 by hand and turned grey. The server
  // suggests the brightness itself (spec wallpaper-auto-brightness).
  describe('automatic brightness', () => {
    async function pickPhoto() {
      const file = new File(['x'], 'a.png', { type: 'image/png' })
      fireEvent.change(await screen.findByLabelText('Rasm'), { target: { files: [file] } })
      return file
    }
    function fillRest() {
      fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Gul' } })
      fireEvent.change(screen.getByLabelText("1 rulon narxi (so'm)"), { target: { value: '120000' } })
      fireEvent.click(screen.getByRole('radio', { name: '106 sm' }))
      fireEvent.change(screen.getByLabelText('Rulon uzunligi (m)'), { target: { value: '10' } })
    }

    it('starts the slider at the suggestion for a new photo, marked «Avto», and leaves it to the server', async () => {
      api.listMyWallpapers.mockResolvedValue([])
      api.suggestWallpaperBrightness.mockResolvedValue(1.55)
      api.uploadMyWallpaper.mockResolvedValue(wp({ status: 'pending' }))
      renderIt({ openNew: true })
      const file = await pickPhoto()
      await waitFor(() => expect(screen.getByRole('slider')).toHaveValue('1.55'))
      expect(api.suggestWallpaperBrightness).toHaveBeenCalledWith(file, undefined, undefined)
      expect(screen.getByText('Avto')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Avtoga qaytarish' })).toBeDisabled()
      fillRest()
      fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
      await waitFor(() => expect(api.uploadMyWallpaper).toHaveBeenCalled())
      expect(api.uploadMyWallpaper.mock.calls[0][0]).not.toHaveProperty('brightness')
      expect(api.uploadMyWallpaper.mock.calls[0][0]).toMatchObject({ brightnessMode: 'auto' })
    })

    it('a moved slider is the shop\'s own value: sent, and «Avtoga qaytarish» brings the suggestion back', async () => {
      api.listMyWallpapers.mockResolvedValue([])
      api.suggestWallpaperBrightness.mockResolvedValue(1.55)
      api.uploadMyWallpaper.mockResolvedValue(wp({ status: 'pending' }))
      renderIt({ openNew: true })
      await pickPhoto()
      const slider = await screen.findByRole('slider')
      await waitFor(() => expect(slider).toHaveValue('1.55'))
      fireEvent.change(slider, { target: { value: '1' } })
      expect(screen.queryByText('Avto')).toBeNull()
      const back = screen.getByRole('button', { name: 'Avtoga qaytarish' })
      expect(back).toBeEnabled()
      fireEvent.click(back)
      expect(slider).toHaveValue('1.55')
      expect(screen.getByText('Avto')).toBeInTheDocument()
      fireEvent.change(slider, { target: { value: '1' } })
      fillRest()
      fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
      await waitFor(() => expect(api.uploadMyWallpaper).toHaveBeenCalledWith(expect.objectContaining({ brightness: 1, brightnessMode: 'manual' })))
    })

    it('asks again for an evened-out photo when «Fotoni tekislash» is switched on', async () => {
      api.listMyWallpapers.mockResolvedValue([])
      api.suggestWallpaperBrightness.mockResolvedValue(1.2)
      renderIt({ openNew: true })
      const file = await pickPhoto()
      await waitFor(() => expect(api.suggestWallpaperBrightness).toHaveBeenCalledTimes(1))
      fireEvent.click(screen.getByRole('switch', { name: 'Fotoni tekislash' }))
      await waitFor(() => expect(api.suggestWallpaperBrightness).toHaveBeenLastCalledWith(file, true, undefined))
    })

    it('shows an old oboy\'s own value, and «Avtoga qaytarish» asks the server for its suggestion', async () => {
      api.listMyWallpapers.mockResolvedValue([wp({ brightness: 0.85, brightness_auto: null, brightness_is_auto: false })])
      api.updateMyWallpaper.mockResolvedValue(wp())
      renderIt()
      fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
      expect(await screen.findByRole('slider')).toHaveValue('0.85')
      expect(screen.queryByText('Avto')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Avtoga qaytarish' }))
      expect(screen.getByText('Avto')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
      await waitFor(() => expect(api.updateMyWallpaper).toHaveBeenCalled())
      const sent = api.updateMyWallpaper.mock.calls[0][1]
      expect(sent).toMatchObject({ brightnessMode: 'auto' })
      expect(sent).not.toHaveProperty('brightness')
    })

    it('an oboy already on its suggestion sends nothing about brightness on an unrelated edit', async () => {
      api.listMyWallpapers.mockResolvedValue([wp({ brightness: 1.4, brightness_auto: 1.4, brightness_is_auto: true })])
      api.updateMyWallpaper.mockResolvedValue(wp())
      renderIt()
      fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
      expect(await screen.findByText('Avto')).toBeInTheDocument()
      fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Yangi' } })
      fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
      await waitFor(() => expect(api.updateMyWallpaper).toHaveBeenCalled())
      const sent = api.updateMyWallpaper.mock.calls[0][1]
      expect(sent).not.toHaveProperty('brightness')
      expect(sent).not.toHaveProperty('brightnessMode')
    })

    // Review 2026-12-21, 03: a value picked by hand that equals the suggestion is the shop's own.
    it('sends «manual» when the shop picks exactly the suggested value by hand', async () => {
      api.listMyWallpapers.mockResolvedValue([])
      api.suggestWallpaperBrightness.mockResolvedValue(1.55)
      api.uploadMyWallpaper.mockResolvedValue(wp({ status: 'pending' }))
      renderIt({ openNew: true })
      await pickPhoto()
      const slider = await screen.findByRole('slider')
      await waitFor(() => expect(slider).toHaveValue('1.55'))
      fireEvent.change(slider, { target: { value: '1.2' } })
      fireEvent.change(slider, { target: { value: '1.55' } })
      expect(screen.queryByText('Avto')).toBeNull()
      fillRest()
      fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
      await waitFor(() => expect(api.uploadMyWallpaper).toHaveBeenCalled())
      expect(api.uploadMyWallpaper.mock.calls[0][0]).toMatchObject({ brightness: 1.55, brightnessMode: 'manual' })
    })

    it('an oboy on its suggestion, moved off and back by hand, is sent as «manual» with no new value', async () => {
      api.listMyWallpapers.mockResolvedValue([wp({ brightness: 1.4, brightness_auto: 1.4, brightness_is_auto: true })])
      api.updateMyWallpaper.mockResolvedValue(wp())
      renderIt()
      fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
      const slider = await screen.findByRole('slider')
      fireEvent.change(slider, { target: { value: '1.2' } })
      fireEvent.change(slider, { target: { value: '1.4' } })
      fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
      await waitFor(() => expect(api.updateMyWallpaper).toHaveBeenCalled())
      const sent = api.updateMyWallpaper.mock.calls[0][1]
      expect(sent).toMatchObject({ brightnessMode: 'manual' })
      expect(sent).not.toHaveProperty('brightness')
    })

    it('an edit\'s new photo asks for the suggestion with the oboy\'s id', async () => {
      api.listMyWallpapers.mockResolvedValue([wp({ status: 'pending' })])
      api.suggestWallpaperBrightness.mockResolvedValue(1.2)
      renderIt()
      fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
      const file = await pickPhoto()
      await waitFor(() => expect(api.suggestWallpaperBrightness).toHaveBeenCalledWith(file, undefined, 'w1'))
    })
  })
})
