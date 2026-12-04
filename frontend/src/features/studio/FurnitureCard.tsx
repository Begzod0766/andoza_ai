import { forwardRef } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDecimal } from '@/lib/utils'
import { fixtureDisplayName } from '@/lib/fixtureName'
import { intlLocale } from '@/i18n'

/**
 * What a selected model is — name, footprint, price — floating over it, and its «Burish» button
 * (phone QA 2026-12-03 K9: it turned only with a two-finger twist, which nobody found). Deleting is
 * not offered here: it is a press and hold on the model itself, far harder to hit by accident than a
 * red button under the thumb throughout a drag. A piece hung on a wall faces the room from it and is
 * not turned, so it gets no `onTurn`.
 */
export const FurnitureCard = forwardRef<HTMLDivElement, {
  name: string
  widthM: number
  depthM: number
  priceUzs: number | null
  onTurn?: () => void
}>(function FurnitureCard({ name, widthM, depthM, priceUzs, onTurn }, ref) {
  const { t } = useTranslation()
  return (
    <div
      ref={ref}
      // The hold-to-delete menu keeps off this card (QA re-check R14), see holdMenuSide.
      data-hold-avoid=""
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        pointerEvents: 'all', background: 'white', borderRadius: 12, padding: '10px 12px', minWidth: 150,
        boxShadow: '0 6px 20px rgba(0,0,0,.18)', whiteSpace: 'nowrap', textAlign: 'center',
      }}
    >
      <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#111827' }}>{fixtureDisplayName(name, t)}</p>
      <p style={{ margin: '2px 0 0', fontSize: 11, color: '#6B7280' }}>
        {formatDecimal(widthM, 2)} × {formatDecimal(depthM, 2)} m
        {priceUzs != null && ` · ${t('studio.shared.price_som', { price: priceUzs.toLocaleString(intlLocale()) })}`}
      </p>
      {onTurn && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onTurn() }}
          className="mt-1.5 inline-flex h-9 items-center gap-1.5 rounded-full bg-brand/10 px-3 text-[12px] font-bold text-brand active:scale-95"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
          {t('studio.furn.turn')}
        </button>
      )}
    </div>
  )
})
