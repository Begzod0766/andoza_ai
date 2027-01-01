import i18n from "@/i18n";
import { nextNewRoomName } from "@/lib/defaultNames";
import { useRef, useState } from "react";
import type { NavigateFunction } from "react-router-dom";
import { useRoomStore } from "@/store/roomStore";
import { useToast } from "@/components/ui/Toast";
import { createRoom, getRooms, updateRoom, type Room } from "@/lib/api";
import {
  clampRoomDimension,
  newRoomGeometry,
  newRoomCentreFromWall,
  newRoomReach,
  roomsOverlap,
  type LayoutRect,
  type WallAnchor,
} from "@/lib/newRoomFromWall";
import { CONNECTING_DOOR_MM, DOOR_EDGE_MM, connectingDoorFor } from "@/lib/sharedOpenings";
import { computeAbsolutePositions, roomFootprint } from "./helpers";
import type { RoomSide } from "./constants";

/**
 * Where the active room actually sits in the apartment's shared layout frame —
 * the point a new neighbour has to be measured from.
 *
 * A stored `layoutPos` is the answer whenever there is one. The case that bit
 * is when there is not: falling back to the origin is only safe in an empty
 * flat. This user's apartment has six rooms whose stored positions march along
 * x (0, 3.52, 7.04, 10.64, 14.29, 17.89) while the older rooms carry no
 * position at all, so anchoring an unpositioned room at the origin put it
 * straight on top of the room already parked at x = 0 — and the "new room
 * behind this wall" then landed inside a different room entirely.
 *
 * `computeAbsolutePositions` already answers this for the whole flat in one
 * frame, which is the frame the siblings are RENDERED in: stored positions
 * verbatim, unpositioned rooms in a row that starts clear of them. Asking it
 * where the active room is drawn is therefore the same question as "where is
 * this room", and using any other answer would place the new room relative to
 * somewhere this room is not.
 */
export function addRoomAnchor(
  storedPos: { x: number; z: number } | null | undefined,
  siblings: Room[] | null | undefined,
  activeId: string,
  activeW: number,
  activeD: number,
): { x: number; z: number } {
  if (storedPos) return storedPos;
  if (siblings && siblings.length > 0) {
    const laidOut = computeAbsolutePositions(siblings, activeId, activeW, activeD).get(activeId);
    if (laidOut) return laidOut;
  }
  // No room list (offline, or the fetch failed) and nothing stored: the origin
  // is what the whole layout frame assumes for a flat's first room, and with
  // no list there is no sibling known to be standing there.
  return { x: 0, z: 0 };
}

/**
 * The room already standing where a new one is about to go, or null if the
 * space is free.
 *
 * Laid out in the one frame the flat is RENDERED in — `computeAbsolutePositions`
 * — rather than off the stored `layoutPos` alone, because a room with no
 * stored position still occupies floor: it is packed into the fallback block
 * beside the positioned rooms, and that is where the user sees it.
 *
 * The ACTIVE room is deliberately not a candidate. The new room is placed one
 * wall thickness beyond the wall that was tapped, so it cannot overlap the
 * room it was added to — but a drawn room's bounding box reaches well past a
 * tapped wall that sits inside it (a concave outline), and refusing on that
 * would block a placement that is perfectly fine.
 */
export function occupantOfNewRoomSlot(
  slot: LayoutRect,
  siblings: Room[] | null | undefined,
  activeId: string,
  activeW: number,
  activeD: number,
): Room | null {
  return siblingRects(siblings, activeId, activeW, activeD).find(({ rect }) => roomsOverlap(slot, rect))?.room ?? null;
}

/** The flat's other rooms where they are drawn (`computeAbsolutePositions`), as layout rectangles. */
function siblingRects(
  siblings: Room[] | null | undefined,
  activeId: string,
  activeW: number,
  activeD: number,
): { room: Room; rect: LayoutRect }[] {
  if (!siblings || siblings.length === 0) return [];
  const abs = computeAbsolutePositions(siblings, activeId, activeW, activeD);
  const out: { room: Room; rect: LayoutRect }[] = [];
  for (const r of siblings) {
    if (r.id === activeId) continue;
    const at = abs.get(r.id);
    if (!at) continue;
    const { w, d } = roomFootprint(r, activeId, activeW, activeD);
    out.push({ room: r, rect: { x: at.x, z: at.z, widthM: w, depthM: d } });
  }
  return out;
}

/**
 * How far to slide a new room ALONG the tapped wall so it stands clear of the flat's other rooms,
 * in metres along the wall's axis (z for a wall facing east/west, x for north/south); 0 when it is
 * clear where it is, null when no slide will do.
 *
 * A new room is centred on the tapped wall, so one wider than that wall reaches past its ends — and
 * in a flat it reached into the room round the corner: «Bu devor orqasida allaqachon xona bor» for
 * a wall with nothing behind it (2026-12-12). Behind the same wall, slid to one side, it fits. It
 * still has to stand behind THAT wall: the two keep a stretch of wall in common wide enough for the
 * door between them (`minSharedM`), or the slide is refused.
 *
 * `place` gives the new room's rectangle for a slide: the caller's, because how far out it stands
 * can depend on where along a slanted wall it is (`newRoomCentreFromWall`). The slides tried are
 * the ones that put the new room's edge against an overlapping room's edge, nearest first.
 */
export function slideClearOfRooms(
  place: (shiftM: number) => LayoutRect,
  others: readonly LayoutRect[],
  slideAlongX: boolean,
  wallHalfSpanM: number,
  minSharedM: number,
): number | null {
  const clear = (r: LayoutRect) => !others.some((o) => roomsOverlap(r, o));
  const start = place(0);
  if (clear(start)) return 0;
  const EPS = 0.001;
  const halfNew = (slideAlongX ? start.widthM : start.depthM) / 2;
  // A slide past this leaves less shared wall than a door needs.
  const maxShift = wallHalfSpanM + halfNew - minSharedM;
  if (maxShift < 0) return null;
  const centre = slideAlongX ? start.x : start.z;
  const candidates: number[] = [];
  for (const o of others) {
    const lo = (slideAlongX ? o.x - o.widthM / 2 : o.z - o.depthM / 2);
    const hi = (slideAlongX ? o.x + o.widthM / 2 : o.z + o.depthM / 2);
    candidates.push(hi - (centre - halfNew) + EPS, lo - (centre + halfNew) - EPS);
  }
  candidates.sort((a, b) => Math.abs(a) - Math.abs(b));
  for (const shift of candidates) {
    if (Math.abs(shift) > maxShift) continue;
    if (clear(place(shift))) return shift;
  }
  return null;
}

/**
 * "+ Add room" flow: saves the current room, remembers where it sits in the
 * apartment's shared layout frame, clears the store, and hands off to the
 * room-creation wizard anchored next to this room. Split out of
 * ThreeDPage.tsx — see that file's header comment for the full picture.
 */
export function useAddRoomNavigation(params: {
  room: Room;
  onSave: () => Promise<void>;
  resetRoom: () => void;
  navigate: NavigateFunction;
  W: number;
  D: number;
}) {
  const { room, onSave, resetRoom, navigate, W, D } = params;
  const [addingRoom, setAddingRoom] = useState(false);
  const { toast } = useToast();
  // The real guard. `addingRoom` is for the UI and only changes on the next
  // render, so a second tap landing before that render got past it, and the
  // flat got two rooms in the same spot. A ref is set the moment the first tap
  // starts.
  const busy = useRef(false);

  /** The room on screen goes; the user's own models are of no one room and stay on their shelf. */
  function clearRoom() {
    const { userFurniture, emptyMade, shelfOwner } = useRoomStore.getState();
    resetRoom();
    useRoomStore.setState({ userFurniture, emptyMade, shelfOwner });
  }

  async function handleAddRoom(side: RoomSide) {
    if (busy.current) return;
    busy.current = true;
    setAddingRoom(true);
    try { await onSave(); } catch { /* continue even if save fails (offline mode) */ }
    setAddingRoom(false);
    busy.current = false;
    const aptId = room.apartment_id && room.apartment_id !== 'local' ? room.apartment_id : null;
    // Anchor info for directional placement — captured before resetRoom clears it
    const myPos = useRoomStore.getState().layoutPos ?? { x: 0, z: 0 };
    // Clear the current room from the store (roomId, draftId, geometry, …).
    // The wizard's handleSave() bails out when roomId is already set, so a
    // stale roomId means the new room is never created via createRoom().
    clearRoom();
    if (aptId) {
      const q = new URLSearchParams({
        apartmentId: aptId,
        side,
        ax: String(myPos.x),
        az: String(myPos.z),
        aw: String(W),
        ad: String(D),
      });
      navigate(`/wizard?${q.toString()}`);
    } else {
      navigate('/wizard');
    }
  }

  /**
   * The same thing, but finished here instead of in the wizard.
   *
   * `handleAddRoom` above hands off to the wizard because it is launched from
   * the top-down view, where the user is picking a side and has said nothing
   * about the room yet. Tapping a wall is a narrower question — the wall says
   * which side, and the sheet has already asked for the dimensions — so there
   * is nothing left for a wizard to collect, and sending the user through one
   * would mean leaving the room they are standing in to answer questions they
   * have just answered.
   *
   * The current room is saved first, for the same reason the wizard path saves
   * first: navigating away from unsaved work loses it.
   */
  async function createRoomThroughWall(
    wall: WallAnchor,
    dims: { widthMm: number; depthMm: number; heightMm: number; wallThicknessMm: number; room_type?: import("@/lib/roomType").RoomType; name?: string },
  ): Promise<void> {
    const side = wall.side;
    if (busy.current) return;

    // No apartment, no shared layout frame — and a room added to a NEW
    // apartment is not a neighbour of this one, it is a room in a different
    // flat, which is why doing that made the old room vanish from the scene.
    // The wizard path already knows how to handle a room with nowhere to put
    // a sibling, so hand over to it rather than inventing a flat.
    const aptId = room.apartment_id && room.apartment_id !== "local"
      ? room.apartment_id
      : null;
    if (!aptId) { await handleAddRoom(side); return; }

    busy.current = true;
    setAddingRoom(true);
    try {
      try { await onSave(); } catch { /* continue even if save fails (offline) */ }

      // THIS room's own position has to be on record before a neighbour is
      // placed beside it. Rooms without a stored layoutPos are laid out by
      // `computeAbsolutePositions` in a fallback row that starts clear of
      // every positioned room — so storing a position for the new room while
      // leaving this one unpositioned shunts this one off to the side, which
      // is the "my old room disappeared" report.
      //
      // The flat's room list is fetched here rather than taken from
      // ThreeDPage: its `aptRooms` query is gated on the top-down preset,
      // which this page no longer has, so it never resolves. Best-effort —
      // a failed fetch just falls back to the origin, same as before.
      let siblings: Room[] | null = null;
      try { siblings = await getRooms(aptId); } catch { /* offline — anchor falls back */ }

      const store = useRoomStore.getState();
      const myPos = addRoomAnchor(store.layoutPos, siblings, room.id, W, D);
      if (!store.layoutPos) {
        // Persisting the anchor we just worked out, not just the fact that
        // there is one: the next room added from here must measure from the
        // same place, or this room drifts a slot further along the fallback
        // row every time a neighbour is created.
        store.setLayoutPos(myPos);
        // Saved through onSave, which writes the WHOLE store — never a state
        // write of its own. The API replaces `state` wholesale, and `room`
        // here is the studio's synthetic room (StudioPage `localRoom`), which
        // has no `state`: `{ ...room.state, layoutPos }` was `{ layoutPos }`
        // alone and deleted the room's finishes, furniture and lights moments
        // after the save above wrote them (QA X1, 2026-12-02).
        try { await onSave(); } catch { /* offline — kept in the store, the next save writes it */ }
      }

      // Clamped once, here, and used for both the geometry and the openings:
      // `newRoomGeometry` clamps internally, so fitting a door to the raw
      // number would fit it to a wall the room does not end up having.
      const widthMm = clampRoomDimension(dims.widthMm, "width");
      const depthMm = clampRoomDimension(dims.depthMm, "depth");

      // Centred on the wall that was tapped, one wall thickness beyond it.
      //
      // Measured against this room's real outline, not the wall alone: a
      // slanted wall (a room drawn on the phone at an angle, or scanned) has
      // one end standing further out than its middle, and a room hung off the
      // middle ran into this one — walls crossing, and move mode then unable
      // to slide it (tester, 2026-12-03). See `newRoomReach`.
      const added = { widthM: widthMm / 1000, depthM: depthMm / 1000 };
      // Slid along the wall (its midpoint moved) when centred it would run into a neighbour.
      const slideAlongX = wall.outX === 0;
      const shifted = (shiftM: number): WallAnchor => slideAlongX
        ? { ...wall, midXM: wall.midXM + shiftM }
        : { ...wall, midZM: wall.midZM + shiftM };
      const place = (shiftM: number): LayoutRect => ({
        ...newRoomCentreFromWall(myPos, shifted(shiftM), added, dims.wallThicknessMm / 1000, store.geometry),
        ...added,
      });
      const tappedWall = store.geometry.walls.find((w) => w.id === wall.wallId);
      const wallHalfSpanM = tappedWall ? tappedWall.length / 2000 : 0;
      const shiftM = slideClearOfRooms(
        place,
        siblingRects(siblings, room.id, W, D).map((s) => s.rect),
        slideAlongX,
        wallHalfSpanM,
        (CONNECTING_DOOR_MM.width + 2 * DOOR_EDGE_MM) / 1000,
      ) ?? 0;
      const anchorWall = shifted(shiftM);
      const pos = newRoomCentreFromWall(
        myPos, anchorWall, added, dims.wallThicknessMm / 1000, store.geometry,
      );

      // Worked out BEFORE the room is created, because a room that cannot be
      // placed must not be created either.
      //
      // Nothing used to ask whether the space behind the tapped wall was free,
      // and this apartment has two pairs of rooms standing in the same spot
      // because of it (080dd2e5 / adf63c5a both at x = 14.29; 8bdfc0ef and
      // 35acd0e5 50 mm apart). Both pairs are one room added east of a room
      // that already had an east neighbour. What the user then sees is not two
      // rooms: it is one room with the other's walls, skirting and door
      // casings inside it — the door casing against a solid wall that was
      // reported as "that brown frame".
      //
      // Refused rather than nudged aside: where the room goes is the one thing
      // tapping a wall actually says, and a room silently placed somewhere
      // else is a room the user has to find.
      const blocker = occupantOfNewRoomSlot(
        { x: pos.x, z: pos.z, widthM: widthMm / 1000, depthM: depthMm / 1000 },
        siblings, room.id, W, D,
      );
      if (blocker) {
        toast({
          variant: "warning",
          title: i18n.t('studio.three_d.orqasida_xona_bor', { name: blocker.name }),
          description: i18n.t('studio.three_d.boshqa_devor'),
        });
        return;
      }

      // A door already in the tapped wall is NOT copied into the new room.
      // The flat draws each doorway once, from the room that owns it, and
      // cuts the neighbour's hole at render time (lib/flatOpenings,
      // lib/borrowedOpenings) — so the door opens into the new room without
      // a second door in its data. A copy was a second, independent door:
      // moving the original left the copy behind, and the partition showed
      // one door's leaf beside the other door's hole. It also billed twice.
      //
      // But when the tapped wall has no door that reaches the new room, the
      // new room gets one of its own, centred on the wall it shares — else it
      // was a sealed box, "Ochiqliklar 0 ta" (QA J3). The old room borrows it.
      // Only when the two rooms meet face to face: pushed clear of a slanted
      // wall, the new room shares no wall with this one, and a door in it
      // would open onto the gap between them.
      const connectingDoor = newRoomReach(store.geometry, anchorWall, added).flush
        ? connectingDoorFor(store.geometry, wall.wallId, { widthMm, depthMm }, Math.round(shiftM * 1000))
        : null;
      const created = await createRoom(aptId, {
        // «Yangi xona N», the name the sheet showed; worked out from the flat if it was not given.
        name: dims.name ?? nextNewRoomName(siblings?.map((r) => r.name) ?? []),
        ...(dims.room_type && { room_type: dims.room_type }),
        ceiling_h: dims.heightMm / 1000,
        geometry: newRoomGeometry(widthMm, depthMm, connectingDoor),
      });

      // Best-effort: a room without a stored position still opens, it just
      // falls back to the legacy layout guess until it is saved again.
      try {
        await updateRoom(created.id, {
          state: { layoutPos: pos, wallThicknessMm: dims.wallThicknessMm },
        });
      } catch { /* ignore */ }

      // The studio bails out of creating a room when roomId is already set, so
      // the store has to be cleared before navigating into the new one.
      // Said, so the room not standing centred on the wall is not a surprise.
      if (shiftM !== 0) toast({ variant: "default", title: i18n.t('studio.three_d.xona_surildi') });
      clearRoom();
      navigate(`/studio/${created.id}/ichkarida`);
    } finally {
      busy.current = false;
      setAddingRoom(false);
    }
  }

  return { addingRoom, handleAddRoom, createRoomThroughWall };
}
