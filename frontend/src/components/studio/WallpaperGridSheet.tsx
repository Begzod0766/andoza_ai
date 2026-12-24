import { useDismissSwipe } from "@/components/studio/StudioDismiss"
/**
 * WallpaperGridSheet — every wallpaper at once, opened from the middle of the wall's Oboy ring
 * (2026-12-17). The ring turns past five papers at a time and there are ~130 of them: here they are
 * three abreast with their photos, a search by name over them, and one tap puts a paper on the wall.
 *
 * «Barcha devorlarga» at the foot carries the marked paper to every wall. The marked one is the paper
 * already on this wall, or else the last paper picked (`markedId`, worked out by the caller): a tap in
 * the grid acts at once and closes the sheet, as the ring's own first tap acts, so there is no
 * "selected but not yet applied" state here to carry.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { textureThumbProps } from '@/lib/sharedWallTexture'
import { wallpaperName } from '@/lib/wallpaperName'

export type GridWallpaper = {
  id: string | number
  name: string
  url: string
  width_cm?: number | null
  rapport_cm?: number | null
}

/** Folds what a phone keyboard varies — case, the Uzbek o'/g' apostrophes (' ʻ ’ `) — so «gul» finds «Gul». */
function fold(s: string): string {
  return s.toLocaleLowerCase('uz').replace(/[ʻʼ’‘`']/g, "'").replace(/\s+/g, ' ').trim()
}

/**
 * The papers whose shown name holds every word of the query, in their own order. An empty query is
 * all of them. `kindLabel` names a paper with no name of its own (wallpaperName), and is searched as such.
 */
export function filterWallpapers<W extends GridWallpaper>(list: readonly W[], query: string, kindLabel: string): W[] {
  const words = fold(query).split(' ').filter(Boolean)
  if (words.length === 0) return [...list]
  return list.filter((w) => {
    const name = fold(wallpaperName(w.name, kindLabel))
    return words.every((word) => name.includes(word))
  })
}

/** The sheet's rise from below, as the page's other sheets do. */
const SHEET_KEYFRAMES = '@keyframes wpsheetup { from { transform: translateY(24px); opacity: 0.6 } to { transform: none; opacity: 1 } }'

interface Props {
  wallpapers: readonly GridWallpaper[]
  /** The paper «Barcha devorlarga» would carry, outlined in the grid. None: the button is off. */
  markedId?: string | number | null
  onPick: (w: GridWallpaper) => void
  onPickAll: (w: GridWallpaper) => void
  onClose: () => void
}

export default function WallpaperGridSheet({ wallpapers, markedId, onPick, onPickAll, onClose }: Props) {
  const { t } = useTranslation()
  const swipe = useDismissSwipe(onClose)
  const [query, setQuery] = useState('')
  const kind = t('studio.radial.oboy')
  const shown = useMemo(() => filterWallpapers(wallpapers, query, kind), [wallpapers, query, kind])
  const marked = markedId == null ? undefined : wallpapers.find((w) => String(w.id) === String(markedId))
  const title = t('studio.radial.barcha_oboylar')
  // The marked paper in view on opening: among 130 it is usually well below the fold.
  const markedRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { markedRef.current?.scrollIntoView?.({ block: 'center' }) }, [])

  return (
    <div className="fixed inset-0 z-[320] flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} data-testid="wp-grid-backdrop" />
      {/* A fixed height: one that followed the results moved the search field under a typing thumb. */}
      <div className="studio-panel relative flex h-[82vh] flex-col rounded-t-2xl bg-white shadow-2xl animate-[wpsheetup_160ms_ease-out]">
        <div {...swipe} className="touch-none flex items-center gap-2 px-4 pb-2 pt-3">
          <h2 className="flex-1 text-[15px] font-bold text-gray-900">
            {title} <span className="font-semibold text-gray-400">{wallpapers.length}</span>
          </h2>
          <button type="button" onClick={onClose} aria-label={t('studio.radial.yopish')}
            className="-mr-1 flex h-9 w-9 items-center justify-center rounded-full text-gray-500 active:bg-gray-100">
            <X size={20} />
          </button>
        </div>
        <label className="mx-4 mb-2 flex items-center gap-2 rounded-xl bg-gray-100 px-3 py-2">
          <Search size={16} className="shrink-0 text-gray-400" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('studio.radial.oboy_qidirish')}
            aria-label={t('studio.radial.oboy_qidirish')}
            // 16px: a smaller field makes iOS zoom the whole page in on focus.
            className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-gray-400"
          />
        </label>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2" style={{ touchAction: 'pan-y' }}>
          {shown.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500">{t('studio.radial.oboy_topilmadi')}</p>
          ) : (
            <ul className="grid grid-cols-3 gap-2" data-testid="wp-grid">
              {shown.map((w) => {
                const name = wallpaperName(w.name, kind)
                const isMarked = marked && String(marked.id) === String(w.id)
                return (
                  <li key={w.id}>
                    <button type="button" onClick={() => onPick(w)} title={name} ref={isMarked ? markedRef : undefined}
                      className={`block w-full overflow-hidden rounded-xl bg-gray-50 text-left ring-1 active:scale-[0.97] transition-transform ${isMarked ? 'ring-2 ring-brand' : 'ring-black/5'}`}>
                      <img {...textureThumbProps(w.url)} alt="" loading="lazy" draggable={false}
                        className="aspect-square w-full object-cover" />
                      <span className="block truncate px-1.5 py-1 text-[11px] font-semibold text-gray-700">{name}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <div className="border-t border-gray-100 px-4 pt-2" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
          <button type="button" disabled={!marked} onClick={() => marked && onPickAll(marked)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand py-3 text-[14px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-500">
            {marked && <img {...textureThumbProps(marked.url)} alt="" className="h-6 w-6 rounded object-cover ring-1 ring-white/60" />}
            {marked ? t('studio.radial.barcha_devorlarga') : t('studio.radial.barcha_devorlarga_izoh')}
          </button>
        </div>
      </div>
      <style>{SHEET_KEYFRAMES}</style>
    </div>
  )
}
