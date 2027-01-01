import { noteOwnRoomWrite, roomCopyStamp } from '@/lib/roomCopyStamp'
import * as React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import WizardPage from './WizardPage'
import { useRoomStore } from '@/store/roomStore'
import { applyLanguage } from '@/i18n'
import ru from '@/i18n/locales/ru.json'
import uz from '@/i18n/locales/uz.json'

const UZ_ROOM_TYPES = uz.rooms.type

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('@/lib/api', () => ({
  createApartment: vi.fn().mockResolvedValue({ id: 'apt-1', name: 'Test', total_area: 20, address: null, created_at: '' }),
  createRoom: vi.fn().mockResolvedValue({
    id: 'room-1',
    apartment_id: 'apt-1',
    name: 'Xona',
    room_type: 'mehmonxona',
    area: 12,
    ceiling_height: 2.7,
    width: 3,
    length: 4,
    num_doors: 0,
    num_windows: 0,
    has_balcony: false,
    renovation_level: 'orta',
    design_state: {},
    updated_at: 'creation',
    created_at: '',
  }),
  // Tells the room's stamp of its own write, as the real one does.
  updateRoom: vi.fn(async (id: string) => { noteOwnRoomWrite(id, 'dimensions'); return { id, updated_at: 'dimensions' } }),
  // The wizard opens a server-side draft on mount and autosaves into it.
  createDraftRoom: vi.fn().mockResolvedValue({ id: 'draft-1', state: {}, created_at: '', updated_at: '' }),
  getDraftRoom: vi.fn().mockResolvedValue({ id: 'draft-1', state: {}, created_at: '', updated_at: '' }),
  updateDraftRoom: vi.fn().mockResolvedValue({ id: 'draft-1', state: {}, created_at: '', updated_at: '' }),
  deleteDraftRoom: vi.fn().mockResolvedValue(undefined),
}))

// framer-motion: render children immediately without animations
vi.mock('framer-motion', async () => {
  const actual = await vi.importActual<typeof import('framer-motion')>('framer-motion')
  // A real motion.* component renders a MotionValue child as its current
  // value; a plain DOM tag throws "Objects are not valid as a React child"
  // instead (MetricCard's count-up passes one). Unwrap before rendering.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const unwrap = (child: any) =>
    child && typeof child === 'object' && typeof child.get === 'function'
      ? String(child.get())
      : child
  return {
    ...actual,
    // One component per tag, kept: a fresh function on every `motion.div`
    // access would be a new component type each render, and React would
    // remount the step (losing what was typed into it) on every state change.
    motion: new Proxy({} as Record<string, unknown>, {
      get: (cache, tag: string) =>
        (cache[tag] ??=
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ({ children, ...props }: any) => {
            return React.createElement(
              tag,
              props,
              Array.isArray(children) ? children.map(unwrap) : unwrap(children),
            )
          }),
    }),
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  }
})

// ─── Helpers ──────────────────────────────────────────────────────────────────

function renderWizard() {
  return render(
    <MemoryRouter>
      <WizardPage />
    </MemoryRouter>,
  )
}

// Reset store before each test
beforeEach(() => {
  useRoomStore.setState({
    roomId: null,
    apartmentId: null,
    // draftId is persisted, so a draft opened by an earlier test would make
    // the wizard resume that draft on mount and bounce back to step 0.
    draftId: null,
    name: 'Xona',
    ceilingHeight: 2700,
    geometry: {
      walls: [
        { id: 'A', length: 4000, elements: [] },
        { id: 'B', length: 3000, elements: [] },
        { id: 'C', length: 4000, elements: [] },
        { id: 'D', length: 3000, elements: [] },
      ],
    },
    surfaces: {},
    furniture: [],
    isDirty: false,
  } as Parameters<typeof useRoomStore.setState>[0])
})

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('WizardPage – Step 0', () => {
  it('renders ceiling height presets', () => {
    renderWizard()
    expect(screen.getByText('Shiftning balandligi?')).toBeTruthy()
    expect(screen.getByText('2.5 m')).toBeTruthy()
    expect(screen.getByText('2.7 m')).toBeTruthy()
    expect(screen.getByText('3.0 m')).toBeTruthy()
    expect(screen.getByText('3.2 m')).toBeTruthy()
  })

  it('selecting 2.7m chip sets ceilingHeight in store and advances', async () => {
    renderWizard()
    const chip = screen.getByText('2.7 m')
    fireEvent.click(chip)

    const state = useRoomStore.getState()
    expect(state.ceilingHeight).toBe(2700)

    // Should advance to step 1 (wall A). The wall label also appears inside
    // the elevation preview's SVG, so match the step heading specifically.
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'A devor' })).toBeTruthy()
    })
  })

  it('selecting 3.0m chip sets ceilingHeight to 3000', async () => {
    renderWizard()
    const chip = screen.getByText('3.0 m')
    fireEvent.click(chip)

    expect(useRoomStore.getState().ceilingHeight).toBe(3000)
  })
})

describe('WizardPage – draft on open', () => {
  it('opens one draft even when the mount effect runs twice', async () => {
    // StrictMode runs effects twice; each run used to create a draft, leaving
    // an orphan row behind on every visit.
    const api = await import('@/lib/api')
    const createDraftRoom = vi.mocked(api.createDraftRoom)
    createDraftRoom.mockClear()
    render(
      <React.StrictMode>
        <MemoryRouter>
          <WizardPage />
        </MemoryRouter>
      </React.StrictMode>,
    )
    await waitFor(() => expect(useRoomStore.getState().draftId).toBe('draft-1'))
    expect(createDraftRoom).toHaveBeenCalledTimes(1)
  })
})

describe('WizardPage – Step 0, typed height', () => {
  it('will not go on with a height outside 2–4 m', async () => {
    // 99 used to be ignored without a word: "Keyingi" went on and the room
    // kept the previous height.
    renderWizard()
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '99' } })
    expect(screen.getByText("2.0 dan 4.0 m oralig'ida bo'lishi kerak")).toBeTruthy()
    const next = screen.getByText('Keyingi').closest('button') as HTMLButtonElement
    expect(next.disabled).toBe(true)

    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3.1' } })
    expect(next.disabled).toBe(false)
    expect(useRoomStore.getState().ceilingHeight).toBe(3100)
  })
})

describe('WizardPage – Step 0, after another room (710-5)', () => {
  const box = () => screen.getByRole<HTMLInputElement>('spinbutton')
  const next = () => screen.getByText('Keyingi').closest('button') as HTMLButtonElement

  it('the exact value is the new room\'s, not the last room\'s', async () => {
    useRoomStore.setState({ ceilingHeight: 3100 })
    renderWizard()
    await waitFor(() => expect(useRoomStore.getState().ceilingHeight).toBe(2700))
    expect(box().value).toBe('2.70')
  })

  it('what is typed stays as typed, and is the height shown on the way back', async () => {
    renderWizard()
    for (const typed of ['3', '3.1']) {
      fireEvent.change(box(), { target: { value: typed } })
      expect(parseFloat(box().value)).toBe(parseFloat(typed))
    }
    fireEvent.click(next())
    await waitFor(() => screen.getByRole('heading', { name: 'A devor' }))
    fireEvent.click(screen.getByText('Ortga'))
    await waitFor(() => screen.getByText('Shiftning balandligi?'))
    expect([box().value, useRoomStore.getState().ceilingHeight]).toEqual(['3.10', 3100])
  })

  it('a height that cannot be used is gone with the room it was typed for', async () => {
    renderWizard()
    await waitFor(() => expect(useRoomStore.getState().draftId).toBe('draft-1'))
    fireEvent.change(box(), { target: { value: '3.1' } })
    fireEvent.change(box(), { target: { value: '99' } })
    expect(next().disabled).toBe(true)
    act(() => useRoomStore.getState().setCeilingHeight(2700)) // begun anew
    expect([box().value, next().disabled]).toEqual(['2.70', false])
  })

  it('a scanned ceiling higher than the box takes does not hold the room up', async () => {
    useRoomStore.setState({ ceilingHeight: 4400 })
    renderAt('/wizard?from=scan')
    await waitFor(() => expect(useRoomStore.getState().draftId).toBe('draft-1'))
    expect([box().value, next().disabled]).toEqual(['4.40', false])
  })
})

describe('WizardPage – the sizes of a door or a window', () => {
  const size = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
  const type = (label: string, value: string) => fireEvent.change(size(label), { target: { value } })
  const add = () => screen.getByText("Qo'shish") as HTMLButtonElement
  const elements = () => useRoomStore.getState().geometry.walls[0].elements
  beforeEach(async () => {
    renderWizard()
    await waitFor(() => expect(useRoomStore.getState().draftId).toBe('draft-1'))
    fireEvent.click(screen.getByText('Keyingi'))
    fireEvent.click(await screen.findByText(/Eshik \/ Deraza qo'shish/))
    await waitFor(add)
  })

  it.each([
    ['Kenglik (m)', '90', 'Kenglik (m): 0.3 dan 5.0 gacha'],
    ['Balandlik (m)', '205', 'Balandlik (m): 0.3 dan 3.5 gacha'],
    ['Osti (m)', '90', 'Osti (m): 0.0 dan 6.0 gacha'],
    ['Kenglik (m)', '', 'Kenglik (m): 0.3 dan 5.0 gacha'],
  ])('%s of "%s" is not taken: it is said, and nothing is added', (label, value, said) => {
    type(label, value)
    expect(screen.getByText(new RegExp(said.replace(/[().]/g, '\\$&')))).toBeTruthy()
    expect([add().disabled, size(label).getAttribute('aria-invalid')]).toEqual([true, 'true'])
    fireEvent.click(add())
    expect(elements()).toEqual([])
  })

  it('0.9 can be typed from its first digit on, and is added', () => {
    for (const value of ['0', '0.', '0.9']) {
      type('Kenglik (m)', value)
      expect(Number(size('Kenglik (m)').value)).toBe(Number(value))
    }
    fireEvent.click(add())
    expect(elements()).toMatchObject([{ type: 'eshik', width: 900, height: 2050, sill_height: 0 }])
  })

  it('more than the wall can hold is not added: the server refuses the room for it', () => {
    act(() => useRoomStore.getState().setWallLength('A', 1000)) // 2.7 m² in all
    fireEvent.click(add())
    expect(elements()).toHaveLength(1)
    fireEvent.click(screen.getByText(/Eshik \/ Deraza qo'shish/))
    expect(screen.getByText("Devorga sig'maydi: devor 1.0 × 2.7 m")).toBeTruthy()
    expect(add().disabled).toBe(true)
    type('Kenglik (m)', '0.3')
    expect(add().disabled).toBe(false)
  })
})

describe('WizardPage – Step 1 (Wall A)', () => {
  it('advancing to step 1 shows wall A inputs', async () => {
    renderWizard()
    // Click Keyingi button
    const nextBtn = screen.getByText('Keyingi')
    fireEvent.click(nextBtn)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'A devor' })).toBeTruthy()
    })
  })

  it('shows add element button on wall step', async () => {
    renderWizard()
    fireEvent.click(screen.getByText('Keyingi'))

    await waitFor(() => {
      expect(screen.getByText(/Eshik \/ Deraza qo'shish/)).toBeTruthy()
    })
  })

  it('adding an element shows chip', async () => {
    renderWizard()
    // Advance to wall A step
    fireEvent.click(screen.getByText('Keyingi'))

    await waitFor(() => screen.getByText(/Eshik \/ Deraza qo'shish/))

    // Open bottom sheet
    fireEvent.click(screen.getByText(/Eshik \/ Deraza qo'shish/))

    // Wait for sheet and click Qo'shish
    await waitFor(() => screen.getByText("Qo'shish"))
    fireEvent.click(screen.getByText("Qo'shish"))

    // Chip should appear. Match its dimensions too, so the "Eshik / Deraza
    // qo'shish" button that is still on screen does not also match.
    await waitFor(() => {
      expect(screen.getByText(/Eshik \d/)).toBeTruthy()
    })

    // Verify store updated
    const { geometry } = useRoomStore.getState()
    const wallA = geometry.walls.find((w) => w.id === 'A')
    expect(wallA?.elements.length).toBe(1)
    expect(wallA?.elements[0].type).toBe('eshik')
  })

  it('removing chip removes element from store', async () => {
    renderWizard()
    fireEvent.click(screen.getByText('Keyingi'))

    await waitFor(() => screen.getByText(/Eshik \/ Deraza qo'shish/))
    fireEvent.click(screen.getByText(/Eshik \/ Deraza qo'shish/))
    await waitFor(() => screen.getByText("Qo'shish"))
    fireEvent.click(screen.getByText("Qo'shish"))

    await waitFor(() => screen.getByLabelText("O'chirish"))

    // Remove element
    fireEvent.click(screen.getByLabelText("O'chirish"))

    await waitFor(() => {
      const { geometry } = useRoomStore.getState()
      const wallA = geometry.walls.find((w) => w.id === 'A')
      expect(wallA?.elements.length).toBe(0)
    })
  })
})

describe('WizardPage – Step 5 (Results)', () => {
  it('step 5 shows metric cards', async () => {
    renderWizard()

    // Navigate through all 5 "Keyingi" clicks (step 0 → 5)
    for (let i = 0; i < 5; i++) {
      await waitFor(() => screen.getByText('Keyingi'))
      fireEvent.click(screen.getByText('Keyingi'))
    }

    await waitFor(() => {
      expect(screen.getByText("O'lchamlar saqlandi")).toBeTruthy()
    })

    expect(screen.getByText('Pol maydoni')).toBeTruthy()
    expect(screen.getByText('Devor maydoni (netto)')).toBeTruthy()
    expect(screen.getByText('Perimetr')).toBeTruthy()
    expect(screen.getByText('Eshik/derazalar')).toBeTruthy()
  })

  it('wizard creates the room with the picked type', async () => {
    const { createRoom } = await import('@/lib/api')
    vi.mocked(createRoom).mockClear()
    renderWizard()
    fireEvent.change(screen.getByLabelText('Xona turi'), { target: { value: 'yotoqxona' } })
    for (let i = 0; i < 5; i++) {
      await waitFor(() => screen.getByText('Keyingi'))
      fireEvent.click(screen.getByText('Keyingi'))
    }
    await waitFor(() => expect(createRoom).toHaveBeenCalled())
    expect(vi.mocked(createRoom).mock.calls[0][1]).toMatchObject({ room_type: 'yotoqxona' })
  })

  it('a room of a picked type is named by it, not "Xona" (kitchen QA 2026-11-18 K10)', async () => {
    const { createRoom } = await import('@/lib/api')
    vi.mocked(createRoom).mockClear()
    renderWizard()
    fireEvent.change(screen.getByLabelText('Xona turi'), { target: { value: 'oshxona' } })
    for (let i = 0; i < 5; i++) {
      await waitFor(() => screen.getByText('Keyingi'))
      fireEvent.click(screen.getByText('Keyingi'))
    }
    await waitFor(() => expect(createRoom).toHaveBeenCalled())
    expect(vi.mocked(createRoom).mock.calls[0][1]).toMatchObject({ room_type: 'oshxona', name: UZ_ROOM_TYPES.oshxona })
    // The store keeps it too (kitchen re-check 2026-11-19 R2): the studio opens on this store and its
    // autosave wrote the store's default name over the room's.
    expect(useRoomStore.getState().name).toBe(UZ_ROOM_TYPES.oshxona)
  })

  it('calls createApartment and createRoom on step 5', async () => {
    const { createApartment, createRoom } = await import('@/lib/api')
    renderWizard()

    for (let i = 0; i < 5; i++) {
      await waitFor(() => screen.getByText('Keyingi'))
      fireEvent.click(screen.getByText('Keyingi'))
    }

    await waitFor(() => {
      expect(createApartment).toHaveBeenCalled()
      expect(createRoom).toHaveBeenCalled()
    })
  })

  it('edits made after the autosave created the room still reach the server', async () => {
    // Pausing 1.5 s on wall A autosaves, which creates the room. Every later
    // save used to return early ("already saved"), so walls B–D and every
    // door or window added afterwards never left the browser while the
    // results card showed them as saved.
    const api = await import('@/lib/api')
    const createRoom = vi.mocked(api.createRoom)
    const updateRoom = vi.mocked(api.updateRoom)
    createRoom.mockClear()
    updateRoom.mockClear()
    renderWizard()

    fireEvent.click(screen.getByText('Keyingi')) // → wall A
    await waitFor(() => expect(createRoom).toHaveBeenCalledTimes(1), { timeout: 3000 })
    await waitFor(() => expect(roomCopyStamp('room-1').current).toBe('creation'))
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('room-1'))

    fireEvent.click(screen.getByText(/Eshik \/ Deraza qo'shish/))
    await waitFor(() => screen.getByText("Qo'shish"))
    fireEvent.click(screen.getByText("Qo'shish"))
    await waitFor(() => screen.getByText(/Eshik \d/))

    for (let i = 0; i < 4; i++) {
      await waitFor(() => screen.getByText('Keyingi'))
      fireEvent.click(screen.getByText('Keyingi'))
    }
    await waitFor(() => screen.getByText("O'lchamlar saqlandi"))

    await waitFor(() => expect(updateRoom).toHaveBeenCalled())
    await waitFor(() => expect(roomCopyStamp('room-1').current).toBe('dimensions'))
    const sent = updateRoom.mock.calls.at(-1)!
    expect(sent[0]).toBe('room-1')
    const wallA = sent[1].geometry!.walls.find((w) => w.id === 'A')!
    expect(wallA.elements).toHaveLength(1)
    expect(wallA.elements[0].type).toBe('eshik')
    expect(sent[1].ceiling_h).toBe(2.7)
    expect(createRoom).toHaveBeenCalledTimes(1) // updated, not created twice
  }, 10_000)

  it('a failed save says so, keeps the results buttons off, and retries into the same project', async () => {
    const api = await import('@/lib/api')
    const createApartment = vi.mocked(api.createApartment)
    const createRoom = vi.mocked(api.createRoom)
    createApartment.mockClear()
    createRoom.mockClear()
    createRoom.mockRejectedValueOnce(new Error('network'))
    renderWizard()

    for (let i = 0; i < 5; i++) {
      await waitFor(() => screen.getByText('Keyingi'))
      fireEvent.click(screen.getByText('Keyingi'))
    }

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('saqlanmadi'))
    expect(useRoomStore.getState().roomId).toBeNull()
    expect((screen.getByText('Bezashni boshlash').closest('button') as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByText('Qayta urinish'))
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('room-1'))
    expect(screen.queryByRole('alert')).toBeNull()
    // The project made by the first attempt is reused, not created twice.
    expect(createApartment).toHaveBeenCalledTimes(1)
    expect(createRoom).toHaveBeenCalledTimes(2)
  })
})

describe('WizardPage in Russian', () => {
  beforeEach(() => applyLanguage('ru'))
  afterEach(() => applyLanguage('uz'))

  it('asks the ceiling height, then names the wall and the results from ru.json', async () => {
    renderWizard()
    expect(screen.getByText(ru.wizard.shift_balandligi)).toBeTruthy()
    expect(screen.queryByText('Shiftning balandligi?')).toBeNull()
    expect(screen.getByText('2,7 м')).toBeTruthy()
    fireEvent.click(screen.getByText('2,7 м'))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Стена A' })).toBeTruthy()
    })
    expect(screen.getByText(ru.wizard.eshik_deraza_qoshish)).toBeTruthy()
    fireEvent.click(screen.getByText(ru.wizard.keyingi))
    fireEvent.click(screen.getByText(ru.wizard.keyingi))
    fireEvent.click(screen.getByText(ru.wizard.keyingi))
    fireEvent.click(screen.getByText(ru.wizard.keyingi))
    await waitFor(() => expect(screen.getByText(ru.wizard.pol_maydoni)).toBeTruthy())
    expect(screen.getByText(ru.wizard.devor_maydoni)).toBeTruthy()
  })
})

// ─── A new room starts from a new room (prod 2026-11-08) ──────────────────────
// "Enter dimensions" opened the wizard on the last room's 6-wall geometry left in localStorage:
// W1..W6, wall A 7.4 m for a bathroom, wall C 5.4 m — and no "resume?" question.

const SIX_WALLS = {
  walls: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'].map((id, i) => ({ id, length: [7400, 3000, 5400, 2000, 2000, 1000][i], elements: [] })),
  vertices: [[0, 0], [7400, 0], [7400, 3000], [2000, 3000], [2000, 5000], [0, 5000]],
}
const renderAt = (path: string) => render(<MemoryRouter initialEntries={[path]}><WizardPage /></MemoryRouter>)
const lengths = () => useRoomStore.getState().geometry.walls.map((w) => `${w.id}${w.length}`).join(' ')

describe('WizardPage – a new room does not inherit the last room', () => {
  it('opened from the menu with no draft, it starts from a fresh 4-wall room', async () => {
    useRoomStore.setState({ geometry: SIX_WALLS as never, furniture: [{ id: 'f' } as never], ceilingHeight: 3100 })
    renderAt('/wizard')
    await waitFor(() => expect(lengths()).toBe('A4000 B3000 C4000 D3000'))
    expect(useRoomStore.getState().furniture).toEqual([])
  })

  it('with a draft not yet past the first step, it starts fresh too', async () => {
    useRoomStore.setState({ geometry: SIX_WALLS as never, draftId: 'draft-1' })
    renderAt('/wizard')
    await waitFor(() => expect(lengths()).toBe('A4000 B3000 C4000 D3000'))
    expect(useRoomStore.getState().draftId).toBe('draft-1')
  })

  it.each(['/wizard?from=draw', '/wizard?from=scan'])('a drawn or scanned room handed over (%s) is kept', async (path) => {
    useRoomStore.setState({ geometry: SIX_WALLS as never })
    renderAt(path)
    await new Promise((r) => setTimeout(r, 50))
    expect(useRoomStore.getState().geometry.walls).toHaveLength(6)
  })
})

describe('WizardPage – in a rectangle, C follows A and D follows B', () => {
  async function toWall(name: string) {
    fireEvent.click(screen.getByText('Keyingi'))
    await waitFor(() => expect(screen.getByRole('heading', { name })).toBeTruthy())
  }
  const wall = (id: string) => useRoomStore.getState().geometry.walls.find((w) => w.id === id)!.length

  it('setting A and B sets C and D while they still match', async () => {
    renderAt('/wizard')
    await toWall('A devor')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2.5' } })
    expect(wall('A')).toBe(2500)
    expect(wall('C')).toBe(2500)
    await toWall('B devor')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2' } })
    expect(wall('D')).toBe(2000)
  })

  it('a C the user set apart is left alone', async () => {
    useRoomStore.setState({ geometry: { walls: [
      { id: 'A', length: 4000, elements: [] }, { id: 'B', length: 3000, elements: [] },
      { id: 'C', length: 3500, elements: [] }, { id: 'D', length: 3000, elements: [] },
    ] } as never, draftId: 'draft-1' })
    const api = await import('@/lib/api')
    vi.mocked(api.getDraftRoom).mockResolvedValueOnce({ id: 'draft-1', state: { wizardStep: 1, geometry: useRoomStore.getState().geometry }, created_at: '', updated_at: '' } as never)
    renderAt('/wizard')
    fireEvent.click(await screen.findByText(/davom etish/i))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'A devor' })).toBeTruthy())
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2.5' } })
    expect(wall('C')).toBe(3500)
  })
})

describe('WizardPage – the walls start at the picked room type’s size (2026-11-15)', () => {
  it('picking a bathroom on a new room makes it 2.5 × 2 m; a kitchen then 3 × 3', async () => {
    renderAt('/wizard')
    await waitFor(() => expect(lengths()).toBe('A4000 B3000 C4000 D3000'))
    fireEvent.change(screen.getByLabelText('Xona turi'), { target: { value: 'hammom' } })
    await waitFor(() => expect(lengths()).toBe('A2500 B2000 C2500 D2000'))
    fireEvent.change(screen.getByLabelText('Xona turi'), { target: { value: 'oshxona' } })
    await waitFor(() => expect(lengths()).toBe('A3000 B3000 C3000 D3000'))
  })

  it('walls already set are kept when the type is picked', async () => {
    useRoomStore.setState({ geometry: { walls: [
      { id: 'A', length: 3200, elements: [] }, { id: 'B', length: 2100, elements: [] },
      { id: 'C', length: 3200, elements: [] }, { id: 'D', length: 2100, elements: [] },
    ] } as never })
    renderAt('/wizard?from=draw')
    fireEvent.change(screen.getByLabelText('Xona turi'), { target: { value: 'hammom' } })
    await new Promise((r) => setTimeout(r, 50))
    expect(lengths()).toBe('A3200 B2100 C3200 D2100')
  })
})
