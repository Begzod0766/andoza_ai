import { useTranslation } from 'react-i18next'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { draftStanding, type RoomDraft, type ServerRoom } from '@/lib/roomDraft'
import { formatSaveTime } from './SaveStatus'

/**
 * The two questions the studio's save asks (tashqi tahlil 01–02, 2026-12-20). Neither closes on
 * Escape or a tap outside: each answer decides which copy of the room is kept, so it is never
 * answered by accident.
 *
 * - `conflict`: the room changed on another device or window since this one read it (409). Nothing is
 *   saved again by itself; the person picks the other copy or theirs, which overwrites it.
 * - `draft`: this device holds edits the server never confirmed. With its copy (`server`) changed since they were
 *   made, perhaps on another device, it says so, and advises to keep that one: restoring goes over it. That the
 *   edits never arrived is said only when it is known (lib/roomDraft draftStanding).
 */
export function RoomSyncDialogs({
  conflict, busy, onOpenTheirs, onKeepMine,
  draft, server = null, onRestoreDraft, onDiscardDraft,
}: {
  conflict: boolean
  busy: boolean
  onOpenTheirs: () => void
  onKeepMine: () => void
  draft: RoomDraft | null
  server?: ServerRoom | null
  onRestoreDraft: () => void
  onDiscardDraft: () => void
}) {
  const { t } = useTranslation()
  const stay = () => {}
  const { changed, maybeSaved } = draft ? draftStanding(draft, server) : { changed: false, maybeSaved: false }
  const restore = (
    <Button variant={changed ? 'soft' : 'primary'} size="md" onClick={onRestoreDraft}>
      {t('studio.page.qoralama_tiklash')}
    </Button>
  )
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
        open={!conflict && draft != null}
        onOpenChange={stay}
        title={t(maybeSaved ? 'studio.page.qoralama_sarlavha_balki' : 'studio.page.qoralama_sarlavha')}
        description={draft ? [
          t(maybeSaved ? 'studio.page.qoralama_balki' : 'studio.page.qoralama_bormagan', { time: formatSaveTime(new Date(draft.editedAt)) }),
          t(changed ? 'studio.page.qoralama_yangilangan' : 'studio.page.qoralama_savol'),
        ].join(' ') : undefined}
        className="max-w-sm"
        hideClose
      >
        <div className="flex flex-col gap-2" data-testid="room-draft-offer">
          {!changed && restore}
          <Button variant={changed ? 'primary' : 'soft'} size="md" onClick={onDiscardDraft}>
            {t('studio.page.qoralama_tashlash')}
          </Button>
          {changed && restore}
        </div>
      </Dialog>
    </>
  )
}
