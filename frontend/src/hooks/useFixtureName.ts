import { useTranslation } from 'react-i18next'
import { fixtureDisplayName } from '@/lib/fixtureName'
import { isMade } from '@/lib/userShelf'
import { useRoomStore } from '@/store/roomStore'

/** A piece's name as the reader is told it: a fixture's in their language (lib/fixtureName), and that of a piece made on
 *  /mebel in the user's own words, for «Moyka osti» is no sink. */
export function useFixtureName(): (name: string) => string {
  const { t } = useTranslation()
  const shelf = useRoomStore((s) => s.userFurniture)
  return (name) => (shelf.some((e) => isMade(e) && e.name === name) ? name : fixtureDisplayName(name, t))
}
