import { useRoomStore } from '@/store/roomStore'
import type { OwnedStatus } from '@/lib/ownedItems'

/**
 * The owned piece card's three chips. «Almashtiriladi» opens the page's catalog picker;
 * the other two go to the store. Any choice but «Qoladi» lets go of the selection, so the
 * Delete key never reaches a piece the user can no longer see.
 */
export function ownedChoiceHandler(
  id: string,
  onReplaceOwned?: (id: string) => void,
  onDeselect?: () => void,
): (choice: OwnedStatus) => void {
  return (choice) => {
    if (choice !== 'stays') onDeselect?.()
    if (choice === 'replaced') onReplaceOwned?.(id)
    else useRoomStore.getState().setOwnedFurnitureChoice(id, choice)
  }
}
