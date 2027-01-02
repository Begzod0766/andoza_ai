import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { draftStanding, isOwnSave, readRoomDraft, type RoomDraft, type ServerRoom } from '@/lib/roomDraft'
import { formatSaveTime } from './SaveStatus'

/** Keep the advice, button order and write precondition together for the lifetime of this prompt. */
type Question = ReturnType<typeof draftStanding> & { draft: RoomDraft; expected: string | null }
export function useDraftQuestion(draft: RoomDraft | null, copy: ServerRoom | undefined, fetching: boolean) {
  const [question, setQuestion] = useState<Question | null>(null)
  if (question?.draft === draft) return question
  // With a cached room, wait for the first read. A refetch AFTER opening must never swap the buttons.
  const next = draft && !fetching
    ? { draft, ...draftStanding(draft, copy), expected: copy?.updated_at ?? draft.baseUpdatedAt }
    : null
  if (next !== question) setQuestion(next)
  return next
}

/** Accept a late confirmation of the same tab's earlier save, but never silently overwrite another edit. */
export function restoreVersion(question: Question | null, draft: RoomDraft, server: ServerRoom | null) {
  if (server?.updated_at && (isOwnSave(server, draft.sent) ||
    (readRoomDraft(draft.userId, draft.roomId)?.baseUpdatedAt === server.updated_at && draft.baseUpdatedAt !== server.updated_at))) return server.updated_at
  return question?.expected ?? draft.baseUpdatedAt
}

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
  draft: question, onRestoreDraft, onDiscardDraft,
}: {
  conflict: boolean
  busy: boolean
  onOpenTheirs: () => void
  onKeepMine: () => void
  draft: Question | null
  onRestoreDraft: () => void
  onDiscardDraft: () => void
}) {
  const { t } = useTranslation()
  const stay = () => {}
  const { changed, maybeSaved, draft } = question ?? { changed: false, maybeSaved: false, draft: null }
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
