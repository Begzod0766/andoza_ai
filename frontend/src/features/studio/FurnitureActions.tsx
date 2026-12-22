import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Move, RotateCw, Palette, Trash2, Check } from 'lucide-react'
import { useRoomStore } from '@/store/roomStore'
import { isHung } from '@/lib/furnitureMount'
import { FURNITURE_CATALOG } from '@/lib/furnitureCatalog'
import { turnFurnitureQuarter } from './furnitureNudge'

export function FurnitureActions({ id, close }: { id: string; close: () => void }) {
  const { t } = useTranslation()
  const [confirm, setConfirm] = useState(false)
  const [hint, setHint] = useState(false)
  const item = useRoomStore(s => s.furniture.find(f => f.id === id))
  if (!item) return null
  const slots = FURNITURE_CATALOG.find(entry => entry.id === item.furniture_id)?.materialSlots
  const action = 'flex flex-1 min-w-11 min-h-12 flex-col items-center justify-center rounded-xl gap-1 px-1 text-xs font-medium active:bg-brand/10'
  return (
    <div data-testid="furniture-actions" className="pointer-events-auto w-full max-w-sm self-center rounded-2xl border border-line bg-card p-1 text-ink shadow-lg">
      {confirm ? (
        <div className="flex gap-2">
          <button type="button" className={action} onClick={() => setConfirm(false)}>{t('common.bekor')}</button>
          <button type="button" className={action + ' bg-red-600 text-white'} onClick={() => {
            useRoomStore.getState().removeFurniture(id)
            close()
          }}>{t('common.ochirish')}</button>
        </div>
      ) : <>
      {hint && <p role="status" className="px-2 py-1 text-center text-sm">{t('studio.furn.drag_selected')}</p>}
      <div className="flex items-center gap-1">
        <button type="button" className={action + ' bg-brand/10 text-accent'} aria-expanded={hint} onClick={() => setHint(!hint)}>
          <Move size={19} />{t('studio.furn.move')}
        </button>
        {!isHung(item) && <button type="button" className={action} onClick={() => turnFurnitureQuarter(id)}>
          <RotateCw size={19} />{t('studio.furn.turn')}
        </button>}
        <label className={action + ' relative cursor-pointer'}>
          <Palette size={19} />{t('studio.radial.rang')}
          <input type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            value={item.colorOverrides?.[slots?.[0]?.name ?? '*'] ?? '#ffffff'}
            onChange={e => {
              const color = e.currentTarget.value
              const names = slots?.length ? slots.map(slot => slot.name) : ['*']
              useRoomStore.getState().setFurnitureColors(id, { ...item.colorOverrides, ...Object.fromEntries(names.map(name => [name, color])) })
            }} />
        </label>
        <button type="button" className={action + ' text-red-600 dark:text-red-300'} onClick={() => setConfirm(true)}>
          <Trash2 size={19} />{t('common.ochirish')}
        </button>
        <button type="button" className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand text-white"
          aria-label={t('studio.three_d.siljitish_tayyor')} onClick={close}><Check size={20} /></button>
      </div>
      </>}
    </div>
  )
}
