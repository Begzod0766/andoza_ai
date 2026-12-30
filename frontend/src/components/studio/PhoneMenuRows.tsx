import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Baby, Bath, BedDouble, Briefcase, Building2, CookingPot, DoorOpen, Fence, GraduationCap, Home, Monitor, Pencil, Tv, type LucideIcon } from 'lucide-react'
import { ROOM_TYPES, guessRoomType, type RoomType } from '@/lib/roomType'
import { stageOpensPanel, type PhaseKey, type RENO_STAGES } from '@/lib/phases'
import type { ViewStage } from '@/lib/stageView'
import { useRoomStore } from '@/store/roomStore'
import { MENU_ICON, MENU_ROW } from './menuRow'
import { StageIcon } from './StageIcon'
import { useRoomTypeChange } from './useRoomTypeChange'

/** Each room kind's icon. */
export const ROOM_TYPE_ICONS: Record<RoomType, LucideIcon> = {
  mehmonxona: Tv,
  yotoqxona: BedDouble,
  bolalar: Baby,
  oshxona: CookingPot,
  kabinet: Briefcase,
  hammom: Bath,
  balkon: Fence,
  dahliz: DoorOpen,
  ofis: Monitor,
  sinf: GraduationCap,
}

/** Whether the room's kind is known — picked, or guessed from its name. Unknown, ⋮ wears a dot. */
export function roomKindKnown(stored: RoomType | null | undefined, name: string | null | undefined): boolean {
  return !!(stored ?? guessRoomType(name ?? ''))
}

const SUB_ROW = (active: boolean) =>
  `flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] ${active ? 'bg-brand text-white' : 'text-ink hover:bg-card-soft'}`

function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"
      className="shrink-0 text-ink-muted transition-transform" style={{ transform: open ? 'rotate(90deg)' : undefined }}>
      <path d="M3.5 2l3 3-3 3" />
    </svg>
  )
}

/**
 * The phone's stage and room kind, as rows at the top of the ⋮ menu (owner's brief 2026-12-02,
 * «ha, topshir»): the bottom row of the 3D keeps undo/redo alone. «Bosqich: 4/9 ›» opens the room's
 * stages and «Tayyor xona» in place; «Xona turi: Hammom ›» opens the kinds — or, while the kind is
 * unknown, «Xona turini tanlang» stands out (and ⋮ wears a dot, StudioPage). In a flat of several
 * rooms «Butun kvartira» switches the whole flat (the other rooms are listed further down the menu).
 * A pick closes the menu.
 */
export function PhoneMenuRows({ roomId, stages, view, onPick, onOpenPanel, onCeiling, onFull, flat, onDone }: {
  /** The room the store holds, or undefined while it loads (no kind row then: a pick is PATCHed). */
  roomId?: string
  stages: typeof RENO_STAGES
  view: ViewStage
  onPick: (phase: PhaseKey) => void
  /** Opens the design panel, after `onPick`, for a stage that has one (lib/phases stageOpensPanel): every
   *  renovation stage; never «Tayyor xona», which only changes the view (owner 2026-12-07, «Ha, tuzat»). */
  onOpenPanel?: () => void
  onCeiling?: () => void
  onFull: () => void
  flat?: { on: boolean; toggle(): void }
  /** Closes the ⋮ menu. */
  onDone?: () => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState<'stage' | 'type' | 'name' | null>(null)
  const stored = useRoomStore((s) => s.roomType)
  const name = useRoomStore((s) => s.name)
  const setName = useRoomStore((s) => s.setName)
  const [nameDraft, setNameDraft] = useState('')
  const saveName = () => {
    const next = nameDraft.trim()
    if (next && next !== name) setName(next)
    setOpen(null)
    onDone?.()
  }
  const { change } = useRoomTypeChange(roomId, () => { setOpen(null); onDone?.() })

  const full = t('studio.stage_view.full')
  const index = stages.findIndex((s) => s.key === view)
  const shown = view !== 'full' && index >= 0 ? stages[index] : null
  const current = shown ? t(shown.labelKey) : full
  const place = `${shown ? index + 1 : stages.length}/${stages.length}`
  const stageWord = t('studio.stage_view.stage')
  const pickStage = (fn: () => void) => { fn(); setOpen(null); onDone?.() }

  const type = stored ?? guessRoomType(name ?? '')
  const guessed = !stored && !!type
  const TypeIcon = type ? ROOM_TYPE_ICONS[type] : Home
  const typeName = type ? `${t(`rooms.type.${type}`)}${guessed ? ` ${t('rooms.type_guess_mark')}` : ''}` : null
  const typeLabel = typeName ? `${t('rooms.type_label')}: ${typeName}` : t('rooms.type_choose')

  return (
    <div data-testid="phone-menu-rows" className="flex flex-col divide-y divide-line">
      <div>
        <button type="button" onClick={() => setOpen(open === 'stage' ? null : 'stage')} aria-expanded={open === 'stage'}
          aria-label={`${stageWord}: ${place} — ${current}`} className={MENU_ROW}>
          <span className={`${MENU_ICON} flex items-center justify-center`}><StageIcon stage={shown ? shown.key : 'full'} size={18} /></span>
          <span className="flex-1 tabular-nums">{stageWord}: {place}</span>
          <span className="max-w-[40%] truncate text-xs text-ink-muted">{current}</span>
          <Chevron open={open === 'stage'} />
        </button>
        {open === 'stage' && (
          <div data-testid="menu-stage-list" className="space-y-0.5 px-2 pb-2">
            {stages.map((s) => (
              <button key={s.key} type="button" className={SUB_ROW(view === s.key)} onClick={() => pickStage(() => { onPick(s.key); if (stageOpensPanel(s.key)) onOpenPanel?.() })}>
                <StageIcon stage={s.key} size={16} />{t(s.labelKey)}
              </button>
            ))}
            <button type="button" className={SUB_ROW(view === 'full')} onClick={() => pickStage(onFull)}>
              <StageIcon stage="full" size={16} />{full}
            </button>
          </div>
        )}
      </div>
      {onCeiling && <button type="button" className={MENU_ROW} onClick={() => pickStage(onCeiling)}>
        <span className={MENU_ICON + " flex items-center justify-center"}><StageIcon stage="boyoq" size={18} /></span>
        {t('studio.radial.panel_shift')}
      </button>}
      {roomId && (
        <div>
          <button type="button" onClick={() => setOpen(open === 'type' ? null : 'type')} aria-expanded={open === 'type'}
            aria-haspopup="listbox" aria-label={typeLabel} data-attention={type ? undefined : ''}
            className={`${MENU_ROW} ${type ? '' : '!text-accent bg-accent/10'}`}>
            <TypeIcon className={`${MENU_ICON} ${type ? '' : '!text-accent'}`} aria-hidden="true" />
            <span className="flex-1 truncate">{typeName ? `${t('rooms.type_label')}: ${typeName}` : t('rooms.type_choose')}</span>
            {!type && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-accent" />}
            <Chevron open={open === 'type'} />
          </button>
          {open === 'type' && (
            <div role="listbox" aria-label={t('rooms.type_label')} className="space-y-0.5 px-2 pb-2">
              {ROOM_TYPES.map((id) => {
                const RowIcon = ROOM_TYPE_ICONS[id]
                return (
                  <button key={id} type="button" role="option" aria-selected={stored === id} className={SUB_ROW(stored === id)}
                    onClick={() => void change(id)}>
                    <RowIcon size={16} aria-hidden="true" className="shrink-0" />{t(`rooms.type.${id}`)}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
      {roomId && (
        <div>
          <button type="button" aria-expanded={open === 'name'} aria-label={`${t('rooms.name_label')}: ${name}`}
            onClick={() => { setNameDraft(name ?? ''); setOpen(open === 'name' ? null : 'name') }} className={MENU_ROW}>
            <Pencil className={MENU_ICON} aria-hidden="true" />
            <span className="flex-1 truncate">{t('rooms.name_label')}: {name}</span>
            <Chevron open={open === 'name'} />
          </button>
          {open === 'name' && (
            <form data-unsaved={nameDraft !== (name ?? "") || undefined} className="flex gap-2 px-2 pb-2" onSubmit={(e) => { e.preventDefault(); saveName() }}>
              <input autoFocus value={nameDraft} maxLength={60} aria-label={t('rooms.name_label')}
                onChange={(e) => setNameDraft(e.target.value)}
                className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-card-soft px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand" />
              <button type="submit" disabled={!nameDraft.trim()}
                className="h-10 rounded-lg bg-brand px-3 text-sm font-semibold text-white disabled:opacity-50">
                {t('rooms.name_save')}
              </button>
            </form>
          )}
        </div>
      )}
      {flat && (
        <button type="button" aria-pressed={flat.on} onClick={() => { flat.toggle(); onDone?.() }} className={MENU_ROW}>
          <Building2 className={MENU_ICON} aria-hidden="true" />
          <span className="flex-1">{t('studio.three_d.butun_kvartira')}</span>
          <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${flat.on ? 'bg-brand' : 'bg-line'}`}>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${flat.on ? 'left-[18px]' : 'left-0.5'}`} />
          </span>
        </button>
      )}
    </div>
  )
}
