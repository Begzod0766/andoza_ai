import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { ReactElement } from 'react'
import { act, render as rtlRender, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApiError } from '@/lib/api/client'
import i18n from '@/i18n'
import { RenderSheet } from './RenderSheet'
import { useRoomStore } from '@/store/roomStore'
import { asGuest, asRegistered, body403, inAppWithChannel, resetGuestMode } from '@/lib/__tests__/guestTestUtils'

// The sheet lives in the Studio, under the app's router (the guest gate navigates).
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter })

const createRender = vi.fn()
const createRelight = vi.fn()
const createUpscale = vi.fn()
const waitForRender = vi.fn()
const listRenders = vi.fn()
vi.mock('@/lib/api', () => ({
  createRender: (...a: unknown[]) => createRender(...a),
  createRelight: (...a: unknown[]) => createRelight(...a),
  createUpscale: (...a: unknown[]) => createUpscale(...a),
  waitForRender: (...a: unknown[]) => waitForRender(...a),
  listRenders: (...a: unknown[]) => listRenders(...a),
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  LIGHTING_MOODS: ['midday_light', 'golden_light', 'blue_hour_light', 'ambient_light', 'warm_lamps', 'dimmed_mood'],
}))

const panoramaJpeg = vi.fn()
vi.mock('@/lib/panoramaSnap', () => ({ panoramaJpeg: (...a: unknown[]) => panoramaJpeg(...a) }))
// The viewer needs WebGL; the sheet only needs to hand it the picture.
vi.mock('./PanoramaViewer', () => ({
  PanoramaViewer: ({ src }: { src: string }) => <div data-testid="pano-viewer" data-src={src} />,
}))

const FIRST = { url: 'https://s3/r.jpg', key: 'renders/u/a.jpg', prompt: null }
/** The 4K copy the sheet makes of the first render by itself. */
const BIG = { url: 'https://s3/big.jpg', key: 'renders/u/big.jpg', prompt: null }

const viewerSrc = () => screen.getByTestId('pano-viewer').getAttribute('data-src')

/** Its own button starts a render (a paid one): opening the sheet does not (mobile QA 2026-11-21, #365). */
const pressRender = () => fireEvent.click(screen.getByRole('button', { name: 'Render yaratish · 1 kredit' }))

/**
 * The 360 camera's button opens the sheet and its "Render" button starts the render.
 * The 4K copy follows on its own and replaces the first render in the
 * viewer, so "ready" means the 4K is showing.
 */
async function renderOnce(outcome = FIRST, roomId?: string) {
  panoramaJpeg.mockResolvedValue(new Blob(['pano']))
  createRender.mockResolvedValue({ job_id: 'j1' })
  createUpscale.mockResolvedValue({ job_id: 'ju' })
  waitForRender.mockResolvedValueOnce(outcome).mockResolvedValueOnce(BIG)
  render(<RenderSheet open onOpenChange={() => {}} roomId={roomId} />)
  pressRender()
  await waitFor(() => expect(viewerSrc()).toBe(BIG.url))
}

beforeEach(() => { createRender.mockReset(); createRelight.mockReset(); createUpscale.mockReset(); waitForRender.mockReset(); panoramaJpeg.mockReset(); listRenders.mockReset(); listRenders.mockResolvedValue([]) })

describe('RenderSheet', () => {
  it('previews a free camera still and only sends that still after confirmation', async () => {
    const still = new Blob(['frame'], { type: 'image/jpeg' })
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL
    URL.createObjectURL = () => 'blob:preview'
    URL.revokeObjectURL = vi.fn()
    try {
      createRender.mockResolvedValueOnce({ job_id: 'still' })
      waitForRender.mockResolvedValueOnce(FIRST)
      const sheet = render(<RenderSheet open still={still} onOpenChange={() => {}} />)
      expect(screen.getByAltText('3D')).toHaveAttribute('src','blob:preview')
      expect(createRender).not.toHaveBeenCalled()
      pressRender()
      await waitFor(() => expect(screen.getByRole('img', {name:'Fotorealistik render'})).toHaveAttribute('src', FIRST.url))
      expect(createRender.mock.calls[0][0]).toBe(still)
      expect(panoramaJpeg).not.toHaveBeenCalled()
      expect(createUpscale).not.toHaveBeenCalled()
      sheet.unmount()
    } finally {
      URL.createObjectURL = create
      URL.revokeObjectURL = revoke
    }
  })

  it('updates the open preview after the last piece disappears, keeping a handwritten prompt', () => {
    const { furniture, emptyMade } = useRoomStore.getState()
    useRoomStore.setState({ furniture: [{ id: 'f', furniture_id: 'model', name: 'Shkaf', x: 0, y: 0, rotation: 0 }], emptyMade: [] })
    const sheet = render(<RenderSheet open onOpenChange={() => {}} />)
    try {
      const preview = screen.getByTestId('render-prompt-preview')
      expect(preview).not.toHaveTextContent('empty room with no furniture')
      act(() => useRoomStore.setState({ emptyMade: ['model'] }))
      expect(preview).toHaveTextContent('empty room with no furniture')
      fireEvent.click(screen.getByText(i18n.t('render.tavsifni_tahrirlash')))
      const input = screen.getByRole('textbox')
      fireEvent.change(input, { target: { value: 'Mening tavsifim' } })
      act(() => useRoomStore.setState({ emptyMade: [] }))
      expect(input).toHaveValue('Mening tavsifim')
      expect(createRender).not.toHaveBeenCalled()
    } finally {
      sheet.unmount()
      useRoomStore.setState({ furniture, emptyMade })
    }
  })

  it('opening sends nothing: a render costs a credit, so only its button starts one (mobile QA 2026-11-21, #365)', async () => {
    panoramaJpeg.mockResolvedValue(new Blob(['pano']))
    render(<RenderSheet open onOpenChange={() => {}} />)
    await new Promise((r) => setTimeout(r, 20))
    expect(panoramaJpeg).not.toHaveBeenCalled()
    expect(createRender).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Render yaratish · 1 kredit' })).toBeEnabled()
  })

  // Tester item 7 (spec 2026-12-04, 7A): the sheet says what this is and what it costs.
  it('7A: names the photorealistic render and says a credit is spent only on the button', () => {
    render(<RenderSheet open onOpenChange={() => {}} />)
    expect(screen.getByText('Fotorealistik render')).toBeInTheDocument()
    expect(screen.getByText(/kredit sarflaydi/)).toBeInTheDocument()
  })

  it('keeps native 4K detail and lets the user inspect the actual input without buying another render', async () => {
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL
    URL.createObjectURL = () => 'blob:frozen'
    URL.revokeObjectURL = vi.fn()
    try {
      panoramaJpeg.mockResolvedValue(Object.assign(new Blob(['frame']), { captureWidth: 4000 }))
      createRender.mockResolvedValue({ job_id: 'native' })
      waitForRender.mockResolvedValueOnce(FIRST)
      const sheet = render(<RenderSheet open onOpenChange={() => {}} />)
      expect(screen.getByRole('checkbox')).toBeChecked()
      pressRender()
      await waitFor(() => expect(viewerSrc()).toBe(FIRST.url))
      fireEvent.click(await screen.findByRole('button', { name: 'Asl 3D kadr' }))
      expect(viewerSrc()).toBe('blob:frozen')
      expect(createUpscale).not.toHaveBeenCalled()
      expect(createRender).toHaveBeenCalledTimes(1)
      expect(JSON.parse(createRender.mock.calls[0][3])).toMatchObject({ preserveScene: true, version: 1 })
      sheet.unmount()
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:frozen')
    } finally {
      URL.createObjectURL = create
      URL.revokeObjectURL = revoke
    }
  })

  it('its button takes the panorama and renders it', async () => {
    await renderOnce()
    expect(panoramaJpeg).toHaveBeenCalledTimes(1)
    expect(createRender).toHaveBeenCalledTimes(1)
    expect(createRender.mock.calls[0][0]).toBeInstanceOf(Blob)
    expect(waitForRender).toHaveBeenCalledWith('j1', expect.any(AbortSignal))
  })

  it('sends the room id so the picture is saved against it', async () => {
    await renderOnce(FIRST, 'room-7')
    expect(createRender).toHaveBeenCalledWith(expect.any(Blob), expect.any(String), 'room-7', expect.stringContaining('"preserveScene":true'))
  })

  it('lists the saved renders of the room and shows one when tapped', async () => {
    const row = (id: string, kind: string, url: string, key: string) => ({
      id, kind, url, key, lighting: null, prompt: null, panorama: true, parent_key: null, room_id: 'room-7',
      created_at: '2026-10-01T10:00:00Z',
    })
    listRenders.mockResolvedValue([row('1', 'upscale', 'https://s3/old4k.jpg', 'renders/u/old4k.jpg'), row('2', 'render', 'https://s3/old.jpg', 'renders/u/old.jpg')])
    await renderOnce(FIRST, 'room-7')
    expect(listRenders).toHaveBeenCalledWith('room-7')
    const thumbs = await screen.findAllByRole('button', { name: /Saqlangan renderlar:/ })
    expect(thumbs).toHaveLength(2)

    fireEvent.click(thumbs[1])

    expect(viewerSrc()).toBe('https://s3/old.jpg')
  })

  // Review 2026-12-21, 09-b: the AI picture is not the exact 3D — it says so, under the picture
  // and beside the saved renders; nothing before a render is made.
  it('marks the AI render and the saved renders «Taxminiy vizualizatsiya»', async () => {
    listRenders.mockResolvedValue([{
      id: '1', kind: 'render', url: 'https://s3/old.jpg', key: 'renders/u/old.jpg', lighting: null, prompt: null,
      panorama: true, parent_key: null, room_id: 'room-7', created_at: '2026-10-01T10:00:00Z',
    }])
    await renderOnce(FIRST, 'room-7')
    await screen.findAllByRole('button', { name: /Saqlangan renderlar:/ })
    expect(screen.getAllByText('Taxminiy vizualizatsiya')).toHaveLength(2)
    expect(screen.getByText(/oboy rangi va naqshi aynan bir xil chiqmasligi mumkin/)).toBeInTheDocument()
  })

  it('says nothing about an estimate before there is a render', () => {
    listRenders.mockResolvedValue([])
    render(<RenderSheet open onOpenChange={() => {}} />)
    expect(screen.queryByText('Taxminiy vizualizatsiya')).toBeNull()
  })

  describe('the gallery', () => {
    const row = (id: string, url: string) => ({
      id, kind: 'upscale', url, key: `renders/u/${id}.jpg`, lighting: null, prompt: null, panorama: true,
      parent_key: null, room_id: 'room-7', created_at: '2026-10-01T10:00:00Z',
    })

    it('groups quality copies, lets users switch back and keeps relights separate', async () => {
      const base = { ...row('first', 'https://s3/base.jpg'), kind: 'render' as const }
      const best = { ...row('4k', 'https://s3/4k.jpg'), kind: 'upscale' as const, parent_key: base.key }
      const warm = { ...row('warm', 'https://s3/warm.jpg'), kind: 'relight' as const, parent_key: base.key, lighting: 'warm_lamps' }
      const older = { ...row('old', 'https://s3/old.jpg'), kind: 'render' as const }
      listRenders.mockResolvedValue([best, base, warm, older])
      render(<RenderSheet open mode="gallery" roomId="room-7" onOpenChange={() => {}} />)
      await waitFor(() => expect(viewerSrc()).toBe(best.url))
      const cards = () => screen.getAllByRole('button', { name: /Saqlangan renderlar:/ })
      expect(cards()).toHaveLength(2)
      fireEvent.click(screen.getByRole('button', {name:'Barchasi'}))
      expect(cards()).toHaveLength(3)
      fireEvent.click(screen.getByRole('button', { name: 'Oddiy' }))
      expect(viewerSrc()).toBe(base.url)
      fireEvent.click(screen.getByRole('button', { name: '4K' }))
      expect(viewerSrc()).toBe(best.url)
      fireEvent.click(cards()[2])
      expect(viewerSrc()).toBe(older.url)
      fireEvent.click(screen.getByRole('button', { name: 'Yig‘ish' }))
      expect(cards()[1]).toHaveAttribute('aria-pressed', 'true')
      expect(createRender).not.toHaveBeenCalled()
      expect(createUpscale).not.toHaveBeenCalled()
    })

    it('opens on the newest saved picture and renders nothing', async () => {
      listRenders.mockResolvedValue([row('new', 'https://s3/new.jpg'), row('old', 'https://s3/old.jpg')])
      render(<RenderSheet open onOpenChange={() => {}} roomId="room-7" mode="gallery" />)

      await waitFor(() => expect(viewerSrc()).toBe('https://s3/new.jpg'))
      expect(panoramaJpeg).not.toHaveBeenCalled()
      expect(createRender).not.toHaveBeenCalled()
      expect(createUpscale).not.toHaveBeenCalled()
    })

    it('renders again only from its button, and not without the 360 camera', async () => {
      listRenders.mockResolvedValue([row('new', 'https://s3/new.jpg')])
      render(<RenderSheet open onOpenChange={() => {}} roomId="room-7" mode="gallery" canRender={false} />)
      await waitFor(() => expect(viewerSrc()).toBe('https://s3/new.jpg'))

      expect(screen.queryByRole('button', { name: 'Yangi render' })).not.toBeInTheDocument()
      expect(screen.queryByText(/360 kamerani tanlang/)).not.toBeInTheDocument()
    })

    // QA 2026-11-05 re-check R4: "My renders (3)" opened on "The result will
    // appear here". The sheet stays mounted between openings, and the gallery
    // only jumped to the newest picture when the sheet was still "idle" — so
    // anything left over from an earlier opening (a failed render) kept the
    // frame on that instead of the saved pictures.
    it('opens on the newest picture even after an earlier render failed', async () => {
      panoramaJpeg.mockResolvedValue(null)
      listRenders.mockResolvedValue([row('new', 'https://s3/new.jpg')])
      const { rerender } = render(<RenderSheet open onOpenChange={() => {}} roomId="room-7" />)
      pressRender()
      await screen.findByRole('alert')

      rerender(<RenderSheet open={false} onOpenChange={() => {}} roomId="room-7" />)
      rerender(<RenderSheet open onOpenChange={() => {}} roomId="room-7" mode="gallery" canRender={false} />)

      await waitFor(() => expect(viewerSrc()).toBe('https://s3/new.jpg'))
      expect(screen.queryByRole('alert')).toBeNull()
    })

    // The page already holds the list (it is where the count on the button
    // comes from), so the gallery does not wait on a second round trip — on a
    // phone that wait was the empty frame.
    it('shows the pictures the page already has at once, before its own list arrives', () => {
      listRenders.mockReturnValue(new Promise(() => {}))
      render(
        <RenderSheet open onOpenChange={() => {}} roomId="room-7" mode="gallery" canRender={false}
          initialSaved={[row('new', 'https://s3/new.jpg'), row('old', 'https://s3/old.jpg')]} />,
      )
      expect(viewerSrc()).toBe('https://s3/new.jpg')
      expect(screen.getAllByRole('button', { name: /Saqlangan renderlar:/ })).toHaveLength(2)
      expect(screen.queryByText("Natija shu yerda ko'rinadi")).toBeNull()
    })
  })

  it('does nothing while closed', () => {
    render(<RenderSheet open={false} onOpenChange={() => {}} />)
    expect(panoramaJpeg).not.toHaveBeenCalled()
    expect(createRender).not.toHaveBeenCalled()
  })

  it('has no flat / 360 choice any more — it is always a panorama', async () => {
    await renderOnce()
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('shows the reason when the render is refused', async () => {
    panoramaJpeg.mockResolvedValue(new Blob(['pano']))
    createRender.mockRejectedValue(new Error("Bugun AI so'rovlar limiti tugadi."))
    render(<RenderSheet open onOpenChange={() => {}} />)
    pressRender()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('limiti tugadi'))
  })

  it('says so when the panorama cannot be taken, and does not call the server', async () => {
    panoramaJpeg.mockResolvedValue(null)
    render(<RenderSheet open onOpenChange={() => {}} />)
    pressRender()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Panoramani olib bo'))
    expect(createRender).not.toHaveBeenCalled()
  })

  it('renders again from the button once it has finished', async () => {
    await renderOnce()
    waitForRender
      .mockResolvedValueOnce({ url: 'https://s3/r2.jpg', key: 'renders/u/a2.jpg', prompt: null })
      .mockResolvedValueOnce({ url: 'https://s3/big2.jpg', key: 'renders/u/big2.jpg', prompt: null })
    fireEvent.click(screen.getByRole('button', { name: /Yana render/ }))
    await waitFor(() => expect(viewerSrc()).toBe('https://s3/big2.jpg'))
    expect(createRender).toHaveBeenCalledTimes(2)
  })

  describe('the description', () => {
    it('is folded away until asked for, so the panorama gets the room', async () => {
      await renderOnce()
      expect(screen.queryByRole('textbox')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: /Tavsifni tahrirlash/ }))
      expect(screen.getByRole('textbox')).toBeInTheDocument()
    })

    // Render quality spec 2026-12-12, part 1: the prompt is written from the scene, shown and sent.
    it('is written from the room, shown filled in and marked as automatic, and is what is sent', async () => {
      useRoomStore.setState({ furniture: [{ id: 'a', furniture_id: 'c1', x: 0, y: 0, rotation: 0 }], catalogFurniture: [{ id: 'c1', name_uz: 'Divan 1', category: 'divan', placement: 'pol' } as never], lights: [] })
      await renderOnce()
      const sent = createRender.mock.calls[0][1] as string
      expect(sent).toMatch(/^photorealistic interior of a /)
      expect(sent).toContain('one straight sofa')
      expect(sent).toContain('no added lights')
      expect(screen.getByTestId('render-prompt-preview')).toHaveTextContent('one straight sofa')
      fireEvent.click(screen.getByRole('button', { name: /Tavsifni tahrirlash/ }))
      expect(screen.getByRole('textbox')).toHaveValue(sent)
      expect(screen.getByText(/Avtomatik tavsif/)).toBeInTheDocument()
    })

    it("the user's own words are sent as they are", async () => {
      panoramaJpeg.mockResolvedValue(new Blob(['pano']))
      createRender.mockResolvedValue({ job_id: 'j1' })
      createUpscale.mockResolvedValue({ job_id: 'ju' })
      waitForRender.mockResolvedValueOnce(FIRST).mockResolvedValueOnce(BIG)
      render(<RenderSheet open onOpenChange={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: /Tavsifni tahrirlash/ }))
      fireEvent.change(screen.getByRole('textbox'), { target: { value: '  my own words, CURVED sofa ' } })
      pressRender()
      await waitFor(() => expect(createRender).toHaveBeenCalled())
      expect(createRender.mock.calls[0][1]).toBe('  my own words, CURVED sofa ')
    })
  })

  describe('an empty room', () => {
    it('warns that the render will be an empty room, and still renders', async () => {
      useRoomStore.setState({ furniture: [], lights: [] })
      render(<RenderSheet open onOpenChange={() => {}} />)
      expect(await screen.findByText("Xonada mebel yo'q — render bo'sh xona bo'lib chiqadi.")).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Render yaratish · 1 kredit' })).toBeEnabled()
    })

    it('says nothing when the room has furniture', async () => {
      useRoomStore.setState({ furniture: [{ id: 'a', furniture_id: 'c1', x: 0, y: 0, rotation: 0 }], catalogFurniture: [{ id: 'c1', name_uz: 'Divan 1', category: 'divan', placement: 'pol' } as never] })
      render(<RenderSheet open onOpenChange={() => {}} />)
      await new Promise((r) => setTimeout(r, 10))
      expect(screen.queryByText(/Xonada mebel yo'q/)).toBeNull()
    })
  })

  it('offers lighting only once there is a render', async () => {
    panoramaJpeg.mockResolvedValue(new Blob(['x']))
    createRender.mockResolvedValue({ job_id: 'j1' })
    waitForRender.mockReturnValue(new Promise(() => {}))
    render(<RenderSheet open onOpenChange={() => {}} />)
    pressRender()
    await screen.findByRole('status')
    expect(screen.queryByRole('button', { name: 'Iliq chiroqlar' })).toBeNull()
  })

  it('relights from the shown render, adds the result as a version and can step back', async () => {
    await renderOnce()
    createRelight.mockResolvedValue({ job_id: 'j2' })
    waitForRender.mockResolvedValueOnce({ url: 'https://s3/lit.jpg', key: 'renders/u/b.jpg', prompt: null })

    fireEvent.click(screen.getByRole('button', { name: 'Iliq chiroqlar' }))

    // a relit panorama is still a panorama
    await waitFor(() => expect(viewerSrc()).toBe('https://s3/lit.jpg'))
    // it is relit from the picture on show — the 4K copy
    expect(createRelight).toHaveBeenCalledWith(BIG.key, 'warm_lamps')
    expect(screen.getAllByRole('tab')).toHaveLength(3)

    fireEvent.click(screen.getByRole('tab', { name: /Asl/ }))
    expect(viewerSrc()).toBe('https://s3/r.jpg')
  })

  it('a room with no window offers no sun moods (prod 2026-12-21: sun patches in a windowless room)', async () => {
    const before = useRoomStore.getState().geometry
    try {
      useRoomStore.setState({ geometry: { ...before, walls: before.walls.map((w) => ({ ...w, elements: [] })) } })
      await renderOnce()
      expect(screen.queryByRole('button', { name: 'Quyosh botishi' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Iliq chiroqlar' })).toBeTruthy()

      useRoomStore.setState({ geometry: { ...before, walls: before.walls.map((w, i) => ({ ...w, elements: i === 0 ? [{ id: 'w', type: 'deraza', width: 1200, height: 1400, sill_height: 900, position: 900 } as never] : [] })) } })
      expect(await screen.findByRole('button', { name: 'Quyosh botishi' })).toBeTruthy()
    } finally {
      useRoomStore.setState({ geometry: before })
    }
  })

  it('keeps the render and shows the reason when a relight fails', async () => {
    await renderOnce()
    createRelight.mockRejectedValue(new Error("Bugun AI so'rovlar limiti tugadi."))

    fireEvent.click(screen.getByRole('button', { name: 'Iliq chiroqlar' }))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('limiti tugadi'))
    expect(viewerSrc()).toBe(BIG.url)
  })

  describe('4K', () => {
    it('is made on its own right after the first render and takes its place in the viewer', async () => {
      await renderOnce()
      expect(createUpscale).toHaveBeenCalledTimes(1)
      expect(createUpscale).toHaveBeenCalledWith(FIRST.key)
      expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Asl'), expect.stringContaining('4K')]))
    })

    it('is not offered again on the 4K copy', async () => {
      await renderOnce()
      expect(screen.getByRole('button', { name: '4K ✓' })).toBeDisabled()
      expect(createUpscale).toHaveBeenCalledTimes(1)
    })

    it('says why it failed, keeping the first render in the viewer', async () => {
      panoramaJpeg.mockResolvedValue(new Blob(['pano']))
      createRender.mockResolvedValue({ job_id: 'j1' })
      createUpscale.mockRejectedValue(new Error("Bugun AI so'rovlar limiti tugadi."))
      waitForRender.mockResolvedValueOnce(FIRST)
      render(<RenderSheet open onOpenChange={() => {}} />)
      pressRender()
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('limiti tugadi'))
      expect(viewerSrc()).toBe(FIRST.url)
      // and the chip is there to try again by hand
      expect(screen.getByRole('button', { name: '4K ga oshirish' })).toBeEnabled()
    })

    it('can be made by hand for a relit picture, which is not 4K', async () => {
      await renderOnce()
      createRelight.mockResolvedValue({ job_id: 'j2' })
      waitForRender.mockResolvedValueOnce({ url: 'https://s3/lit.jpg', key: 'renders/u/b.jpg', prompt: null })
      fireEvent.click(screen.getByRole('button', { name: 'Iliq chiroqlar' }))
      await waitFor(() => expect(viewerSrc()).toBe('https://s3/lit.jpg'))

      waitForRender.mockResolvedValueOnce({ url: 'https://s3/lit4k.jpg', key: 'renders/u/b4k.jpg', prompt: null })
      fireEvent.click(screen.getByRole('button', { name: '4K ga oshirish' }))

      await waitFor(() => expect(viewerSrc()).toBe('https://s3/lit4k.jpg'))
      expect(createUpscale).toHaveBeenLastCalledWith('renders/u/b.jpg')
      expect(screen.getByRole('button', { name: '4K ✓' })).toBeDisabled()
    })
  })
})

describe('RenderSheet in guest mode', () => {
  afterEach(resetGuestMode)

  it('guest: render asks for registration and sends nothing', async () => {
    const post = inAppWithChannel()
    asGuest()
    panoramaJpeg.mockResolvedValue(new Blob(['pano']))
    const onOpenChange = vi.fn()
    render(<RenderSheet open onOpenChange={onOpenChange} roomId="room-7" />)
    pressRender()
    await waitFor(() => expect(post).toHaveBeenCalledWith('{"feature":"render"}'))
    expect(createRender).not.toHaveBeenCalled()
    expect(panoramaJpeg).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('late 403 opens the prompt instead of the error text', async () => {
    const post = inAppWithChannel()
    asRegistered()
    panoramaJpeg.mockResolvedValue(new Blob(['pano']))
    createRender.mockRejectedValue(new ApiError(body403('render'), 403))
    const onOpenChange = vi.fn()
    render(<RenderSheet open onOpenChange={onOpenChange} roomId="room-7" />)
    pressRender()
    await waitFor(() => expect(post).toHaveBeenCalledWith('{"feature":"render"}'))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    // back to idle: no spinner, no error, the empty frame
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(i18n.t('render.natija_joyi'))).toBeInTheDocument()
    expect(screen.queryByText(/registration_required/)).toBeNull()
  })

  /** A saved first render (not yet 4K) shown from the gallery: relight and 4K are both on offer. */
  async function guestWithSavedRender() {
    listRenders.mockResolvedValue([{
      id: '1', kind: 'render', url: 'https://s3/old.jpg', key: 'renders/u/old.jpg', lighting: null, prompt: null,
      panorama: true, parent_key: null, room_id: 'room-7', created_at: '2026-10-01T10:00:00Z',
    }])
    const post = inAppWithChannel()
    asGuest()
    render(<RenderSheet open onOpenChange={() => {}} roomId="room-7" mode="gallery" />)
    await waitFor(() => expect(viewerSrc()).toBe('https://s3/old.jpg'))
    return post
  }

  it('guest: relight asks for registration and sends nothing', async () => {
    const post = await guestWithSavedRender()
    fireEvent.click(screen.getByRole('button', { name: 'Iliq chiroqlar' }))
    expect(post).toHaveBeenCalledWith('{"feature":"render"}')
    expect(createRelight).not.toHaveBeenCalled()
  })

  it('guest: 4K asks for registration and sends nothing', async () => {
    const post = await guestWithSavedRender()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('render.to4k') }))
    expect(post).toHaveBeenCalledWith('{"feature":"render"}')
    expect(createUpscale).not.toHaveBeenCalled()
  })

  it('registered user unchanged', async () => {
    const post = inAppWithChannel()
    asRegistered()
    await renderOnce(FIRST, 'room-7')
    expect(createRender).toHaveBeenCalledTimes(1)
    expect(post).not.toHaveBeenCalled()
  })
})
