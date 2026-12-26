import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RadialItem } from './SurfaceRadialMenu'
import { isDoubleTap, nextTapRecord, type TapRecord } from '@/lib/doubleTapSelect'
import { nativeTapOff } from '@/lib/nativeTapOff'
import { useLastChoiceStore } from '@/store/lastChoiceStore'
import './StudioSurfaceMenu.css'

const LABELS = {
  wall: 'studio.shared.devor',
  floor: 'studio.shared.pol',
  ceiling: 'studio.shared.shift',
} as const

interface Props {
  surface: keyof typeof LABELS
  items: RadialItem[]
  onClose: () => void
  onDismiss: (at?: { x: number; y: number }) => void
  openOn?: string
  memoryScope?: string
}

export function StudioSurfaceMenu({ surface, items, onClose, onDismiss, openOn, memoryScope }: Props) {
  const { t } = useTranslation()
  const title = t(LABELS[surface])
  const memoryKey = memoryScope ? `${surface}@${memoryScope}` : surface
  const [path, setPath] = useState<string[]>(() => {
    const preferred = openOn ?? useLastChoiceStore.getState().lastChoice(memoryKey, [])
    const category = items.find(item => item.key === preferred && item.children?.length)
      ?? items.find(item => item.children?.length)
    return category ? [category.key] : []
  })
  const [sheetOpen, setSheetOpen] = useState(false)
  const [bottom, setBottom] = useState(0)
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
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  useEffect(() => scrim.current ? nativeTapOff(scrim.current) : undefined, [])

  useLayoutEffect(() => {
    const list = options.current
    if (!list) return
    const remembered = useLastChoiceStore.getState().lastChoice(surface, levelId.split('/').filter(Boolean))
    const target = [...list.children].find(el => el.getAttribute('data-choice') === remembered) as HTMLElement | undefined
    list.scrollTop = target?.offsetTop ?? 0
  }, [levelId, surface])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (sheetOpen) setSheetOpen(false)
      else if (path.length > 1) setPath(path.slice(0, -1))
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
      const memory = useLastChoiceStore.getState()
      memory.remember(surface, parent, item.key)
      if (parent.length) memory.remember(memoryKey, [], parent[0])
      else if (memoryKey !== surface) memory.remember(memoryKey, [], item.key)
    }
  }

  return (
    <div data-studio-popup="" className="pointer-events-none fixed inset-0 z-[300]" style={{ bottom }}>
      <div ref={scrim} data-testid="studio-surface-scrim" aria-hidden="true"
        className="pointer-events-auto absolute inset-0 touch-none"
        onPointerDown={event => event.stopPropagation()}
        onPointerUp={event => {
          event.stopPropagation()
          if (event.button === 0) onDismiss({ x: event.clientX, y: event.clientY })
        }}
        onContextMenu={event => event.preventDefault()} />
      <section role="dialog" aria-label={title}
        className="absolute bottom-[max(64px,env(safe-area-inset-bottom))] right-[max(8px,env(safe-area-inset-right))] top-[max(82px,calc(env(safe-area-inset-top)+60px))] flex h-fit max-h-[calc(100%-146px)] max-w-[calc(100vw-16px)] flex-col sm:right-4">
        <div className="mb-2 flex shrink-0 justify-end gap-1.5">
          {trail.length > 1 && (
            <button type="button" aria-label={t('renderExperience.back')}
              onClick={() => setPath(levelKeys.slice(0, -1))}
              className="studio-surface-button studio-surface-icon pointer-events-auto grid size-11 place-items-center rounded-full">
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
          )}
          {sheet && <button type="button" aria-label={sheet.label} title={sheet.label} data-testid="radial-centre-action"
            onClick={() => setSheetOpen(true)} className="studio-surface-button studio-surface-icon pointer-events-auto grid size-11 place-items-center rounded-full">
            {sheet.icon}
          </button>}
          <button type="button" aria-label={t('common.yopish')} onClick={() => onDismiss()}
            className="studio-surface-button studio-surface-icon pointer-events-auto grid size-11 place-items-center rounded-full">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="flex min-h-0 gap-2 overflow-hidden">
          <div role="group" aria-label={title} className="pointer-events-auto flex w-[102px] shrink-0 flex-col gap-1.5 overflow-y-auto overscroll-contain [scrollbar-width:none] min-[360px]:w-[110px] sm:w-[128px]">
            {items.map(item => {
              const selected = trail[0]?.key === item.key
              return (
                <button type="button" key={item.key} aria-expanded={item.children?.length ? selected : undefined}
                  onClick={() => choose(item, [])}
                  className="studio-surface-button flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-1.5 py-1.5 text-left text-[11px] font-medium leading-tight sm:gap-2 sm:px-2.5 sm:text-xs">
                  <span aria-hidden="true" className="studio-surface-icon grid size-[22px] shrink-0 place-items-center [&>svg]:size-[22px]">{item.icon}</span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{item.label}</span>
                </button>
              )
            })}
          </div>
          {active && (
            <section aria-label={active.childLabel ?? active.label} className="pointer-events-auto flex w-[120px] min-w-0 flex-col min-[360px]:w-[144px] sm:w-[172px]">
              <div ref={options} className="relative flex min-h-0 flex-col gap-1.5 overflow-y-auto overscroll-contain [scrollbar-width:none]">
                {level.map(item => (
                  <button type="button" key={item.key} data-choice={item.key} aria-label={item.label}
                    onClick={() => choose(item, levelKeys)}
                    className={`studio-surface-button flex min-h-11 shrink-0 flex-col overflow-hidden text-left text-xs font-medium ${item.fill ? 'rounded-2xl' : 'rounded-full'}`}>
                    {item.fill && <span aria-hidden="true" className="relative flex aspect-[5/3] w-full items-center justify-center overflow-hidden [&>img]:size-full [&>svg]:size-full">
                      {item.fill}
                      {item.tag && <span className="absolute right-1 top-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] text-white">{item.tag}</span>}
                    </span>}
                    {(!item.hideLabel || !item.fill) && <span className="flex w-full flex-1 items-center gap-1.5 px-2.5 py-1.5 leading-tight [overflow-wrap:anywhere] sm:py-2">
                      {!item.fill && <span aria-hidden="true" className="studio-surface-icon grid size-4 shrink-0 place-items-center [&>svg]:size-4">{item.tag ?? item.icon}</span>}
                      <span className="min-w-0 flex-1">{item.label}</span>
                      {!!item.children?.length && <span className="studio-surface-icon shrink-0"><ChevronRight size={14} aria-hidden="true" /></span>}
                    </span>}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </section>
      {sheetOpen && sheet && createPortal(sheet.sheet({ done: onClose, close: () => setSheetOpen(false) }), document.body)}
    </div>
  )
}
