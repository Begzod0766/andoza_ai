import { forwardRef } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDecimal } from '@/lib/utils'
import { useFixtureName } from '@/hooks/useFixtureName'
import { intlLocale } from '@/i18n'
import type { OwnedStatus } from '@/lib/ownedItems'

const OWNED_CHOICES: readonly OwnedStatus[] = ['stays', 'replaced', 'removed']

/**
 * What a selected model is — name, footprint, price — floating over it, and its «Burish» button
 * (phone QA 2026-12-03 K9: it turned only with a two-finger twist, which nobody found). Deleting is
 * not offered here: it is a press and hold on the model itself, far harder to hit by accident than a
 * red button under the thumb throughout a drag. A piece hung on a wall faces the room from it and is
 * not turned, so it gets no `onTurn`.
 *
 * A piece the room already had (from the scan, `owned`) is marked «Sizniki», costs nothing in the
 * estimate, and offers the owner's three choices: Qoladi / Almashtiriladi / Olib tashlanadi.
 */
export const FurnitureCard = forwardRef<HTMLDivElement, {
  name: string
  widthM: number
  depthM: number
  estimated?: boolean
  priceIncomplete?: boolean
  priceUzs: number | null
  onTurn?: () => void
  /** The owned piece's current choice; null/undefined for an ordinary piece. */
  owned?: OwnedStatus | null
  onOwnedChoice?: (c: OwnedStatus) => void
}>(function FurnitureCard({ name, widthM, depthM, priceUzs, estimated, priceIncomplete, onTurn, owned, onOwnedChoice }, ref) {
  const { t } = useTranslation()
  const named = useFixtureName()
  return (
    <div
      ref={ref}
      // The hold-to-delete menu keeps off this card (QA re-check R14), see holdMenuSide.
      data-hold-avoid=""
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        pointerEvents: owned || onTurn ? 'all' : 'none', background: 'white', borderRadius: 12, padding: '10px 12px', minWidth: 150,
        boxShadow: '0 6px 20px rgba(0,0,0,.18)', whiteSpace: 'nowrap', textAlign: 'center',
      }}
    >
      <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#111827' }}>
        {named(name)}
        {owned && (
          <span className="ml-1.5 inline-block rounded-full bg-emerald-100 px-2 py-0.5 align-middle text-[10px] font-bold text-emerald-700">
            {t('studio.scan_review.owned')}
          </span>
        )}
      </p>
      <p style={{ margin: '2px 0 0', fontSize: 11, color: '#6B7280' }}>
        {formatDecimal(widthM, 2)} × {formatDecimal(depthM, 2)} m
        {owned
          ? ` · ${t('studio.furn.owned_no_purchase')}`
          : priceUzs != null && ` · ${estimated ? '≈ ' : ''}${t('studio.shared.price_som', { price: priceUzs.toLocaleString(intlLocale()) })}`}
        {priceIncomplete && <span className="block">{t(priceUzs == null ? 'studio.mebel.made_no_price' : 'studio.mebel.made_price_partial')}</span>}
      </p>
      {owned && (
        <div role="group" aria-label={t('studio.scan_review.owned')} className="mt-1.5 flex gap-1 rounded-full bg-gray-100 p-0.5">
          {OWNED_CHOICES.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={owned === c}
              onClick={(e) => { e.stopPropagation(); onOwnedChoice?.(c) }}
              className={`h-11 flex-1 rounded-full px-2 text-[11px] font-bold active:scale-95 ${
                owned === c ? 'bg-white text-brand shadow-sm' : 'text-gray-600'
              }`}
            >
              {t(`studio.scan_review.choice.${c}`)}
            </button>
          ))}
        </div>
      )}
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
