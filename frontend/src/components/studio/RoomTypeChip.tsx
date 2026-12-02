import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Baby, Bath, BedDouble, Briefcase, Building2, CookingPot, DoorOpen, Fence, Home, Tv, type LucideIcon } from 'lucide-react'
import { ROOM_TYPES, guessRoomType, type RoomType } from '@/lib/roomType'
import { useRoomStore } from '@/store/roomStore'
import { useRoomTypeChange } from './useRoomTypeChange'

/** Each room kind's icon. Not the sofa: that is the Mebel stage's, right beside it in the phone's row. */
const ROOM_TYPE_ICONS: Record<RoomType, LucideIcon> = {
  mehmonxona: Tv,
  yotoqxona: BedDouble,
  bolalar: Baby,
  oshxona: CookingPot,
  kabinet: Briefcase,
  hammom: Bath,
  balkon: Fence,
}

/**
 * The room's kind on the phone's 3D (owner's decision 2026-12-02, «A»): «🛁 Hammom ▾», the same three
 * faces as RoomTypeBadge in the desktop header — the room's own kind, the guess from its name marked
 * «(taxmin)», or an accent «Xona turini tanlang» when neither is known. The page stands it right above
 * the stage pill: the bottom row itself has no room for it at 375 px, since the corner «+» arc reaches
 * in to x 256 and the stage pill and undo/redo already take 190 px of the 240 left. Its list rises from
 * it like the stage pill's; a pick goes through useRoomTypeChange (store at once, so the menus follow;
 * PATCH for a saved room; put back on failure).
 */
export interface ChipFlat {
  /** Whether the 3D shows the whole flat (FlatToggle's state). */
  on: boolean
  toggle(): void
  /** The flat's OTHER rooms, labelled as the ⋮ menu has them (lib/roomList). */
  rooms: readonly { id: string; label: string }[]
  onOpenRoom(id: string): void
}

/**
 * In a flat of several rooms (`flat`, owner's brief 2026-12-02 «B2») the chip is the flat's menu as
 * well: the kinds, then «Butun kvartira» (what the «Kvartira» toggle at the top did), then the other
 * rooms to go to. That toggle's second row over the 3D is gone. A one-room project lists the kinds.
 */
export function RoomTypeChip({ roomId, onOpenChange, flat, tourId }: {
  roomId?: string | null
  /** Told when the list opens or closes: the page lifts the row over the 3D's own buttons while it is open. */
  onOpenChange?: (open: boolean) => void
  flat?: ChipFlat
  /** The Studio tour's target. Its text says what this chip holds: a flat's rooms, or "choose a kind". */
  tourId?: string
}) {
  const { t } = useTranslation()
  const stored = useRoomStore((s) => s.roomType)
  const name = useRoomStore((s) => s.name)
  const [open, setOpenState] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const openRef = useRef(open)
  const setOpen = (value: boolean) => {
    if (value === openRef.current) return
    openRef.current = value
    setOpenState(value)
    onOpenChange?.(value)
  }
  const { change } = useRoomTypeChange(roomId, () => setOpen(false))
  const type = stored ?? guessRoomType(name)
  const guessed = !stored && !!type

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    function onDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setOpen reads a ref; re-binding on its identity is noise
  }, [open])

  const Icon = type ? ROOM_TYPE_ICONS[type] : Home
  const full = type ? `${t(`rooms.type.${type}`)}${guessed ? ` ${t('rooms.type_guess_mark')}` : ''}` : null
  const label = full ? `${t('rooms.type_label')}: ${full}` : t('rooms.type_choose')
  const item = (active: boolean) =>
    `flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] ${active ? 'bg-brand text-white' : 'text-ink hover:bg-card-soft'}`
  const heading = 'px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-muted'

  return (
    <div ref={rootRef} className="pointer-events-auto relative z-10">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="listbox"
        aria-label={label} title={label}
        data-tour={tourId} data-tour-variant={tourId ? (flat ? 'flat' : !type ? 'untyped' : undefined) : undefined}
        className={`flex h-11 items-center gap-1.5 whitespace-nowrap rounded-full border bg-card/95 px-3 text-[13px] font-semibold shadow-md backdrop-blur ${
          type ? 'border-line text-ink' : 'border-accent/50 text-accent'
        }`}>
        <Icon size={18} aria-hidden="true" className="shrink-0" />
        <span aria-hidden="true">{type ? t(`rooms.type.${type}`) : t('rooms.type_choose')}</span>
        {guessed && <span aria-hidden="true" className="-ml-0.5 font-medium text-ink-muted">{t('rooms.type_guess_mark')}</span>}
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"
          className="shrink-0" style={{ transform: open ? undefined : 'rotate(180deg)' }}><path d="M2 3.5l3 3 3-3" /></svg>
      </button>
      {open && (
        // As tall as the room between the header and the chip (15rem: the header row, the stage
        // pill, the chip and their gaps): a 60vh cap hid the rooms below the fold in Safari.
        <div data-testid="room-chip-menu"
          className="absolute bottom-full left-0 mb-1.5 max-h-[calc(100dvh-15rem)] w-56 overflow-y-auto overscroll-contain rounded-xl border border-line bg-card p-1 shadow-xl">
        {flat && <p className={heading}>{t('rooms.type_label')}</p>}
        <div role="listbox" aria-label={t('rooms.type_label')} className="space-y-0.5">
          {ROOM_TYPES.map((id) => {
            const RowIcon = ROOM_TYPE_ICONS[id]
            return (
              <button key={id} type="button" role="option" aria-selected={stored === id} className={item(stored === id)}
                onClick={() => void change(id)}>
                <RowIcon size={16} aria-hidden="true" className="shrink-0" />{t(`rooms.type.${id}`)}
              </button>
            )
          })}
        </div>
        {flat && (
          <>
            <div className="my-1 border-t border-line" />
            <button type="button" aria-pressed={flat.on} className={item(false)}
              onClick={() => { setOpen(false); flat.toggle() }}>
              <Building2 size={16} aria-hidden="true" className="shrink-0" />
              <span className="flex-1">{t('studio.three_d.butun_kvartira')}</span>
              <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${flat.on ? 'bg-brand' : 'bg-line'}`}>
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${flat.on ? 'left-[18px]' : 'left-0.5'}`} />
              </span>
            </button>
            {flat.rooms.length > 0 && (
              <>
                <p className={heading}>{t('studio.three_d.xonalar')}</p>
                {flat.rooms.map((r) => (
                  <button key={r.id} type="button" className={item(false)}
                    onClick={() => { setOpen(false); flat.onOpenRoom(r.id) }}>
                    <DoorOpen size={16} aria-hidden="true" className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{r.label}</span>
                  </button>
                ))}
              </>
            )}
          </>
        )}
        </div>
      )}
    </div>
  )
}
