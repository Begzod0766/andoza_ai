import { useTranslation } from 'react-i18next'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { formatSaveTime } from './SaveStatus'

/**
 * The two questions the studio's save asks (tashqi tahlil 01–02, 2026-12-20). Neither closes on
 * Escape or a tap outside: each answer decides which copy of the room is kept, so it is never
 * answered by accident.
 *
 * - `conflict`: the room changed on another device or window since this one read it (409). Nothing is
 *   saved again by itself; the person picks the other copy or theirs, which overwrites it.
 * - `draftAt`: this device holds edits the server never confirmed. With its copy saved after them (`serverAt`),
 *   perhaps on another device, it says so: restoring goes over that.
 */
export function RoomSyncDialogs({
  conflict, busy, onOpenTheirs, onKeepMine,
  draftAt, serverAt = null, onRestoreDraft, onDiscardDraft,
}: {
  conflict: boolean
  busy: boolean
  onOpenTheirs: () => void
  onKeepMine: () => void
  draftAt: number | null
  serverAt?: number | null
  onRestoreDraft: () => void
  onDiscardDraft: () => void
}) {
  const { t } = useTranslation()
  const stay = () => {}
  return (
    <>
      <Dialog
        open={conflict}
        onOpenChange={stay}
        title={t('studio.page.konflikt_sarlavha')}
        description={t('studio.page.konflikt_matn')}
        className="max-w-sm"
        hideClose
      >
        <div className="flex flex-col gap-2" data-testid="room-conflict">
          <Button variant="primary" size="md" loading={busy} disabled={busy} onClick={onOpenTheirs}>
            {t('studio.page.konflikt_ularniki')}
          </Button>
          <Button variant="soft" size="md" disabled={busy} onClick={onKeepMine}>
            {t('studio.page.konflikt_meniki')}
          </Button>
        </div>
      </Dialog>
      <Dialog
        open={!conflict && draftAt != null}
        onOpenChange={stay}
        title={t('studio.page.qoralama_sarlavha')}
        description={draftAt != null ? [
          t('studio.page.qoralama_matn', { time: formatSaveTime(new Date(draftAt)) }),
          ...(serverAt != null && serverAt > draftAt ? [t('studio.page.qoralama_yangiroq', { time: formatSaveTime(new Date(serverAt)) })] : []),
        ].join(' ') : undefined}
        className="max-w-sm"
        hideClose
      >
        <div className="flex flex-col gap-2" data-testid="room-draft-offer">
          <Button variant="primary" size="md" onClick={onRestoreDraft}>
            {t('studio.page.qoralama_tiklash')}
          </Button>
          <Button variant="soft" size="md" onClick={onDiscardDraft}>
            {t('studio.page.qoralama_tashlash')}
          </Button>
        </div>
      </Dialog>
    </>
  )
}
