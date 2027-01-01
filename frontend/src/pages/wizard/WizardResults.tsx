import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  useRoomStore,
  computeFloorArea,
  computeNetWallArea,
  computePerimeter,
  computeOpeningsCount,
} from '@/store/roomStore'
import type { RoomGeometry } from '@/store/roomStore'
import { MetricCard } from '@/components/ui/MetricCard'
import { Button } from '@/components/ui/Button'
import { newRoomStudioPath } from '@/lib/phases'

/** Why the room is not on the server: it was not reached, or it does not take the sizes. */
export type SaveFailure = false | 'unsent' | 'refused'

/** The room did not reach the server, or was refused there for its sizes, in `wrongWall` if that is known. */
export function SaveFailedNote({ failure, wrongWall, children }: { failure: SaveFailure; wrongWall?: string | null; children?: React.ReactNode }) {
  const { t } = useTranslation()
  return (
    <div role="alert" className="rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm text-ink">
      <p className="font-semibold">{t('wizard.saqlanmadi')}</p>
      <p className="mt-1 text-ink-muted">
        {failure !== 'refused' ? t('wizard.saqlanmadi_izoh')
          : wrongWall ? t('wizard.rad_etildi_devor', { devor: wrongWall })
          : t('wizard.rad_etildi')}
      </p>
      {children}
    </div>
  )
}

interface WizardResultsProps {
  roomId: string | null
  geometry: RoomGeometry
  ceilingHeight: number
  saving: boolean
  saveFailed: SaveFailure
  /** The wall with a door or a window that the server does not take. */
  wrongWall: string | null
  onRetrySave(): void
  /** To the walls, to put the sizes right. */
  onBack(): void
  /** Settles once the next room is begun, or this one could not be saved. */
  onNewRoom(): Promise<void>
}

/** The last step: the sizes entered, and where to go from here. */
export function WizardResults({ roomId, geometry, ceilingHeight, saving, saveFailed, wrongWall, onRetrySave, onBack, onNewRoom }: WizardResultsProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [waiting, setWaiting] = React.useState(false)

  const floorMm2 = computeFloorArea(geometry)
  const wallMm2 = computeNetWallArea(geometry, ceilingHeight)
  const perimMm = computePerimeter(geometry)
  const openings = computeOpeningsCount(geometry)

  return (
    <div className="space-y-5">
      {/* Success animation */}
      <motion.div
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 300, damping: 20 }}
        className="flex justify-center"
      >
        <div className="w-16 h-16 rounded-full bg-success/15 flex items-center justify-center">
          <svg className="w-8 h-8 text-success" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>
      </motion.div>

      <div className="text-center">
        <h2 className="text-xl font-extrabold text-ink">{saveFailed ? t('wizard.olchamlar_tayyor') : t('wizard.olchamlar_saqlandi')}</h2>
        <p className="text-sm text-muted mt-1">
          {saveFailed ? t('wizard.xona_yozilmadi') : t('wizard.xona_qayd')}
        </p>
      </div>

      {/* Metric cards 2×2 */}
      <motion.div
        className="grid grid-cols-2 gap-3"
        initial="hidden"
        animate="visible"
        variants={{
          hidden: {},
          visible: { transition: { staggerChildren: 0.12 } },
        }}
      >
        {[
          { label: t('wizard.pol_maydoni'), value: floorMm2 / 1e6, unit: t('common.m2'), decimals: 1 },
          { label: t('wizard.devor_maydoni'), value: wallMm2 / 1e6, unit: t('common.m2'), decimals: 1 },
          { label: t('wizard.perimetr'), value: perimMm / 1000, unit: t('wizard.metr'), decimals: 1 },
          { label: t('wizard.teshiklar'), value: openings, unit: t('wizard.birlik_ta'), decimals: 0 },
        ].map((card) => (
          <motion.div
            key={card.label}
            variants={{
              hidden: { y: 16, opacity: 0 },
              visible: { y: 0, opacity: 1, transition: { duration: 0.4 } },
            }}
          >
            <MetricCard
              label={card.label}
              value={card.value}
              unit={card.unit}
              decimals={card.decimals}
              themed
            />
          </motion.div>
        ))}
      </motion.div>

      {saveFailed && (
        <SaveFailedNote failure={saveFailed} wrongWall={wrongWall}>
          <div className="mt-3 flex gap-2">
            {/* Refused for its sizes, it is refused again. */}
            {saveFailed !== 'refused' && (
              <Button size="sm" onClick={onRetrySave} disabled={saving}>
                {saving ? t('wizard.saqlanmoqda') : t('common.qayta_urinish')}
              </Button>
            )}
            <Button size="sm" variant={saveFailed === 'refused' ? undefined : 'soft'} onClick={onBack} disabled={saving}>
              {t('wizard.ortga')}
            </Button>
          </div>
        </SaveFailedNote>
      )}

      {/* CTA buttons */}
      <div className="flex flex-col gap-3 pt-2">
        <Button
          size="lg"
          className="w-full"
          onClick={() => roomId && navigate(newRoomStudioPath(roomId, useRoomStore.getState().roomType))}
          disabled={!roomId || saving || !!saveFailed}
        >
          {t('wizard.bezashni_boshlash')}
        </Button>
        <Button
          size="lg"
          variant="soft"
          className="w-full"
          onClick={() => roomId && navigate(`/smeta/${roomId}`)}
          disabled={!roomId || saving || !!saveFailed}
        >
          {t('wizard.smeta_korish')}
        </Button>
        <button
          onClick={() => { setWaiting(true); void onNewRoom().finally(() => setWaiting(false)) }}
          disabled={waiting}
          className="w-full py-2 text-sm text-ink-muted transition-colors hover:text-ink"
        >
          {waiting ? t('wizard.saqlanmoqda') : t('wizard.yangi_xona')}
        </button>
      </div>
    </div>
  )
}
