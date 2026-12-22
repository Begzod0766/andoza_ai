import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useRoomStore } from '@/store/roomStore'
import type { PlumbingPoint, RoomGeometry } from '@/store/types'
import { pipeCost } from '@/lib/pipeCost'
import { pipeScheme, routeOf } from '@/lib/pipeScheme'
import type { RiserAt } from '@/lib/plumbingRuns'
import { formatUZS } from '@/lib/utils'

interface Props {
  geometry: RoomGeometry
  points: readonly PlumbingPoint[]
  riser: RiserAt
}

/** Use the same rate card and scheme as PipeCard. A full estimate reads the last
 * saved room, so it would report stale amounts during dragging and autosave. */
export function PlumbingEstimate({ geometry, points, riser }: Props) {
  const { t } = useTranslation()
  const room = useRoomStore(s => s.roomId)
  const prices = useRoomStore(s => s.plumbingPrices)
  const design = useRoomStore(s => s.designState)
  if (!prices) return points.length ? (
    <p className="text-xs text-ink-muted">{t('plumbingEstimate.unavailable')}</p>
  ) : null

  const route = routeOf(design)
  const scheme = pipeScheme(geometry, riser, points, design.waterScheme === 'collector', route)
  const amount = pipeCost(scheme, prices, {
    pipesInWall: design.pipesInWall !== false,
    waterTrunkInFloor: route.waterTrunk === 'floor',
  })
  return <PipeSubtotal key={room} amount={amount} empty={!points.length} />
}

function PipeSubtotal({ amount, empty }: { amount: number; empty: boolean }) {
  const { t } = useTranslation()
  const [initial] = useState(amount)
  const delta = amount - initial
  if (empty && !initial) return null
  return (
    <div aria-live="polite" aria-atomic="true" className="rounded-xl bg-card-soft px-3 py-2 text-xs text-ink">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span>{t('plumbingEstimate.label')}</span>
        <strong className="whitespace-nowrap text-sm tabular-nums">{formatUZS(amount)}</strong>
      </div>
      {delta !== 0 && (
        <p className="mt-1 text-ink-muted">
          {t('plumbingEstimate.change', { value: (delta > 0 ? '+' : '−') + formatUZS(Math.abs(delta)) })}
        </p>
      )}
    </div>
  )
}
