import { useEffect, useRef, useState } from "react";
import i18n from "@/i18n";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { showToast } from "@/components/ui/Toast";
import type { Room } from "@/lib/api";
import type { PlacedRoom } from "@/lib/borrowedOpenings";
import { clipRoom, type RoomContent } from "@/lib/clipRoom";
import { flatBoxOf } from "@/lib/flatBoxes";
import { keepContentInPlace, type RoomThings } from "@/lib/keepContent";
import { nearestNeighbour } from "@/lib/moveRoom";
import { edgeSweep, facingGap, isRectilinear, moveEdge, outwardNormal, polygonCentre, type EdgeMove } from "@/lib/resizePolygon";
import { isResizable, minSizeMm, resizeBox, resizeGeometry, sideWallShiftMm, type Side } from "@/lib/resizeRoom";
import { partsOf, type RoomBox } from "@/lib/slideRoom";
import { useRoomStore, type RoomGeometry } from "@/store/roomStore";
import { handlePoints, type WallHandle } from "./RoomSlide";
import type { CutExtras, useMoveRooms } from "./useMoveRooms";

/** Why a wall stopped growing into a neighbour, said at the wall. */
const BLOCKED_SAYS = {
  opening: 'studio.three_d.blocked_opening',
  split: 'studio.three_d.blocked_split',
  hole: 'studio.three_d.blocked_hole',
  gone: 'studio.three_d.blocked_gone',
  shape: 'studio.three_d.blocked_shape',
} as const;
const blockedSays = (reason: string): string =>
  reason in BLOCKED_SAYS ? i18n.t(BLOCKED_SAYS[reason as keyof typeof BLOCKED_SAYS]) : reason;

/** A room cut where the selected room grows into it (lib/clipRoom). */
export type RoomCut = { id: string; from: { x: number; z: number }; content: RoomContent };
/** The new size of the room picked while a wall of it is dragged, and what it cuts. */
export type ResizeLive = { side: Side; box: RoomBox; cuts: RoomCut[]; blocked?: string; poly?: { edge: number; move: EdgeMove } };

/**
 * Resizing the room picked in the «move rooms» mode by its walls, cutting the neighbours it grows into.
 * Called right after useMoveRooms, outside the Canvas. Split out of ThreeDCanvasScene.tsx.
 */
export function useResizeRoom({ room, geometry, aptRooms, siblingsPlaced, flatBoxes, H, selBox, liveBox, slidingId, moveMode, persistMove }: {
  room: Room;
  geometry: RoomGeometry;
  aptRooms: Room[] | undefined;
  siblingsPlaced: PlacedRoom[];
  flatBoxes: RoomBox[];
  H: number;
} & Pick<ReturnType<typeof useMoveRooms>, 'selBox' | 'liveBox' | 'slidingId' | 'moveMode' | 'persistMove'>) {
  // ── Resizing the selected room by its walls (lib/resizeRoom) ───────────
  /** The selected room's geometry, in store form. */
  const selGeometry = !selBox ? null
    : selBox.id === room.id ? geometry
    : siblingsPlaced.find((sp) => sp.id === selBox.id)?.geometry ?? null;
  /** A rectangle resizes by its four sides; a right-angled polygon (an L,
   *  a notched room) by any of its walls (lib/resizePolygon). */
  const resizable = !!selGeometry && isResizable(selGeometry);
  const polyResizable = !!selGeometry && !resizable && isRectilinear(selGeometry);
  /** Where the selected room's origin stands in the flat. */
  const selOrigin = !selBox ? { x: 0, z: 0 }
    : selBox.id === room.id ? { x: 0, z: 0 }
    : (() => { const sp = siblingsPlaced.find((x) => x.id === selBox.id); return sp ? { x: sp.offsetXM, z: sp.offsetZM } : { x: 0, z: 0 }; })();
  /** A polygon room's outline in the flat. */
  const polyWorld = (g: RoomGeometry, origin: { x: number; z: number }): [number, number][] => {
    const m = polygonCentre(g);
    return (g.vertices ?? []).map(([x, z]) => [origin.x + (x - m.x) / 1000, origin.z + (z - m.z) / 1000]);
  };
  /** Things in the selected room, which a resize keeps where they are. */
  const thingsOf = (id: string): RoomThings => {
    const c = contentOf(id);
    return c ? { furniture: c.furniture, lights: c.lights, electricals: c.electricals } : {};
  };
  const selHeight = !selBox || selBox.id === room.id ? H
    : (aptRooms?.find((x) => x.id === selBox.id)?.ceiling_h ?? H);
  const [resizeLive, setResizeLive] = useState<ResizeLive | null>(null);
  const resizeLiveRef = useRef<ResizeLive | null>(null);
  const confirm = useConfirm();
  /** A room's own content, for cutting it (lib/clipRoom). */
  const contentOf = (id: string): RoomContent | null => {
    if (id === room.id) {
      const st = useRoomStore.getState();
      return { geometry, centre: { x: 0, z: 0 }, furniture: st.furniture, lights: st.lights, electricals: st.electricals, designState: st.designState };
    }
    const sp = siblingsPlaced.find((x) => x.id === id);
    const r = aptRooms?.find((x) => x.id === id);
    if (!sp || !r) return null;
    const st = (r.state ?? {}) as Partial<CutExtras>;
    return { geometry: sp.geometry, centre: { x: sp.offsetXM, z: sp.offsetZM }, furniture: st.furniture, lights: st.lights, electricals: st.electricals, designState: st.designState };
  };
  /** A rectangle, or a right-angled polygon — one already cut into an L by
   *  an earlier push, so the next push goes on into it (lib/clipRoom). */
  const cuttable = (id: string) => {
    const c = id === selBox?.id ? null : contentOf(id);
    return !!c && (isResizable(c.geometry) || isRectilinear(c.geometry));
  };
  /**
   * The rooms the selected room cuts at `box`, each keeping the offset it
   * had from it (its gap, or the default partition when it was further than
   * the 500 mm limit); null when one of them cannot be cut there.
   */
  const cutsAt = (box: RoomBox): RoomCut[] | { refused: string } => {
    if (!selBox) return [];
    const out: RoomCut[] = [];
    for (const o of flatBoxes) {
      if (o.id === selBox.id || !cuttable(o.id)) continue;
      const was = nearestNeighbour(selBox, [o])?.gapM ?? Infinity;
      const g = was <= 0.5 ? was : 0.2;
      const cutter = { x0: box.cx - box.w / 2 - g, x1: box.cx + box.w / 2 + g, z0: box.cz - box.d / 2 - g, z1: box.cz + box.d / 2 + g };
      const content = contentOf(o.id);
      if (!content) continue;
      const r = clipRoom(content, cutter);
      if (r.kind === 'refused') return { refused: r.reason };
      if (r.kind === 'cut') out.push({ id: o.id, from: content.centre, content: r.content });
    }
    return out;
  };
  /** The selected room resized towards `wanted`, cutting where it may and
   *  stopping short where a cut is refused. */
  const resizeWithCuts = (side: Side, wanted: number): ResizeLive | null => {
    if (!selBox || !selGeometry) return null;
    const minM = minSizeMm(selGeometry, side) / 1000;
    const at = (e: number, snap = true) => resizeBox(selBox, side, e, flatBoxes, { minM, snap, mayCut: cuttable });
    const box = at(wanted);
    if (!box) return null;
    const first = cutsAt(box);
    if (Array.isArray(first)) return { side, box, cuts: first };
    // Back off to the furthest edge any cut there allows.
    let good = edgeOf(selBox, side), bad = edgeOf(box, side);
    for (let i = 0; i < 30; i++) {
      const mid = (good + bad) / 2;
      const b = at(mid, false);
      if (b && Array.isArray(cutsAt(b))) good = mid; else bad = mid;
    }
    const b = at(good, false);
    const there = b ? cutsAt(b) : null;
    return b ? { side, box: b, cuts: Array.isArray(there) ? there : [], blocked: blockedSays(first.refused) } : null;
  };
  useEffect(() => { setResizeLive(null); resizeLiveRef.current = null; }, [slidingId, moveMode]);
  const edgeOf = (b: RoomBox, side: Side) =>
    side === 'B' ? b.cx + b.w / 2 : side === 'D' ? b.cx - b.w / 2 : side === 'C' ? b.cz + b.d / 2 : b.cz - b.d / 2;
  /** Puts the selected room at its new size for good: geometry and centre
   *  saved together. */
  const commitResize = async (side: Side, box: RoomBox | null, cuts: RoomCut[] = []) => {
    setResizeLive(null);
    if (!selBox || !selGeometry || !box) return;
    if (cuts.length) {
      const ok = await confirm({
        title: i18n.t('studio.three_d.qoshni_shakli_sarlavha'),
        description: i18n.t('studio.three_d.qoshni_shakli_matn'),
      });
      if (!ok) return;
    }
    const across = side === 'B' || side === 'D';
    const sizeMm = Math.round((across ? box.w : box.d) * 1000);
    if (Math.abs(sizeMm - (across ? selBox.w : selBox.d) * 1000) < 1) return;
    const { geometry: next, shiftM } = resizeGeometry(selGeometry, side, sizeMm);
    const before = { W: selBox.w, D: selBox.d };
    const after = { W: across ? sizeMm / 1000 : selBox.w, D: across ? selBox.d : sizeMm / 1000 };
    const delta = sizeMm - (across ? selBox.w : selBox.d) * 1000;
    // The rooms it cuts first, and the room itself only once they are all
    // saved: a refused cut used to leave the room grown into a neighbour the
    // server still had whole, the two overlapping.
    if (!(await persistCuts(cuts))) return;
    void persistMove(selBox.id, shiftM.dx, shiftM.dz, next,
      keepContentInPlace(thingsOf(selBox.id), shiftM, before, after, sideWallShiftMm(side, delta)));
  };
  /** Each room the selected one grew into, cut — its new shape, its things
   *  moved inside. */
  const persistCuts = async (cuts: RoomCut[]): Promise<boolean> => {
    const saved = await Promise.all(cuts.map((c) => {
      const { furniture, lights, electricals, designState } = c.content;
      return persistMove(c.id, c.content.centre.x - c.from.x, c.content.centre.z - c.from.z, c.content.geometry, {
        ...(furniture ? { furniture } : {}), ...(lights ? { lights } : {}),
        ...(electricals ? { electricals } : {}), ...(designState ? { designState } : {}),
      });
    }));
    if (saved.every(Boolean)) return true;
    showToast({ variant: 'error', title: i18n.t('studio.three_d.qoshni_saqlanmadi') });
    return false;
  };

  /** A polygon room's wall `edge` moved out by `deltaM`, or as far towards
   *  it as allowed: the outline valid (lib/resizePolygon), within 500 mm of
   *  the nearest room. A rectangle it reaches is cut where the wall sweeps,
   *  keeping its offset, just as a rectangle's side cuts it ("it should make
   *  a new corner in another room"); it used to stop dead at any room. A room
   *  that cannot be cut there — or is not a rectangle — stops it short. */
  const polyMove = (edge: number, deltaM: number): ResizeLive | null => {
    if (!selBox || !selGeometry) return null;
    const nrm = outwardNormal(selGeometry, edge);
    const world = polyWorld(selGeometry, selOrigin);
    const others = flatBoxes.filter((b) => b.id !== selBox.id);
    // The gap a neighbour keeps from the wall: the one between the two walls
    // in front of it, so it stays as it was and moves with them ("the gap
    // should stay between walls and move with two walls"); for a room not in
    // front of the wall, its nearest gap to the room. Over the 500 mm limit,
    // the default partition (as cutsAt does).
    const padOf = (o: RoomBox) => {
      // Against the parts of it that face the wall: a room already cut has
      // its facing wall at the notch, not at the edge of its outer box.
      const gaps = partsOf(o)
        .map((q) => facingGap(world, edge, nrm, { x0: q.cx - q.w / 2, x1: q.cx + q.w / 2, z0: q.cz - q.d / 2, z1: q.cz + q.d / 2 }))
        .filter((x): x is number => x !== null);
      const facing = gaps.length ? Math.min(...gaps) : null;
      const was = facing ?? nearestNeighbour(selBox, [o])?.gapM ?? Infinity;
      return was <= 0.5 ? was : 0.2;
    };
    const overlaps = (a: RoomBox, o: RoomBox) => partsOf(a).some((p) => partsOf(o).some((q) =>
      Math.min(p.cx + p.w / 2, q.cx + q.w / 2) - Math.max(p.cx - p.w / 2, q.cx - q.w / 2) > 0.01 &&
      Math.min(p.cz + p.d / 2, q.cz + q.d / 2) - Math.max(p.cz - p.d / 2, q.cz - q.d / 2) > 0.01));
    let refused: string | undefined;
    const valid = (dMm: number) => {
      refused = undefined;
      const m = moveEdge(selGeometry, edge, dMm);
      if (!m) return null;
      const box = flatBoxOf(selBox.id, m.geometry, selOrigin.x + m.shiftM.dx, selOrigin.z + m.shiftM.dz);
      const cuts: RoomCut[] = [];
      for (const o of others) {
        if (!cuttable(o.id)) {
          if (overlaps(box, o)) return null;
          continue;
        }
        const cutter = edgeSweep(world, edge, nrm, dMm / 1000, padOf(o));
        const content = cutter && contentOf(o.id);
        if (!cutter || !content) continue;
        const r = clipRoom(content, cutter);
        if (r.kind === 'refused') { refused = r.reason; return null; }
        if (r.kind === 'cut') cuts.push({ id: o.id, from: content.centre, content: r.content });
      }
      if (others.length && (nearestNeighbour(box, others)?.gapM ?? 0) > 0.5 + 1e-6) return null;
      return { box, move: m, cuts };
    };
    // Whole centimetres while dragging.
    const want = Math.round(deltaM * 100) * 10;
    let hit = valid(want);
    const blocked = hit ? undefined : refused;
    let at = want;
    if (!hit) {
      let good = 0, bad = want;
      for (let i = 0; i < 30; i++) {
        const mid = (good + bad) / 2;
        if (valid(mid)) good = mid; else bad = mid;
      }
      at = Math.round(good);
      hit = valid(at);
    }
    if (!hit || Math.abs(at) < 1) return null;
    return {
      side: 'A', box: hit.box, cuts: hit.cuts, poly: { edge, move: hit.move },
      ...(blocked ? { blocked: blockedSays(blocked) } : {}),
    };
  };
  const commitPolyResize = async (live: ResizeLive) => {
    setResizeLive(null);
    if (!selBox || !live.poly) return;
    if (live.cuts.length) {
      const ok = await confirm({
        title: i18n.t('studio.three_d.qoshni_shakli_sarlavha'),
        description: i18n.t('studio.three_d.qoshni_shakli_matn'),
      });
      if (!ok) return;
    }
    const { move } = live.poly;
    if (!(await persistCuts(live.cuts))) return;
    void persistMove(selBox.id, move.shiftM.dx, move.shiftM.dz, move.geometry,
      keepContentInPlace(thingsOf(selBox.id), move.shiftM, { W: selBox.w, D: selBox.d }, { W: live.box.w, D: live.box.d }, move.positionShiftMm));
  };
  /** The selected room's wall handles: four sides, or every wall of a
   *  right-angled polygon, each a little inside its wall's middle. */
  const wallHandles: WallHandle[] = !liveBox ? []
    : resizable ? handlePoints(liveBox).map((h) => ({ key: h.side, x: h.x, z: h.z, axis: h.side === 'B' || h.side === 'D' ? 'x' : 'z' }))
    : polyResizable && selGeometry ? polyWorld(selGeometry, selOrigin).map(([x1, z1], i, pts) => {
        const [x2, z2] = pts[(i + 1) % pts.length];
        const n = outwardNormal(selGeometry, i);
        return { key: `e${i}`, x: (x1 + x2) / 2 - n.x * 0.3, z: (z1 + z2) / 2 - n.z * 0.3, axis: n.x !== 0 ? 'x' as const : 'z' as const };
      })
    : [];

  return {
    selGeometry, selOrigin, selHeight, resizable, polyResizable, polyWorld, wallHandles,
    resizeLive, setResizeLive, resizeLiveRef, edgeOf, resizeWithCuts, polyMove, commitResize, commitPolyResize,
  };
}
