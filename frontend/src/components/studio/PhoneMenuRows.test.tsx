// The phone's stage and room kind as ⋮ menu rows (owner's brief 2026-12-02, «ha, topshir»).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { RENO_STAGES } from '@/lib/phases'
import { updateRoom } from '@/lib/api'
import { useRoomStore } from '@/store/roomStore'
import { PhoneMenuRows, roomKindKnown } from './PhoneMenuRows'

vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  updateRoom: vi.fn().mockResolvedValue({}),
}))

const stages = RENO_STAGES.slice(0, 3)
const stageRow = () => screen.getByRole('button', { name: new RegExp(`^${i18n.t('studio.stage_view.stage')}: `) })
const rows = (over: Partial<Parameters<typeof PhoneMenuRows>[0]> = {}) => {
  const props = { roomId: 'r1', stages, view: 'full' as const, onPick: vi.fn(), onFull: vi.fn(), onDone: vi.fn(), ...over }
  render(<PhoneMenuRows {...props} />)
  return props
}

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ roomId: 'r1', name: 'Xona', roomType: null })
  vi.mocked(updateRoom).mockClear()
})

describe('PhoneMenuRows', () => {
  it.each(RENO_STAGES.map((s) => s.key))('picking %s opens its panel after the pick (owner 2026-12-07, «Ha, tuzat»)', (key) => {
    const order: string[] = []
    const p = rows({ stages: RENO_STAGES, onPick: vi.fn(() => order.push('pick')), onOpenPanel: vi.fn(() => order.push('panel')) })
    fireEvent.click(stageRow())
    fireEvent.click(screen.getByRole('button', { name: i18n.t(RENO_STAGES.find((s) => s.key === key)!.labelKey) }))
    expect(p.onPick).toHaveBeenCalledWith(key)
    expect(order).toEqual(['pick', 'panel'])
  })

  it('«Tayyor xona» has no panel: it only changes the view', () => {
    const p = rows({ onOpenPanel: vi.fn() })
    fireEvent.click(stageRow())
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.stage_view.full') }))
    expect(p.onFull).toHaveBeenCalled()
    expect(p.onOpenPanel).not.toHaveBeenCalled()
  })

  it('the stage row reads «Bosqich: N/N» on the finished room, and a stage pick closes the menu', () => {
    const p = rows()
    const row = screen.getByRole('button', { name: new RegExp(`^${i18n.t('studio.stage_view.stage')}: 3/3`) })
    fireEvent.click(row)
    fireEvent.click(screen.getByRole('button', { name: i18n.t(stages[1].labelKey) }))
    expect(p.onPick).toHaveBeenCalledWith(stages[1].key)
    expect(p.onDone).toHaveBeenCalled()
  })

  it('a kind guessed from the name is marked as a guess, and does not stand out', () => {
    useRoomStore.setState({ name: 'Oshxona', roomType: null })
    rows()
    const row = screen.getByRole('button', { name: `${i18n.t('rooms.type_label')}: ${i18n.t('rooms.type.oshxona')} ${i18n.t('rooms.type_guess_mark')}` })
    expect(row).not.toHaveAttribute('data-attention')
  })

  it('a pick is saved to a saved room and closes the menu', async () => {
    const p = rows()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('rooms.type_choose') }))
    fireEvent.click(screen.getByRole('option', { name: i18n.t('rooms.type.balkon') }))
    expect(useRoomStore.getState().roomType).toBe('balkon')
    expect(updateRoom).toHaveBeenCalledWith('r1', { room_type: 'balkon' })
    expect(p.onDone).toHaveBeenCalled()
  })

  it('no kind row while the store does not hold the room yet', () => {
    rows({ roomId: undefined })
    expect(screen.queryByRole('button', { name: i18n.t('rooms.type_choose') })).toBeNull()
  })

  it('roomKindKnown: a picked or guessed kind is known, neither is not', () => {
    expect(roomKindKnown('hammom', 'Xona')).toBe(true)
    expect(roomKindKnown(null, 'Oshxona')).toBe(true)
    expect(roomKindKnown(null, 'Xona 1')).toBe(false)
  })

  it('picking a kind renames a room still on the app\'s name, and keeps a name the person typed', () => {
    const pick = (type: string) => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(i18n.t('rooms.type_choose') + '|' + i18n.t('rooms.type_label')) }))
      fireEvent.click(screen.getByRole('option', { name: i18n.t(`rooms.type.${type}`) }))
    }
    useRoomStore.setState({ name: 'Yangi xona 2', roomType: null })
    const { unmount } = render(<PhoneMenuRows roomId="r1" stages={stages} view="full" onPick={vi.fn()} onFull={vi.fn()} />)
    pick('oshxona')
    expect(useRoomStore.getState().name).toBe(i18n.t('rooms.type.oshxona'))
    // One kind's name follows the next kind.
    pick('yotoqxona')
    expect(useRoomStore.getState().name).toBe(i18n.t('rooms.type.yotoqxona'))
    unmount()
    useRoomStore.setState({ name: 'Bobomning xonasi', roomType: null })
    render(<PhoneMenuRows roomId="r1" stages={stages} view="full" onPick={vi.fn()} onFull={vi.fn()} />)
    pick('hammom')
    expect(useRoomStore.getState().name).toBe('Bobomning xonasi')
  })

  it('the name row renames the room, and the rename is an edit the autosave writes', () => {
    useRoomStore.setState({ name: 'Xona', isDirty: false })
    const p = rows()
    fireEvent.click(screen.getByRole('button', { name: `${i18n.t('rooms.name_label')}: Xona` }))
    fireEvent.change(screen.getByRole('textbox', { name: i18n.t('rooms.name_label') }), { target: { value: '  Ota-onam xonasi ' } })
    fireEvent.click(screen.getByRole('button', { name: i18n.t('rooms.name_save') }))
    expect(useRoomStore.getState().name).toBe('Ota-onam xonasi')
    expect(useRoomStore.getState().isDirty).toBe(true)
    expect(p.onDone).toHaveBeenCalled()
  })
})
