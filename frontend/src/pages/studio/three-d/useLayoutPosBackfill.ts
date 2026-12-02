import { useEffect } from "react";
import type { Room } from "@/lib/api";
import { useRoomStore } from "@/store/roomStore";
import { computeAbsolutePositions } from "./helpers";

/**
 * Backfill: legacy rooms (and wizard rooms the "+ add room" flow did not
 * place) have no stored position. Give this room its slot in the flat's shared
 * absolute frame, so the "+ add room" anchor math and the sibling rendering
 * agree, and persist it once — the slot of an unpositioned room depends on
 * every other room in the flat, so leaving it in memory only let it drift a
 * slot along each time a neighbour was created.
 *
 * Persisted through `onSave`, the studio's own save, which serialises the
 * WHOLE store. It used to be a separate `updateRoom(id, { state:
 * { ...room.state, layoutPos } })`, but the `room` the studio pages get is a
 * synthetic one built from the store (StudioPage `localRoom`) and has no
 * `state` at all, so that wrote `{ layoutPos }` alone — and the API replaces
 * `state` wholesale. Every finish, washer and light the room had was deleted
 * the first time it was reopened (QA X1, 2026-12-02).
 *
 * Unrecorded in the undo history: it is where the room starts, not an edit (W6).
 *
 * Waits for `roomReady`: until the server's copy is in the store, a save could
 * write an empty store over the room.
 */
export function useLayoutPosBackfill({
  aptRooms, roomId, roomReady, W, D, onSave,
}: {
  aptRooms: Room[] | undefined;
  roomId: string;
  roomReady: boolean;
  W: number;
  D: number;
  onSave: () => Promise<void>;
}): void {
  useEffect(() => {
    if (!aptRooms || !roomReady) return;
    const s = useRoomStore.getState();
    if (s.layoutPos || s.roomId !== roomId) return;
    const pos = computeAbsolutePositions(aptRooms, roomId, W, D).get(roomId);
    if (!pos) return;
    // Not a step of the undo history: the room's starting point, like loadRoom's. Recorded, a
    // new room opened with Undo already on, and the tap did nothing (phone QA 2026-12-02 W6;
    // reopened rooms have a position, so it showed only on the first open).
    const history = useRoomStore.temporal.getState();
    history.pause();
    try { s.setLayoutPos(pos); } finally { history.resume(); }
    void onSave().catch(() => {
      /* offline — the position is still right for this session, the next save keeps it */
    });
  // W/D/onSave are read once per room: re-running on a resize would not move
  // a room that has a position by then anyway.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aptRooms, roomId, roomReady]);
}
