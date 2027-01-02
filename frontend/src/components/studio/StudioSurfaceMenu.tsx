import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RadialItem } from './SurfaceRadialMenu'
import { isDoubleTap, nextTapRecord, type TapRecord } from '@/lib/doubleTapSelect'
import { nativeTapOff } from '@/lib/nativeTapOff'
import { useLastChoiceStore } from '@/store/lastChoiceStore'

const LABELS = {
  wall: 'studio.shared.devor',
  floor: 'studio.shared.pol',
  ceiling: 'studio.shared.shift',
} as const

/** The menu's usual top, and the gap beneath any overlapping camera controls. */
const TOP = 82
const FOOT = 64
const GAP = 8
/** How far under the header the column starts: `TOP` is this under a header of one row (60 px). */
const HEADER_GAP = 22

/**
 * Where the column has to start when its usual place is taken, null when it is free:
 *  - under a header (`data-surface-menu-header`) of two rows, which the 360 camera has on a phone;
 *  - under the row marked `data-surface-menu-under` (a corner camera's «Rasmga olish» and its neighbours
 *    stand under the header, and wrap by width and language): the lowest control that reaches into the column.
 */
function topUnderControls(column: HTMLElement): number | null {
  const { left, right } = column.getBoundingClientRect()
  const bottoms = [...document.querySelectorAll('[data-surface-menu-under] button, [data-surface-menu-under] p')]
    .filter(el => getComputedStyle(el).visibility !== 'hidden')
    .map(el => el.getBoundingClientRect())
    .filter(rect => rect.height > 0 && rect.right > left && rect.left < right)
    .map(rect => rect.bottom)
  const header = document.querySelector('[data-surface-menu-header]')?.getBoundingClientRect().bottom ?? 0
  const top = Math.max(header + HEADER_GAP, ...bottoms.map(bottom => bottom + GAP))
  return top > TOP ? Math.ceil(top) : null
}

interface Props {
  surface: keyof typeof LABELS
  items: RadialItem[]
  onClose: () => void
  onDismiss: (at?: { x: number; y: number }) => void
  /** The top-level item the menu opens in: the stage says what a tap is for (Montaj: the electrics,
   *  kitchen QA 2026-11-18 K6). Back leads to the whole list. */
  openOn?: string
}

export function StudioSurfaceMenu({ surface, items, onClose, onDismiss, openOn }: Props) {
  const { t } = useTranslation()
  const title = t(LABELS[surface])
  const [path, setPath] = useState<string[]>(() =>
    openOn && items.some(item => item.key === openOn && item.children?.length) ? [openOn] : [])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [bottom, setBottom] = useState(0)
  const [top, setTop] = useState<number | null>(null)
  const column = useRef<HTMLElement>(null)
  const scrim = useRef<HTMLDivElement>(null)
  const options = useRef<HTMLDivElement>(null)
  const lastTap = useRef<TapRecord | null>(null)

  const trail: RadialItem[] = []
  let level = items
  for (const key of path) {
    const item = level.find(entry => entry.key === key)
    if (!item?.children?.length) break
    trail.push(item)
    level = item.children
  }
  const active = trail.at(-1)
  const menuLevel = active ? 'options' : 'categories'
  const levelKeys = trail.map(item => item.key)
  const levelId = levelKeys.join('/')
  const sheet = active?.centreAction

  useLayoutEffect(() => {
    const sheets = [...document.querySelectorAll('[data-radial-exempt]')]
    const measure = () => {
      const height = window.innerHeight
      const top = Math.min(height, ...sheets.map(el => el.getBoundingClientRect())
        .filter(rect => rect.height > 0 && rect.top > 0).map(rect => rect.top))
      setBottom(height - top)
      if (column.current) setTop(topUnderControls(column.current))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [menuLevel])

  useEffect(() => scrim.current ? nativeTapOff(scrim.current) : undefined, [])

  useLayoutEffect(() => {
    const list = options.current
    if (!list) return
    const remembered = levelId
      ? useLastChoiceStore.getState().lastChoice(surface, levelId.split('/'))
      : undefined
    const target = [...list.children].find(el => el.getAttribute('data-choice') === remembered) as HTMLElement | undefined
    list.scrollTop = target?.offsetTop ?? 0
  }, [levelId, surface])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (sheetOpen) setSheetOpen(false)
      else if (path.length) setPath(path.slice(0, -1))
      else onDismiss()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [onDismiss, path, sheetOpen])

  function choose(item: RadialItem, parent: string[]) {
    if (item.children?.length) {
      lastTap.current = null
      setPath([...parent, item.key])
      return
    }
    const key = JSON.stringify([...parent, item.key])
    const now = Date.now()
    const second = isDoubleTap(lastTap.current, key, now)
    lastTap.current = nextTapRecord(lastTap.current, key, now)
    if (second && item.onSelectAll) item.onSelectAll()
    else item.onSelect()
    if (item.closesMenu) {
      onClose()
    } else {
      useLastChoiceStore.getState().remember(surface, parent, item.key)
    }
  }

  return (
    <div data-studio-popup="" className="pointer-events-none fixed inset-0 z-[300]" style={{ bottom }}>
      <div ref={scrim} data-testid="studio-surface-scrim" aria-hidden="true"
        className="pointer-events-auto absolute inset-0 touch-none bg-black/50"
        onPointerDown={event => event.stopPropagation()}
        onPointerUp={event => {
          event.stopPropagation()
          if (event.button === 0) onDismiss({ x: event.clientX, y: event.clientY })
        }}
        onContextMenu={event => event.preventDefault()} />
      <section ref={column} role="dialog" aria-label={title} className="studio-surface-dialog" data-level={menuLevel}
        data-tour-card-clear={active ? '' : undefined}
        style={top === null ? undefined : { top, maxHeight: `calc(100% - ${top + FOOT}px)` }}>
        <div className="studio-surface-header mb-2 flex shrink-0 items-center gap-2">
          {active && (
            <button type="button" aria-label={t('renderExperience.back')}
              onClick={() => setPath(levelKeys.slice(0, -1))}
              className="studio-surface-button studio-surface-icon pointer-events-auto grid size-11 shrink-0 place-items-center rounded-full">
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
          )}
          <h2 className="min-w-0 flex-1 truncate pl-1 text-base font-semibold text-white drop-shadow-md">{active?.childLabel ?? active?.label ?? title}</h2>
          {sheet && <button type="button" aria-label={sheet.label} title={sheet.label} data-testid="radial-centre-action"
            onClick={() => setSheetOpen(true)} className="studio-surface-button studio-surface-icon pointer-events-auto grid size-11 shrink-0 place-items-center rounded-full">
            {sheet.icon}
          </button>}
          <button type="button" aria-label={t('common.yopish')} onClick={() => onDismiss()}
            className="studio-surface-button studio-surface-icon pointer-events-auto grid size-11 shrink-0 place-items-center rounded-full">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div ref={options} role="group" aria-label={active?.childLabel ?? active?.label ?? title}
          className="studio-surface-options pointer-events-auto relative grid min-h-0 w-full overflow-y-auto overscroll-contain">
          {level.map(item => active ? (
            <button type="button" key={item.key} data-choice={item.key} aria-label={[item.label, item.tag, item.hint].filter(Boolean).join(', ')}
              onClick={() => choose(item, levelKeys)}
              className={`studio-surface-button flex min-h-11 min-w-0 shrink-0 flex-col overflow-hidden text-left text-xs font-medium ${item.fill || item.tag || item.hint ? 'rounded-xl' : 'rounded-full'}`}>
              {item.fill && <span aria-hidden="true" className="studio-surface-preview relative flex aspect-[5/3] min-h-[3.6rem] w-full shrink-0 items-center justify-center overflow-hidden [&>svg]:size-full">
                {item.fill}
                {item.tag && <span className="absolute right-1 top-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] text-white">{item.tag}</span>}
              </span>}
              {(!item.hideLabel || !item.fill) && <span className="flex w-full flex-1 items-center gap-1.5 px-2 py-1 leading-tight [overflow-wrap:anywhere]">
                {!item.fill && !item.tag && !item.hint && <span aria-hidden="true" className="studio-surface-icon grid size-4 shrink-0 place-items-center [&>svg]:size-4">{item.icon}</span>}
                <span className="min-w-0 flex-1">
                  <span>{item.label}</span>
                  {!item.fill && item.tag && <span className="block whitespace-nowrap text-[11px] font-semibold tabular-nums">{item.tag}</span>}
                  {item.hint && <span className="block text-[11px] font-semibold">{item.hint}</span>}
                </span>
                {!!item.children?.length && <span className="studio-surface-icon shrink-0"><ChevronRight size={14} aria-hidden="true" /></span>}
              </span>}
            </button>
          ) : (
            <button type="button" key={item.key} onClick={() => choose(item, [])}
              className="studio-surface-button studio-surface-category flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl px-1.5 py-2 text-center text-sm font-semibold leading-tight">
              <span aria-hidden="true" className="studio-surface-icon grid size-7 shrink-0 place-items-center [&>svg]:size-7">{item.icon}</span>
              <span className="max-w-full [overflow-wrap:anywhere]">{item.label}</span>
            </button>
          ))}
        </div>
      </section>
      {sheetOpen && sheet && createPortal(sheet.sheet({ done: onClose, close: () => setSheetOpen(false) }), document.body)}
    </div>
  )
}
