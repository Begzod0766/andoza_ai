import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { useRoomStore } from '@/store/roomStore'
import type { WallElement } from '@/store/types'
import { doorModelId, doorModelStyle } from '@/lib/doorModel'
import { clearShopPick } from '@/lib/shopOpenings'
import { intlLocale } from '@/i18n'

// These catalog entries have only a name_uz. Preserve seller names verbatim otherwise.
export function localizedDoorName(name: string, t: import('i18next').TFunction) {
  switch (name) {
    case 'Oynali to‘q eshik': return t('studio.opening.dark_glass')
    case 'Oq panelli eshik': return t('studio.opening.white_panel')
    case 'Oq tekis eshik': return t('studio.opening.white_flush')
    case 'Jigarrang panelli eshik': return t('studio.opening.brown_panel')
    default: return name
  }
}

export function DoorModelPicker({ wallId, el }: { wallId: string; el: WallElement }) {
  const { t } = useTranslation()
  const filterId = 'door-bg-' + useId().replace(/:/g, '')
  const catalog = useRoomStore(s => s.catalogFurniture)
  const update = useRoomStore(s => s.updateElement)
  const models = catalog.filter(f => f.category === 'eshik' && f.store_id && f.glb_url)
  const selected = doorModelId(el.styleId)
  return <section className="mt-3">
    <div className="flex items-center justify-between">
      <h3 className="text-sm font-semibold text-gray-800">{t('studio.opening.model_door')}</h3>
      {selected && <button className="min-h-11 text-sm text-red-700" onClick={() => update(wallId, el.id, { styleId: undefined })}>{t('studio.opening.clear_model')}</button>}
    </div>
    {!selected && !models.length && <p className="text-xs text-gray-600">{t('studio.opening.model_empty')}</p>}
    {selected && !models.some(m => m.id === selected) && <p role="status" className="text-xs text-gray-600">{t('studio.opening.model_missing')}</p>}
    {/* Neutralise the violet preview backdrop while retaining warm wood and white panels. */}
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      <defs>
        <filter id={filterId} colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="0 0 0 0 .94  0 0 0 0 .95  0 0 0 0 .97  -10 0 10 0 -.35" />
          <feComposite in2="SourceGraphic" operator="over" />
        </filter>
      </defs>
    </svg>
    <div className="flex gap-2 overflow-x-auto py-2">
      {models.map(m => <button key={m.id} aria-pressed={selected === m.id}
        onClick={() => update(wallId, el.id, { ...clearShopPick(), styleId: doorModelStyle(m.id) })}
        className="relative flex w-36 shrink-0 flex-col gap-1 rounded-2xl border border-slate-200 bg-white p-2 text-left text-xs text-gray-800 aria-pressed:border-blue-600 aria-pressed:bg-blue-50">
        {selected === m.id && <span aria-hidden="true" className="absolute right-1 top-1 z-10 grid h-6 w-6 place-items-center rounded-full bg-blue-600 text-white">✓</span>}
        {m.thumbnail_url && <img src={m.thumbnail_url} loading="lazy" style={{ filter: `url(#${filterId})` }} alt="" className="h-24 w-full rounded-xl bg-slate-100 object-contain" />}
        <strong className="block break-words">{localizedDoorName(m.name_uz, t)}</strong>
        <span className="block text-slate-500">{m.store_name}</span>
        <span className="mt-auto font-semibold text-blue-700">{m.price_estimated && m.price_uzs != null && "≈ "}{m.price_uzs != null && new Intl.NumberFormat(intlLocale(), { style: 'currency', currency: 'UZS', maximumFractionDigits: 0 }).format(m.price_uzs)}</span>
      </button>)}
    </div>
  </section>
}
