import { describe, it, expect, vi, beforeEach } from 'vitest'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SellerPage from './SellerPage'

// vi.mock is hoisted above plain top-level consts, so the stubs live in vi.hoisted.
const api = vi.hoisted(() => ({
  getMyStore: vi.fn(),
  applyForStore: vi.fn(),
  listMyModels: vi.fn(),
  resubmitMyStore: vi.fn(),
  updateMyStore: vi.fn(),
  updateMyModel: vi.fn(),
  deleteMyModel: vi.fn(),
  uploadMyModel: vi.fn(),
  createPhotoModel: vi.fn(),
  waitForRender: vi.fn(),
  fetchPhotoModelGlb: vi.fn(),
  listMyOrders: vi.fn(),
  advanceMyOrder: vi.fn(),
  listMyWallpapers: vi.fn(),
  uploadMyWallpaper: vi.fn(),
  updateMyWallpaper: vi.fn(),
  deleteMyWallpaper: vi.fn(),
  listMyMaterials: vi.fn(),
  addMyMaterial: vi.fn(),
  updateMyMaterial: vi.fn(),
  deleteMyMaterial: vi.fn(),
}))
vi.mock('@/lib/api', () => ({
  ...Object.fromEntries(Object.entries(api).map(([k, v]) => [k, (...a: unknown[]) => v(...a)])),
  ADMIN_FURNITURE_CATEGORIES: ['divan', 'stol'],
  ADMIN_ROOM_TYPES: ['mehmonxona'],
  ADMIN_PLACEMENTS: ['pol', 'devor', 'shift'],
}))
// The 3D preview needs WebGL; the page logic does not.
// A stand-in that "measures" any file it is given, as the real one does once the model has loaded.
// A file named "*-side.glb" lies with its back on +X, so its front is found at 90°.
vi.mock('@/pages/dokon/admin/ModelPreview3D', async () => {
  const { useEffect } = await import('react')
  return {
    ModelPreview3D: ({ file, onMeasured }: { file: File | null; onMeasured?: (...a: unknown[]) => void }) => {
      useEffect(() => {
        const side = !!file?.name.endsWith('-side.glb')
        onMeasured?.(file ? { width_cm: 210, depth_cm: 90, height_cm: 85 } : null, side ? { yaw: 90, detected: true } : { yaw: 0, detected: false })
      }, [file, onMeasured])
      return null
    },
  }
})

const store = (over: Record<string, unknown> = {}) => ({
  id: 's1', name: 'Mebel Plus', district: 'Chilonzor', phone: null, telegram: null, logo_color: null,
  partner_tier: 'standard', status: 'approved', moderation_note: null, is_active: true, created_at: '2026-10-01', ...over,
})
const model = (over: Record<string, unknown> = {}) => ({
  id: 'm1', category: 'divan', room_type: null, placement: 'pol', name_uz: 'Divan', price_uzs: 1500000,
  glb_url: 'u', thumbnail_url: null, footprint_w: null, footprint_d: null, is_active: true, status: 'approved',
  moderation_note: null, created_at: '2026-10-01', ...over,
})

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}><FeedbackProvider><MemoryRouter><SellerPage /></MemoryRouter></FeedbackProvider></QueryClientProvider>,
  )
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  api.listMyOrders.mockResolvedValue([])
  api.listMyWallpapers.mockResolvedValue([])
  api.listMyMaterials.mockResolvedValue([])
})

describe('SellerPage', () => {
  it('offers the application form to someone with no shop, and sends it', async () => {
    api.getMyStore.mockResolvedValue(null)
    api.applyForStore.mockResolvedValue(store({ status: 'pending', is_active: false }))
    renderPage()

    fireEvent.change(await screen.findByLabelText("Do'kon nomi"), { target: { value: 'Mebel Plus' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ariza yuborish' }))

    await waitFor(() => expect(api.applyForStore).toHaveBeenCalledWith(expect.objectContaining({ name: 'Mebel Plus' })))
    await screen.findByText(/Arizangiz ko'rib chiqilmoqda/)
  })

  it('does not submit an empty application', async () => {
    api.getMyStore.mockResolvedValue(null)
    renderPage()
    expect(await screen.findByRole('button', { name: 'Ariza yuborish' })).toBeDisabled()
  })

  it('tells a pending shop to wait and offers no upload', async () => {
    api.getMyStore.mockResolvedValue(store({ status: 'pending', is_active: false }))
    renderPage()
    await screen.findByText(/Arizangiz ko'rib chiqilmoqda\. Tasdiqlangach/)
    expect(screen.queryByRole('button', { name: /Yangi model/ })).toBeNull()
    expect(api.listMyModels).not.toHaveBeenCalled()
    expect(api.listMyWallpapers).not.toHaveBeenCalled()
  })

  it('shows why a shop was rejected and lets the seller send it again', async () => {
    api.getMyStore.mockResolvedValue(store({ status: 'rejected', is_active: false, moderation_note: "Telefon noto'g'ri" }))
    api.resubmitMyStore.mockResolvedValue(store({ status: 'pending', is_active: false }))
    renderPage()
    await screen.findByText(/Telefon noto'g'ri/)
    fireEvent.click(screen.getByRole('button', { name: /qayta yuborish/ }))
    await waitFor(() => expect(api.resubmitMyStore).toHaveBeenCalled())
  })

  it('lists an approved seller\'s models with their review status', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({
      total: 2, page: 1, per_page: 100,
      items: [model(), model({ id: 'm2', name_uz: 'Stol', status: 'pending', is_active: false }), ],
    })
    renderPage()
    await screen.findByText('Divan')
    expect(screen.getByText('Stol')).toBeInTheDocument()
    // the shop's own badge, and the approved model's
    expect(screen.getAllByText('Tasdiqlangan')).toHaveLength(2)
    expect(screen.getAllByText("Ko'rib chiqilmoqda").length).toBeGreaterThan(0)
  })

  it('shows the rejection reason on a rejected model, and offers hide only for approved ones', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({
      total: 2, page: 1, per_page: 100,
      items: [model({ status: 'rejected', is_active: false, moderation_note: 'Sifatsiz' }), model({ id: 'm2', name_uz: 'Stol' })],
    })
    renderPage()
    await screen.findByText(/Sabab: Sifatsiz/)
    expect(screen.getAllByLabelText(/Katalogdan yashirish/)).toHaveLength(1)
  })

  it('hides an approved model from the catalog', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 1, page: 1, per_page: 100, items: [model()] })
    api.updateMyModel.mockResolvedValue(model({ is_active: false }))
    renderPage()
    fireEvent.click(await screen.findByLabelText('Katalogdan yashirish'))
    await waitFor(() => expect(api.updateMyModel).toHaveBeenCalledWith('m1', { is_active: false }))
  })

  it('asks before deleting', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 1, page: 1, per_page: 100, items: [model()] })
    api.deleteMyModel.mockResolvedValue(undefined)
    renderPage()
    // Declined: the dialog closes and nothing is deleted.
    fireEvent.click(await screen.findByLabelText("O'chirish"))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Bekor qilish' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.deleteMyModel).not.toHaveBeenCalled()
    // Confirmed: only now does the delete go out.
    fireEvent.click(screen.getByLabelText("O'chirish"))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("Bu amalni qaytarib bo'lmaydi.")
    fireEvent.click(within(dialog).getByRole('button', { name: "O'chirish" }))
    await waitFor(() => expect(api.deleteMyModel).toHaveBeenCalledWith('m1'))
  })

  it('refuses a model file that is not a .glb before uploading', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 0, page: 1, per_page: 100, items: [] })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Yangi model/ }))
    const input = document.querySelector('input[type=file][accept=".glb"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'sofa.obj')] } })
    expect(await screen.findByRole('alert')).toHaveTextContent('.glb')
    expect(api.uploadMyModel).not.toHaveBeenCalled()
  })

  it("sends the model's front with the size it has once turned", async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 0, page: 1, per_page: 100, items: [] })
    api.uploadMyModel.mockResolvedValue(model({ status: 'pending', is_active: false }))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Yangi model/ }))
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Divan' } })
    const input = document.querySelector('input[type=file][accept=".glb"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'divan-side.glb')] } })
    expect(await screen.findByText('Old tomon: avtomatik aniqlandi (90°)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Yuklash' }))
    await waitFor(() => expect(api.uploadMyModel).toHaveBeenCalled())
    expect(api.uploadMyModel.mock.calls[0][0]).toMatchObject({ model_yaw: 90, footprint_w: 90, footprint_d: 210, height_cm: 85 })
  })
})


describe('furniture type on the upload dialog (2026-12-12)', () => {
  it('offers the furniture and door types, asks no room, and derives the room from the type', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 0, page: 1, per_page: 100, items: [] })
    api.uploadMyModel.mockResolvedValue(model({ status: 'pending', is_active: false }))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Yangi model/ }))
    expect(screen.queryByLabelText('Xona')).not.toBeInTheDocument()
    const type = screen.getByLabelText('Turi') as HTMLSelectElement
    expect(within(type).getAllByRole('option')).toHaveLength(16)
    fireEvent.change(type, { target: { value: 'oshxona' } })
    expect(within(type).getByRole('option', { name: 'Oshxona mebeli' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Garnitur' } })
    const input = document.querySelector('input[type=file][accept=".glb"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'g.glb')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Yuklash' }))
    await waitFor(() => expect(api.uploadMyModel).toHaveBeenCalled())
    expect(api.uploadMyModel.mock.calls[0][0]).toMatchObject({ category: 'oshxona', room_type: 'oshxona' })
  })
  it('changes placement by category and accepts independent seller measurements with decimal commas', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 0, items: [] })
    api.uploadMyModel.mockResolvedValue(model())
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Yangi model/ }))
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Kir yuvish mashinasi' } })
    const type = screen.getByLabelText('Turi')
    const placement = screen.getByLabelText('Xonada joylashuvi')
    fireEvent.change(placement, { target: { value: 'shift' } })
    for (const [value, expected] of [['parda', 'devor'], ['gilam', 'pol'], ['dekor', 'pol'], ['maishiy_texnika', 'pol']]) {
      fireEvent.change(type, { target: { value } })
      expect(placement).toHaveValue(expected)
    }
    const glb = new File(['data'], 'wash.GLB')
    Object.defineProperty(glb, 'size', { value: 50 * 1024 * 1024 })
    fireEvent.change(screen.getByLabelText('Tayyor GLB faylni tanlash'), { target: { files: [glb] } })
    const submit = screen.getByRole('button', { name: 'Yuklash' })
    const width = screen.getByLabelText('Eni')
    const depth = screen.getByLabelText('Chuqurligi')
    for (const value of ['0', '', '2000,01', '1.001', '1e2', '-60']) {
      fireEvent.change(width, { target: { value } })
      expect(submit).toBeDisabled()
    }
    fireEvent.change(width, { target: { value: '59,95' } })
    fireEvent.change(depth, { target: { value: '54.2' } })
    fireEvent.change(screen.getByLabelText('Balandligi'), { target: { value: '84' } })
    fireEvent.change(screen.getByLabelText('Old tomon'), { target: { value: '90' } })
    expect(width).toHaveValue('54.2')
    expect(depth).toHaveValue('59,95')
    fireEvent.change(screen.getByLabelText('Old tomon'), { target: { value: '180' } })
    fireEvent.click(submit)
    await waitFor(() => expect(api.uploadMyModel).toHaveBeenCalled())
    expect(api.uploadMyModel.mock.calls[0][0]).toMatchObject({
      category: 'maishiy_texnika', footprint_w: 59.95, footprint_d: 54.2, height_cm: 84, model_yaw: 180,
    })
    expect(api.createPhotoModel).not.toHaveBeenCalled()
  })

  it('invalidates a previous file and its measurements if the replacement exceeds 50 MB', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 0, items: [] })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Yangi model/ }))
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Parda' } })
    const picker = screen.getByLabelText('Tayyor GLB faylni tanlash')
    fireEvent.change(picker, { target: { files: [new File(['x'], 'a.glb')] } })
    expect(screen.getByLabelText('Eni')).toHaveValue('210')
    const big = new File(['x'], 'b.glb')
    Object.defineProperty(big, 'size', { value: 50 * 1024 * 1024 + 1 })
    fireEvent.change(picker, { target: { files: [big] } })
    expect(screen.getByRole('alert')).toHaveTextContent('50 MB')
    expect(screen.queryByLabelText('Eni')).toBeNull()
    expect(screen.getByRole('button', { name: 'Yuklash' })).toBeDisabled()
    expect(api.uploadMyModel).not.toHaveBeenCalled()
  })

  it('uploads a 3D door leaf for use on openings in any room', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 0, page: 1, per_page: 100, items: [] })
    api.uploadMyModel.mockResolvedValue(model({ status: 'pending', is_active: false }))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Yangi model/ }))
    expect(screen.queryByLabelText('Xona')).not.toBeInTheDocument()
    const type = screen.getByLabelText('Turi') as HTMLSelectElement
    expect(within(type).getAllByRole('option')).toHaveLength(16)
    fireEvent.change(type, { target: { value: 'eshik' } })
    expect(within(type).getByRole('option', { name: '3D eshiklar' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Eshik' } })
    const input = document.querySelector('input[type=file][accept=".glb"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'g.glb')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Yuklash' }))
    await waitFor(() => expect(api.uploadMyModel).toHaveBeenCalled())
    expect(api.uploadMyModel.mock.calls[0][0]).toMatchObject({ category: 'eshik', room_type: null, placement: 'devor' })
  })
})


describe('building the 3D model from a photo (inside the upload dialog)', () => {
  async function openDialog() {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 0, page: 1, per_page: 100, items: [] })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Yangi model/ }))
    return screen.findByLabelText('Rasmdan 3D model yaratish')
  }
  const photo = () => new File(['x'], 'sofa.jpg', { type: 'image/jpeg' })

  it('turns the photo into the model file, names the model after it and uses the photo as its picture', async () => {
    api.createPhotoModel.mockResolvedValue({ job_id: 'j1' })
    api.waitForRender.mockResolvedValue({ url: 'u', key: 'photo-models/u/m.glb', prompt: null })
    api.fetchPhotoModelGlb.mockResolvedValue(new Blob(['glb']))
    api.uploadMyModel.mockResolvedValue(model({ status: 'pending', is_active: false }))
    const input = await openDialog()

    fireEvent.change(input, { target: { files: [photo()] } })

    await waitFor(() => expect(screen.getByText('sofa.glb')).toBeInTheDocument())
    expect(api.waitForRender).toHaveBeenCalledWith('j1', expect.any(AbortSignal))
    expect(api.fetchPhotoModelGlb).toHaveBeenCalledWith('photo-models/u/m.glb')
    expect(screen.getByLabelText('Nomi')).toHaveValue('sofa')

    fireEvent.click(screen.getByRole('button', { name: 'Yuklash' }))
    await waitFor(() => expect(api.uploadMyModel).toHaveBeenCalled())
    const sent = api.uploadMyModel.mock.calls[0][0]
    expect(sent.file.name).toBe('sofa.glb')
    expect(sent.thumbnail.name).toBe('sofa.jpg')
  })

  it("stores the model's measured size with it, so the layout knows what is tall", async () => {
    api.createPhotoModel.mockResolvedValue({ job_id: 'j1' })
    api.waitForRender.mockResolvedValue({ url: 'u', key: 'photo-models/u/m.glb', prompt: null })
    api.fetchPhotoModelGlb.mockResolvedValue(new Blob(['glb']))
    api.uploadMyModel.mockResolvedValue(model({ status: 'pending', is_active: false }))
    const input = await openDialog()
    fireEvent.change(input, { target: { files: [photo()] } })
    await waitFor(() => expect(screen.getByText('sofa.glb')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Yuklash' }))
    await waitFor(() => expect(api.uploadMyModel).toHaveBeenCalled())
    expect(api.uploadMyModel.mock.calls[0][0]).toMatchObject({ footprint_w: 210, footprint_d: 90, height_cm: 85 })
  })

  it('keeps the name the seller already typed', async () => {
    api.createPhotoModel.mockResolvedValue({ job_id: 'j1' })
    api.waitForRender.mockResolvedValue({ url: 'u', key: 'k', prompt: null })
    api.fetchPhotoModelGlb.mockResolvedValue(new Blob(['glb']))
    const input = await openDialog()
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Uch o\'rinli divan' } })
    fireEvent.change(input, { target: { files: [photo()] } })
    await waitFor(() => expect(screen.getByText('sofa.glb')).toBeInTheDocument())
    expect(screen.getByLabelText('Nomi')).toHaveValue("Uch o'rinli divan")
  })

  it('shows progress, blocks submitting meanwhile, and says why when it fails', async () => {
    api.createPhotoModel.mockResolvedValue({ job_id: 'j1' })
    api.waitForRender.mockRejectedValue(new Error("Bugun AI so'rovlar limiti tugadi."))
    const input = await openDialog()
    fireEvent.change(input, { target: { files: [photo()] } })
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('limiti tugadi'))
    expect(screen.getByRole('button', { name: 'Yuklash' })).toBeDisabled()
  })

  it('refuses a photo over 20 MB without calling the server', async () => {
    const input = await openDialog()
    const big = photo()
    Object.defineProperty(big, 'size', { value: 21 * 1024 * 1024 })
    fireEvent.change(input, { target: { files: [big] } })
    expect(await screen.findByRole('alert')).toHaveTextContent('20 MB')
    expect(api.createPhotoModel).not.toHaveBeenCalled()
  })
})

describe('model styles', () => {
  it('sends the styles chosen in the upload dialog', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 0, page: 1, per_page: 100, items: [] })
    api.uploadMyModel.mockResolvedValue(model({ status: 'pending', is_active: false }))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Yangi model/ }))
    fireEvent.change(await screen.findByLabelText('Nomi'), { target: { value: 'Divan' } })
    const glb = document.querySelector('input[type=file][accept=".glb"]') as HTMLInputElement
    fireEvent.change(glb, { target: { files: [new File(['x'], 'divan.glb')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Hi-Tech' }))
    fireEvent.click(screen.getByRole('button', { name: 'Zamonaviy' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yuklash' }))
    await waitFor(() => expect(api.uploadMyModel).toHaveBeenCalled())
    expect(api.uploadMyModel.mock.calls[0][0].styles).toEqual(['hitech', 'zamonaviy'])
  })

  it('edits the styles of an existing model, prefilled from the model', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 1, page: 1, per_page: 100, items: [model({ styles: ['loft'] })] })
    api.updateMyModel.mockResolvedValue(model({ styles: ['loft', 'klassik'] }))
    renderPage()
    fireEvent.click(await screen.findByTitle('Tahrirlash'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Loft' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Klassik' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyModel).toHaveBeenCalled())
    expect(api.updateMyModel.mock.calls[0][1].styles).toEqual(['loft', 'klassik'])
  })

  it('an older model without styles opens with none chosen', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 1, page: 1, per_page: 100, items: [model()] })
    renderPage()
    fireEvent.click(await screen.findByTitle('Tahrirlash'))
    expect(await screen.findByText('Hamma uslubga mos')).toBeInTheDocument()
  })

  it('lists the wallpapers below the models, and the model dialog links to adding one', async () => {
    api.getMyStore.mockResolvedValue(store())
    api.listMyModels.mockResolvedValue({ total: 0, page: 1, per_page: 100, items: [] })
    api.listMyWallpapers.mockResolvedValue([{
      id: 'w1', name: 'Klassik gul', kind: 'oboy', store_id: 's1', store_name: null, price_uzs: 120000, description: null,
      width_cm: 106, height_cm: null, total_length_m: 10, url: 'u', content_type: 'image/jpeg', size_bytes: 1,
      created_at: '2026-11-15', status: 'pending', moderation_note: null,
    }])
    renderPage()
    expect(await screen.findByText('Klassik gul')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /Yangi model/ }))
    expect(await screen.findByText("Oboy qo'shmoqchimisiz?")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: "Oboy qo'shish" }))
    expect(await screen.findByText('Yangi oboy')).toBeInTheDocument()
    expect(screen.queryByText("Oboy qo'shmoqchimisiz?")).toBeNull()
  })
})
