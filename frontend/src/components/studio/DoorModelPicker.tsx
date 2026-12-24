import { useTranslation } from 'react-i18next'
import { useRoomStore } from '@/store/roomStore'
import type { WallElement } from '@/store/types'
import { doorModelId, doorModelStyle } from '@/lib/doorModel'
import { intlLocale } from '@/i18n'

export function DoorModelPicker({ wallId, el }: { wallId: string; el: WallElement }) {
  const { t } = useTranslation()
  const catalog = useRoomStore(s => s.catalogFurniture)
  const update = useRoomStore(s => s.updateElement)
  const models = catalog.filter(f => f.category === 'eshik' && f.store_id && f.glb_url)
  const selected = doorModelId(el.styleId)
  return <section className="mt-3">
    <div className="flex items-center justify-between">
      <h3 className="text-sm font-semibold text-gray-800">{t('studio.opening.model_door')}</h3>
      {selected && <button className="min-h-11 text-sm text-red-700" onClick={() => update(wallId, el.id, { styleId: undefined })}>{t('studio.opening.shop_clear')}</button>}
    </div>
    {!selected && !models.length && <p className="text-xs text-gray-600">{t('studio.opening.model_empty')}</p>}
    {selected && !models.some(m => m.id === selected) && <p role="status" className="text-xs text-gray-600">{t('studio.opening.model_missing')}</p>}
    <div className="flex gap-2 overflow-x-auto py-2">
      {models.map(m => <button key={m.id} aria-pressed={selected === m.id}
        onClick={() => update(wallId, el.id, { styleId: doorModelStyle(m.id) })}
        className="w-36 shrink-0 rounded-xl border p-2 text-left text-xs text-gray-800 aria-pressed:border-blue-600 aria-pressed:bg-blue-50">
        {m.thumbnail_url && <img src={m.thumbnail_url} loading="lazy" alt="" className="h-20 w-full object-contain" />}
        <strong className="block break-words">{m.name_uz}</strong>
        <span className="block">{m.store_name}</span>
        {m.price_estimated && m.price_uzs != null && "≈ "}{m.price_uzs != null && new Intl.NumberFormat(intlLocale(), { style: 'currency', currency: 'UZS', maximumFractionDigits: 0 }).format(m.price_uzs)}
      </button>)}
    </div>
  </section>
}
