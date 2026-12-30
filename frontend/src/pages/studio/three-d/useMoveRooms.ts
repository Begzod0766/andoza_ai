import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type * as THREE from "three";
import { updateRoom, type Room } from "@/lib/api";
import { storeGeometryToApiGeometry } from "@/lib/apiRoomGeometry";
import type { PlacedRoom } from "@/lib/borrowedOpenings";
import type { RoomContent } from "@/lib/clipRoom";
import { moveAlong } from "@/lib/moveRoom";
import { chipOffset } from "@/lib/moveModeLayout";
import { partitionDoorSpans } from "@/lib/partitionDoors";
import { shiftedPose } from "@/lib/roomSwitch";
import { slideAxisAgainst, type RoomBox } from "@/lib/slideRoom";
import { useRoomMoveStore } from "@/store/roomMoveStore";
import { useRoomStore, type RoomGeometry } from "@/store/roomStore";
import { useViewLockStore } from "@/store/viewLockStore";
import { rememberRoom, trackNeighbourSave } from "./neighbourSave";
import { computeAbsolutePositions } from "./helpers";

/** What a cut carries besides its geometry — store field names, the same
 *  in a saved state blob. */
export type CutExtras = Pick<RoomContent, 'furniture' | 'lights' | 'electricals' | 'designState'>;

/** A door's architrave, which the slide stops at (WallComponents' ARCH_W). */
export const DOOR_TRIM_M = 0.07;

/**
 * The «move rooms» mode: which room is picked, where a drag has it, and saving where it is put.
 * useResizeRoom resizes the room picked here, MoveRoomsLayer draws the arrows and takes the drags.
 * Split out of ThreeDCanvasScene.tsx, which calls this outside the Canvas.
 */
export function useMoveRooms({ room, geometry, aptRooms, siblingsPlaced, flatBoxes, activeLayoutPos, W, D, cameraRef, controlsRef, onSaveRoom }: {
  room: Room;
  geometry: RoomGeometry;
  aptRooms: Room[] | undefined;
  /** The other rooms of the flat, placed round the open one. */
  siblingsPlaced: PlacedRoom[];
  /** Every room's footprint in the open room's frame (it at 0, 0). */
  flatBoxes: RoomBox[];
  activeLayoutPos: { x: number; z: number } | null;
  W: number; D: number;
  cameraRef: MutableRefObject<THREE.Camera | null>;
  controlsRef: MutableRefObject<OrbitControlsImpl | null>;
  onSaveRoom: () => Promise<void>;
}) {
  // ── Moving rooms (lib/slideRoom, lib/moveRoom) ─────────────────────────
  // The button beside the lock turns move mode on; a tap on a room selects it
  // (`slidingId`), and its arrow slides it along its neighbour's wall; the gap
  // across is typed. Each finished move is saved.
  const moveMode = useRoomMoveStore((st) => st.active);
  const setMoveMode = useRoomMoveStore((st) => st.set);
  // The mode's «O'lcham» tool: the wall dots, and no arrow to press by mistake.
  const resizeTool = useRoomMoveStore((st) => st.active && st.tool === 'resize');
  const [slidingId, setSlidingId] = useState<string | null>(null);
  /** Where the selected room stands mid-drag (open room's frame); null when
   *  it stands where it is saved. */
  const [slideLive, setSlideLive] = useState<{ cx: number; cz: number } | null>(null);
  const dragStartRef = useRef<{ cx: number; cz: number } | null>(null);
  /** The same as `slideLive`, but current the instant a drag moves: the
   *  release can arrive before the render that would carry the last
   *  position, and a fast drag then saved nothing. */
  const slideLiveRef = useRef<{ cx: number; cz: number } | null>(null);
  const locked = useViewLockStore((st) => st.locked);
  const queryClient = useQueryClient();
  /** The save each copy of a neighbour in the cache was made by. A change made on that copy waits
   *  for its answer: the server refuses a save on any stamp but the last one it gave. */
  const savesRef = useRef(new WeakMap<Room, Promise<Room>>());
  useEffect(() => { setSlidingId(null); setSlideLive(null); }, [room.id]);
  // Every room has to be on screen to be placed against the others: the
  // focus is let go and the camera goes top-down (see useMoveModeCamera).
  useEffect(() => { setSlidingId(null); setSlideLive(null); }, [moveMode]);
  // Moving rooms is editing; the lock puts it away.
  useEffect(() => { if (locked) setMoveMode(false); }, [locked, setMoveMode]);
  const selBox = slidingId ? flatBoxes.find((b) => b.id === slidingId) ?? null : null;
  const liveBox = selBox && slideLive ? { ...selBox, ...slideLive } : selBox;
  /** The one way the selected room moves: along the wall it shares with its
   *  neighbour (the gap across it is typed). Taken from where it is saved, so
   *  it holds still through a drag. */
  const moveSlide = selBox ? slideAxisAgainst(selBox, flatBoxes) : null;
  /** The moving room's chip, stood off its arrow (which runs through the
   *  room's middle) — relative to the room's centre. */
  const chipShift = moveMode && liveBox && moveSlide ? { id: liveBox.id, ...chipOffset(liveBox, moveSlide) } : null;
  /** The doors in that partition, which the slide may not run past (trim
   *  and all) and which the dimensions measure from. */
  const moveDoors = useMemo(() => {
    if (!selBox || !moveSlide) return null;
    const placed = (id: string) => id === room.id
      ? { id: room.id, geometry, offsetXM: 0, offsetZM: 0 }
      : siblingsPlaced.find((sp) => sp.id === id);
    const me = placed(selBox.id);
    const them = placed(moveSlide.neighbour.id);
    if (!me || !them) return null;
    const spans = partitionDoorSpans(me, selBox, them, moveSlide.neighbour, moveSlide.axis);
    const c = moveSlide.axis === 'x' ? selBox.cx : selBox.cz;
    return {
      theirs: spans.theirs,
      ownRel: spans.own.map(([a, b]) => [a - c, b - c] as [number, number]),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selBox?.id, selBox?.cx, selBox?.cz, moveSlide?.neighbour.id, moveSlide?.axis, geometry, siblingsPlaced, room.id]);
  /** The selected room's wall thickness, for "touching" — what it was made
   *  with, or the default partition. */
  const wallThicknessM = (() => {
    const r = slidingId ? aptRooms?.find((x) => x.id === slidingId) : undefined;
    const mm = (r?.state as { wallThicknessMm?: number } | undefined)?.wallThicknessMm;
    return typeof mm === "number" && mm > 0 ? mm / 1000 : 0.2;
  })();

  /** Saves a move of `id` by (dx, dz), metres, in the open room's frame —
   *  and, for a resize, its new geometry with it (one save for both: the
   *  centre moves so the opposite wall can stay put). */
  /** Saves a room's new place (and shape). Resolves false only when a
   *  neighbouring room's save was refused; the open room is saved through
   *  the store and its autosave, which retries on its own. */
  const persistMove = async (id: string, dx: number, dz: number, newGeometry?: RoomGeometry, extra?: CutExtras): Promise<boolean> => {
    const abs = computeAbsolutePositions(aptRooms ?? [], room.id, W, D);
    if (id === room.id) {
      if (newGeometry) useRoomStore.getState().applyRoomShape(newGeometry, extra);
      // The flat is drawn around the open room, so moving it re-anchors
      // everything else; the camera moves with them, so the picture holds.
      const from = activeLayoutPos ?? abs.get(room.id) ?? { x: 0, z: 0 };
      useRoomStore.getState().setLayoutPos({ x: from.x + dx, z: from.z + dz });
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (camera) { const p = shiftedPose({ offsetXM: dx, offsetZM: dz }, camera.position); camera.position.set(p.x, p.y, p.z); }
      if (controls) { const t = shiftedPose({ offsetXM: dx, offsetZM: dz }, controls.target); controls.target.set(t.x, t.y, t.z); controls.update(); }
      try { await onSaveRoom(); } catch { /* kept in the store; saved with the next save */ }
      return true;
    }
    const r = aptRooms?.find((x) => x.id === id);
    const from = abs.get(id);
    if (!r || !from) return false;
    const layoutPos = { x: from.x + dx, z: from.z + dz };
    // The whole state goes back: the server replaces it wholesale. A state
    // that carries its own copy of the geometry gets the new one too, or a
    // reload could read the old size back from it.
    const prevState = (r as { state?: Record<string, unknown> }).state ?? {};
    const state = {
      ...prevState,
      ...(extra ?? {}),
      layoutPos,
      ...(newGeometry && prevState.geometry ? { geometry: newGeometry } : {}),
    };
    const apiGeometry = newGeometry ? storeGeometryToApiGeometry(newGeometry) : undefined;
    const flatKey = ["apt-rooms", room.apartment_id];
    queryClient.setQueryData<Room[]>(flatKey, (list) =>
      list?.map((x) => (x.id === id ? ({ ...x, state, ...(apiGeometry ? { geometry: apiGeometry } : {}) } as Room) : x)));
    const shown = queryClient.getQueryData<Room[]>(flatKey)?.find((x) => x.id === id);
    // Guarded by the copy the state was built from: written over a neighbour
    // changed elsewhere since, it would put that older state back (409 →
    // the catch below shows the server's copy again).
    const save = (savesRef.current.get(r) ?? Promise.resolve(r)).then(({ updated_at }) => updateRoom(id, {
      state, ...(apiGeometry ? { geometry: apiGeometry } : {}),
      ...(updated_at ? { expected_updated_at: updated_at } : {}),
    }));
    if (shown) savesRef.current.set(shown, save);
    trackNeighbourSave(queryClient, id, save);
    try {
      const saved = await save;
      if (saved.id === id) {
        rememberRoom(queryClient, saved);
        void queryClient.invalidateQueries({ queryKey: ["apartments"] });
        void queryClient.invalidateQueries({ queryKey: ["studio-nav-total", id] });
      }
      // Not onto a copy put there since: a later change has its own answer to
      // come, and a list read again its own stamp.
      queryClient.setQueryData<Room[]>(flatKey, (list) => list?.map((x) => (x === shown && saved.id === id ? saved : x)));
      return true;
    } catch {
      if (shown) savesRef.current.delete(shown);
      // The server keeps what it had: show that again, not the refused shape.
      void queryClient.invalidateQueries({ queryKey: flatKey });
      void queryClient.invalidateQueries({ queryKey: ["room", id], exact: true });
      return false;
    }
  };
  /** Puts the selected room at `to` for good: saved. */
  const commitTo = (to: { cx: number; cz: number } | null) => {
    setSlideLive(null);
    if (!selBox || !to) return;
    const dx = to.cx - selBox.cx, dz = to.cz - selBox.cz;
    if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) return;
    void persistMove(selBox.id, dx, dz);
  };

  /** An exact placement — a snap button or a typed figure — not snapped. */
  const placeAt = (axis: 'x' | 'z', wanted: number) => {
    if (!liveBox) return;
    commitTo(moveAlong(liveBox, axis, wanted, flatBoxes, { snap: false, wallThicknessM }));
  };

  return {
    moveMode, resizeTool, slidingId, setSlidingId, slideLive, setSlideLive, slideLiveRef, dragStartRef,
    selBox, liveBox, moveSlide, chipShift, moveDoors, persistMove, commitTo, placeAt,
  };
}
