import * as React from 'react'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import { addFromCorner, uploadPick } from '@/features/studio/placeAt'
import { sizeLabelM } from '@/features/studio/placedSize'
import { intlLocale } from '@/i18n'
import { emptyMadeModel } from '@/lib/api'
import { FurnitureSymbol } from '@/lib/catalogIcons'
import { restoreModel, useFailedModels } from '@/lib/restoreModel'
import { deleteModelFromDb } from '@/lib/modelDb'
import { useShownFurniture } from '@/hooks/useShownFurniture'
import { useRoomStore } from '@/store/roomStore'
import type { UserFurnitureEntry } from '@/store/types'

/**
 * The cards of the pieces made on /mebel, for the Mebel panel's grid. A piece is placed here and taken off
 * the Studio; its name, size, price and look are its project's, so the card has nothing to change them with.
 */
export function MadePieces({ pieces }: { pieces: readonly UserFurnitureEntry[] }) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const { toast } = useToast()
  const furniture = useShownFurniture()
  const failed = useFailedModels()
  const [removing, setRemoving] = React.useState<string | null>(null)

  async function remove(piece: UserFurnitureEntry) {
    const yes = await confirm({
      title: t('studio.mebel.made_remove_title', { name: piece.name }),
      description: `${t('studio.mebel.made_remove_rooms')} ${t(piece.mebelProjectId ? 'studio.mebel.made_remove_back' : 'studio.mebel.made_remove_gone')}`,
      confirmLabel: t('common.ochirish'),
      destructive: true,
    })
    if (!yes) return
    setRemoving(piece.id)
    try {
      await emptyMadeModel(piece.serverId ?? piece.id, piece.version)
      takeOffShelf(piece)
    } catch {
      toast({ variant: 'error', title: t('studio.mebel.made_remove_failed') })
    } finally {
      setRemoving(null)
    }
  }

  return pieces.map((piece) => {
    const count = furniture.filter((f) => f.furniture_id === piece.id).length
    const price = piece.priceUzs == null ? null : t('studio.shared.price_som', { price: piece.priceUzs.toLocaleString(intlLocale()) })
    return (
      <div key={piece.id} data-made-piece
        className={`relative flex flex-col overflow-hidden rounded-xl border-2 ${count > 0 ? 'border-brand shadow-sm' : 'border-line'}`}>
        <div className="flex h-20 items-center justify-center overflow-hidden bg-gradient-to-br from-gray-50 to-gray-100">
          {piece.thumbnailUrl
            ? <img src={piece.thumbnailUrl} alt="" className="h-full w-full object-contain" />
            : <FurnitureSymbol emoji={piece.emoji} size={36} strokeWidth={1.5} className="text-ink-muted" />}
        </div>
        {!piece.modelPath && (failed.has(piece.blobId)
          ? <button type="button" className="absolute top-3 inset-x-1 min-h-11 rounded-lg bg-card px-1 text-xs font-semibold text-accent"
              onClick={() => void restoreModel(piece).then(ok => {
                if (!ok) toast({ variant: 'error', title: t('studio.mebel.made_unavailable') })
              })}>{t('studio.mebel.made_retry')}</button>
          : <span className="absolute right-1 top-1 rounded bg-warn/15 px-1 text-[9px] text-warn">{t('studio.mebel.uploading')}</span>)}
        {count > 0 && <span className="absolute left-1 top-1 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">{count}×</span>}
        <div className="flex-1 px-2 py-1.5">
          <p className="line-clamp-2 text-[11px] font-semibold leading-tight text-ink">{piece.name}</p>
          <p className="mt-0.5 text-[10px] text-ink-muted">{sizeLabelM(piece.sizeM)}</p>
          <p className="mt-0.5 text-[10px] font-medium text-ink">
            {price ?? t('studio.mebel.made_no_price')}
            {price && piece.priceIncomplete && <span className="block font-normal text-ink-muted">{t('studio.mebel.made_price_partial')}</span>}
          </p>
        </div>
        <div className="flex border-t border-line">
          <button type="button" disabled={!piece.modelPath} onClick={() => addFromCorner(uploadPick(piece), null)}
            className="min-h-11 flex-1 py-1.5 text-sm font-bold text-accent hover:bg-brand/5 disabled:cursor-not-allowed disabled:opacity-40">
            {t('studio.add.add_plus')}
          </button>
          <button type="button" disabled={removing === piece.id} onClick={() => void remove(piece)}
            aria-label={t('studio.mebel.made_remove', { name: piece.name })} title={t('studio.mebel.made_remove', { name: piece.name })}
            className="inline-flex min-h-11 min-w-11 items-center justify-center border-l border-line px-2 text-xs text-red-600 hover:text-red-700 dark:text-red-300">
            {removing === piece.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : '✕'}
          </button>
        </div>
      </div>
    )
  })
}

/** Emptied on the server: it is off the shelf too, and every room that holds it knows it is empty. The copies
 *  placed there keep their places, so a piece sent again is back where it stood. */
function takeOffShelf(piece: UserFurnitureEntry) {
  const s = useRoomStore.getState()
  // The list read again meanwhile may have taken it off already; signed out, the shelf is nobody's.
  if (!s.shelfOwner || !s.userFurniture.some((e) => e.id === piece.id)) return
  const version = (piece.version ?? 1) + 1
  if (s.userFurniture.some(e => e.id === piece.id && (e.version ?? 0) > version)) return
  s.setShelf({
    userFurniture: s.userFurniture.filter(e => e.id !== piece.id), emptyMade: [...s.emptyMade, piece.id],
    emptyVersions: { ...s.emptyVersions, [piece.id]: version }, shelfOwner: s.shelfOwner,
  })
  void deleteModelFromDb(piece.blobId).catch(() => {})
}
