import { tablesFor } from '@/lib/tabletop'
import { placedFurnitureBoxes } from './nextFurnitureSpot'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Move, RotateCw, Palette, Trash2, Check } from 'lucide-react'
import { useShownFurniture } from '@/hooks/useShownFurniture'
import { useRoomStore } from '@/store/roomStore'
import { isHung } from '@/lib/furnitureMount'
import { FURNITURE_CATALOG } from '@/lib/furnitureCatalog'
import { nudgeFurniture, turnFurnitureQuarter } from './furnitureNudge'

export function FurnitureActions({ id, close }: { id: string; close: () => void }) {
  const { t } = useTranslation()
  const [confirm, setConfirm] = useState(false)
  const [step, setStep] = useState(10)
  const [blocked, setBlocked] = useState(false)
  const [hint, setHint] = useState(false)
  const furniture = useShownFurniture()
  useRoomStore(s => s.catalogFurniture)
  const item = furniture.find(f => f.id === id)
  if (!item) return null
  const state = useRoomStore.getState()
  const tables = item.tabletop ? [] : tablesFor(id, placedFurnitureBoxes(state), furniture, state.ceilingHeight)
  const slots = FURNITURE_CATALOG.find(entry => entry.id === item.furniture_id)?.materialSlots
  const action = 'studio-surface-button studio-surface-icon flex flex-1 min-w-11 min-h-12 flex-col items-center justify-center rounded-xl gap-1 px-1 text-xs font-medium'
  return (
    <div data-testid="furniture-actions" className="studio-panel pointer-events-auto w-full max-w-sm self-center rounded-2xl border border-line bg-card p-1 text-ink shadow-lg">
      {confirm ? (
        <div className="flex gap-2">
          <button type="button" className={action} onClick={() => setConfirm(false)}>{t('common.bekor')}</button>
          <button type="button" className={action + ' studio-glass-danger'} onClick={() => {
            useRoomStore.getState().removeFurniture(id)
            close()
          }}>{t('common.ochirish')}</button>
        </div>
      ) : <>
      {item.tabletop ? <button type="button" className="studio-surface-button w-full min-h-11 rounded-xl text-sm"
        onClick={() => state.setTabletop(id)}>{t('studio.furn.to_floor')}</button>
        : tables.length > 0 && <select className="w-full min-h-11 rounded-lg bg-card-soft px-2 text-sm" value=""
          aria-label={t('studio.furn.on_table')} onChange={e => {
            const b = tables.find(x => x.id === e.target.value)
            if (b?.id && b.h) state.setTabletop(id, { id: b.id, heightMm: Math.round(b.h * 1000) })
          }}>
          <option value="" disabled>{t('studio.furn.on_table')}</option>
          {tables.map((b, i) => <option key={b.id} value={b.id}>{i + 1}. {b.name} · {Math.round(b.h! * 100)} {t('dokon.model.cm')}</option>)}
        </select>}
      {hint && !isHung(item) && <>
        <div className="text-center text-xs" role="status">
          {blocked ? t('studio.furn.blocked') : <>
            {t(item.tabletop ? 'studio.furn.table_mm' : 'studio.furn.room_mm')} · {Math.round(item.tabletop ? item.tabletop.dx ?? 0 : item.x)} / {Math.round(item.tabletop ? item.tabletop.dy ?? 0 : item.y)}
          </>}
        </div>
        <div className="flex items-center gap-1">
          <select className="min-h-11 bg-card text-sm" aria-label={t('studio.furn.step_mm')} value={step} onChange={e => setStep(Number(e.target.value))}>
            {[1, 10, 100].map(n => <option key={n} value={n}>{n} {t('studio.furn.mm_label')}</option>)}
          </select>
          {['−X', '+X', '−Z', '+Z'].map((label, i) =>
            <button type="button" className={action} key={label}
              onClick={() => setBlocked(!nudgeFurniture(id, [-step, step, 0, 0][i], [0, 0, -step, step][i]))}>{label}</button>)}
        </div>
      </>}
      {hint && !item.tabletop && <p role="status" className="px-2 py-1 text-center text-sm">{t('studio.furn.drag_selected')}</p>}
      <div className="flex items-center gap-1">
        <button type="button" className={action} aria-expanded={hint} onClick={() => setHint(!hint)}>
          <Move size={19} />{t('studio.furn.move')}
        </button>
        {!item.tabletop && !isHung(item) && <button type="button" className={action} onClick={() => turnFurnitureQuarter(id)}>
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
        <button type="button" className={action + ' studio-glass-danger'} onClick={() => setConfirm(true)}>
          <Trash2 size={19} />{t('common.ochirish')}
        </button>
        <button type="button" className="studio-surface-button studio-surface-icon grid size-11 shrink-0 place-items-center rounded-xl"
          aria-label={t('studio.three_d.siljitish_tayyor')} onClick={close}><Check size={20} /></button>
      </div>
      </>}
    </div>
  )
}
