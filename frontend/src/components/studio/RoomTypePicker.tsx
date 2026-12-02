import { useTranslation } from 'react-i18next'
import { Select } from '@/components/ui/Select'
import { ROOM_TYPES, guessRoomType, isRoomType } from '@/lib/roomType'
import { useRoomStore } from '@/store/roomStore'
import { useRoomTypeChange } from './useRoomTypeChange'

/**
 * The room's kind. Changing it is kept in the store at once and, for a room that is already saved
 * (`roomId`), PATCHed to the server; a failed PATCH puts the previous kind back (unless the person
 * has picked again meanwhile) and says so. A room with no kind shows "not set" with the guess from
 * its name as a hint, so picking that very type saves it.
 *
 * The kind on show is the store's, so the picker is for the store's room only: given the id of a room
 * the store does not hold (the URL has moved on to the next room while it loads), it is disabled, as a
 * pick would PATCH that room with what was read off the other. A failed PATCH is reverted only while
 * the store still holds the room it was for, never onto the room opened since.
 */
export function RoomTypePicker({ roomId, fallback, disabled, themed = false, onPicked, preselectGuess = false }: {
  roomId?: string | null
  /** The guess the AI designer uses while the room has no kind of its own. */
  fallback?: string | null
  disabled?: boolean
  /** Follow the app's day/night theme (only on surfaces that do; the studio sheets are always light). */
  themed?: boolean
  /** Told right after a pick is kept in the store (before any PATCH), e.g. to close a popover. */
  onPicked?: () => void
  /**
   * Show the guess as the picked type while the room has none (marked as a guess, nothing saved):
   * the AI designer already works with it, and "not set" above "Guess: living room" read as two answers.
   */
  preselectGuess?: boolean
}) {
  const { t } = useTranslation()
  const stored = useRoomStore((s) => s.roomType)
  const name = useRoomStore((s) => s.name)
  const { change, otherRoom } = useRoomTypeChange(roomId, onPicked)
  const guess = isRoomType(fallback) ? fallback : guessRoomType(name)
  const shownGuess = preselectGuess && !stored && !!guess

  return (
    <Select
      themed={themed}
      label={t('rooms.type_label')}
      helperText={!stored && guess ? (shownGuess ? t('rooms.type_guess_preselected') : t('rooms.type_guess', { type: t(`rooms.type.${guess}`) })) : undefined}
      value={stored ?? (shownGuess ? guess : '')}
      disabled={disabled || otherRoom}
      onChange={(e) => void change(isRoomType(e.target.value) ? e.target.value : null)}
    >
      <option value="">{t('rooms.type_none')}</option>
      {ROOM_TYPES.map((id) => (
        <option key={id} value={id}>{t(`rooms.type.${id}`)}</option>
      ))}
    </Select>
  )
}
