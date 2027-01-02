import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { List, X } from 'lucide-react'
import { useShownFurniture } from '@/hooks/useShownFurniture'
import { useRoomStore } from '@/store/roomStore'
import { isHidden } from '@/lib/ownedItems'
import { FURNITURE_CATALOG } from '@/lib/furnitureCatalog'

export function RoomItemPicker({ pick }: { pick: (id: string) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const items = useShownFurniture().filter(f => !isHidden(f))
  const catalog = useRoomStore(s => s.catalogFurniture)
  const user = useRoomStore(s => s.userFurniture)
  if (!items.length) return null
  const rows = open ? items.map((f, i) => ({
    id: f.id, index: i + 1,
    name: user.find(c => c.id === f.furniture_id)?.name ??
      catalog.find(c => c.id === f.furniture_id)?.name_uz ??
      FURNITURE_CATALOG.find(c => c.id === f.furniture_id)?.name ?? f.name ?? f.furniture_id,
  })).filter(r => r.name.toLowerCase().includes(query.trim().toLowerCase())) : []
  return (
    <div className="pointer-events-auto absolute bottom-0 left-0 text-ink"
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}>
      <button type="button" aria-expanded={open} aria-label={t('studio.furn.items')}
        className="studio-surface-button studio-surface-icon flex min-h-11 items-center gap-1 rounded-full px-3 text-sm"
        onClick={() => { setQuery(''); setOpen(!open) }}>
        {open ? <X size={18} /> : <List size={18} />}{items.length}
      </button>
      {open && <section className="studio-panel absolute bottom-14 left-0 flex max-h-[46dvh] w-[min(20rem,90vw)] flex-col rounded-2xl border border-line bg-card p-2 shadow-xl">
        <input type="search" value={query} onChange={e => setQuery(e.target.value)}
          className="min-h-11 rounded-xl bg-brand/10 px-3 text-base"
          aria-label={t('studio.furn.search_items')} placeholder={t('studio.furn.search_items')} />
        <div className="flex flex-col gap-1 overflow-y-auto overscroll-contain">
          {!rows.length && <p className="p-3 text-sm">{t('studio.furn.no_matches')}</p>}
          {rows.map(r => <button key={r.id} type="button" className="studio-surface-button block min-h-11 w-full rounded-xl px-2 text-left text-sm"
            onClick={() => { setOpen(false); pick(r.id) }}>{r.index}. {r.name}</button>)}
        </div>
      </section>}
    </div>
  )
}
