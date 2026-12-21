import { useRef, useState, type RefObject } from "react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { RadialSurface } from "@/components/studio/SurfaceRadialMenu";
import { armsForDragging } from "@/lib/doubleTapArm";
import { pageTrailingClick } from "@/lib/trailingClick";
import { multiTouchGuard } from "@/lib/multiTouchGuard";
import { itemPressClaimed } from "./pressDrag";
import { tapNote } from "@/lib/tapDebug";
import { useFixtureSelection } from "@/features/studio/fixtureSelection";

/**
 * The click that trails a tap on the ring's backdrop is swallowed at the
 * window, in the capture phase, before react-three-fiber can turn it into a
 * tap on the wall underneath — and only until the next press (lib/trailingClick).
 */
const trailingClick = pageTrailingClick();

/** What `holdBind` tags a surface's wrapping group with, so a tap can tell
 *  which surface an intersection belongs to. */
type SurfaceTag = { surface: RadialSurface; wallId?: string; elId?: string };
const SURFACE_TAG = "radialSurface";

type RayHit = {
  object?: { parent?: unknown; userData?: Record<string, unknown> } | null;
  eventObject?: { parent?: unknown; userData?: Record<string, unknown> } | null;
  distance?: number;
  point?: { x: number; y: number; z: number };
};

function surfaceTagOf(obj: RayHit["object"]): SurfaceTag | null {
  for (let o = obj as { parent?: unknown; userData?: Record<string, unknown> } | null | undefined; o; o = o.parent as typeof o) {
    const tag = o.userData?.[SURFACE_TAG] as SurfaceTag | undefined;
    if (tag) return tag;
  }
  return null;
}

/**
 * The tagged surface the ray met BEFORE the object whose handler is running,
 * if any.
 *
 * react-three-fiber only calls a click handler on an object the press also hit
 * (`internal.initialHits`), and passes over anything else on the ray without
 * stopping. So a surface whose own handler would have stopped the walk can be
 * skipped, and the click reaches what lies behind it: the hit plane of a door
 * set back in its niche, a few cm from where the finger actually is
 * (QA 2026-11-06 2.6). Every surface handler stops propagation as its first
 * act, so a tagged surface in front of the running one means exactly that: it
 * was skipped, and it owns the tap.
 */
function nearerSurface(e: RayHit & { intersections?: RayHit[] }): { tag: SurfaceTag; point?: RayHit["point"] } | null {
  const mine = e?.distance;
  if (typeof mine !== "number" || !Array.isArray(e.intersections)) return null;
  for (const hit of e.intersections) {
    if (typeof hit.distance !== "number" || hit.distance >= mine - 1e-6) break;
    if (hit.object === e.object) continue;
    const tag = surfaceTagOf(hit.eventObject ?? hit.object);
    if (tag) return { tag, point: hit.point };
  }
  return null;
}

export type RadialState = {
  surface: RadialSurface;
  wallId?: string;
  /** The opening the ring was opened on, for the door/window rings — the ring
   *  changes THAT door rather than making a new one. */
  elId?: string;
  x: number; y: number;
  point?: { x: number; y: number; z: number };
} | null;

/**
 * Tap/press ("aylana") detection on 3D surfaces (wall/ceiling/floor) that
 * opens the surface radial context menu. A single click opens it immediately
 * (the primary trigger, works with mouse and touch); a ~460ms hold that
 * doesn't drift is a still-supported alternative path. Any real drag (camera
 * orbit) cancels a pending hold first.
 *
 * Split out of ThreeDPage.tsx — see that file's header comment for the full
 * picture.
 */
export function useSurfaceRadialMenu(
  controlsRef: RefObject<OrbitControlsImpl | null>,
  opts?: {
    /** A tap on a door or a window opens its own sheet (OpeningSheet) instead of its ring of designs
     *  (owner's call, 2026-12-09); the ring is reached from the sheet's «Turi» row (`openRingFor`). */
    onOpeningTap?: (sel: { wallId: string; elId: string }) => void;
  },
) {
  const [radial, setRadial] = useState<RadialState>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  /**
   * The opening a double tap has armed for dragging, if any.
   *
   * One tap shows what a door could be; two say you mean to move it. Without
   * that, a finger resting on a door and sliding a little walked it along the
   * wall, which is not what anyone taps a door to do.
   */
  const [armedOpening, setArmedOpening] = useState<{ wallId?: string; elId: string } | null>(null);
  const openedAt = useRef(0);
  const radialRef = useRef<RadialState>(null);
  radialRef.current = radial;
  // World-space hit point of the press, captured from the raycast so a created
  // window/door lands exactly where the wall was touched.
  const holdPoint = useRef<{ x: number; y: number; z: number } | null>(null);
  const holdTimer = useRef<number | null>(null);
  const holdStart = useRef<{ x: number; y: number } | null>(null);
  // When the current press began: a second finger since then makes it a pinch, not a tap
  // (QA 2026-11-05 #6). The window guard is made here, before the first press it must see.
  const pressAt = useRef(0);
  const pinch = multiTouchGuard();
  // True from the moment a long-press fires until the next surface click, so
  // the click that ends the hold doesn't ALSO run the tap-select behaviour.
  const heldRef = useRef(false);

  const HOLD_MS = 460;
  const HOLD_MOVE_TOL = 12; // px of finger travel that still counts as a hold

  function clearHold() {
    if (holdTimer.current != null) { window.clearTimeout(holdTimer.current); holdTimer.current = null; }
    holdStart.current = null;
  }
  function clearHoldTimerOnly() {
    if (holdTimer.current != null) { window.clearTimeout(holdTimer.current); holdTimer.current = null; }
  }

  /**
   * Open the surface radial ("aylana") menu at the tap/click point. This is
   * the PRIMARY trigger now (works with a single mouse click on desktop and
   * a tap on touch); the long-press path below still works as an
   * alternative. The click carries the R3F world hit (`e.point`) so a
   * created window/door lands exactly where the surface was tapped.
   */
  function openSurfaceMenu(surface: RadialSurface, wallId: string | undefined, e: any, elId?: string) {
    // The nearest surface the ray meets owns the tap. react-three-fiber hands
    // a click to every object along the ray until one stops it, so without
    // this a tap on a wall went on through it into the hit plane of a door
    // set back in its niche, and the door ring replaced the wall's — door
    // models where the categories should be (QA 2026-11-05 #8). A tap on the
    // door itself still reaches the door first, and opens its ring.
    e?.stopPropagation?.();
    // ...and r3f does not always let the nearest one run: a surface the PRESS
    // did not hit is skipped without stopping, and the click carries on to
    // what is behind it — the door plane in its niche, behind the wall face
    // the finger is on (QA 2026-11-06 2.6). The nearest surface on THIS ray
    // owns the tap, whichever handler r3f handed it to.
    const nearer = nearerSurface(e);
    let point = e?.point ? { x: e.point.x, y: e.point.y, z: e.point.z } : (holdPoint.current ?? undefined);
    if (nearer) {
      ({ surface, wallId, elId } = nearer.tag);
      if (nearer.point) point = { x: nearer.point.x, y: nearer.point.y, z: nearer.point.z };
    }
    // If a long-press already opened the menu, its trailing click must not
    // reopen/replace it.
    if (heldRef.current) { heldRef.current = false; tapNote("ring-skip", "long press opened it"); return; }
    // The first finger of a pinch landed here: zooming is not a tap on the wall.
    if (pinch.multiTouchSince(pressAt.current)) { tapNote("ring-skip", "pinch"); return; }
    // The press was a towel rail's, a machine's or the riser's (mobile QA #372 d): the click r3f raycast
    // again reached the wall behind it.
    if (itemPressClaimed()) { tapNote("ring-skip", "an item (pipe, rail, riser) took the press"); return; }
    // A tap away from a selected rail or machine lets it go and is done, as a tap away from an open ring is
    // (phone QA 2026-12-21): it opened this surface's ring too, so the next tap, on the wall meant, only
    // closed that ring on its backdrop and the wall's ring took a second tap. The surface's own click
    // (focusSurface) leaves it alone for the same reason.
    if (useFixtureSelection.getState().sel) {
      useFixtureSelection.getState().select(null);
      tapNote("ring-skip", "the tap let a rail or machine go");
      return;
    }
    // A door or a window: its sheet, once the nearest-surface rule above has said the tap is really its.
    const onOpeningTap = optsRef.current?.onOpeningTap;
    if (onOpeningTap && (surface === "door" || surface === "window") && wallId && elId) {
      tapNote("opening-sheet", `${surface} ${wallId}`);
      if (armedOpening?.elId !== elId) setArmedOpening(null);
      onOpeningTap({ wallId, elId });
      return;
    }
    tapNote("ring-open", `${surface}${wallId ? ` ${wallId}` : ""}`);
    const x = e?.nativeEvent?.clientX ?? e?.clientX ?? 0;
    const y = e?.nativeEvent?.clientY ?? e?.clientY ?? 0;
    if (controlsRef.current) controlsRef.current.enabled = false;
    openedAt.current = Date.now();
    // Opening a ring on anything else lets go of whatever was armed.
    if (!elId || armedOpening?.elId !== elId) setArmedOpening(null);
    setRadial({ surface, wallId, elId, x, y, point });
  }

  /**
   * Opens an opening's ring of designs directly, at `at` — the sheet's «Turi» row. Never a double tap:
   * closing it straight away does not arm the opening for dragging.
   */
  function openRingFor(surface: "door" | "window", wallId: string, elId: string, at: { x: number; y: number }) {
    if (controlsRef.current) controlsRef.current.enabled = false;
    openedAt.current = -Infinity;
    setRadial({ surface, wallId, elId, x: at.x, y: at.y });
  }

  /** Lets go of the armed opening — a tap on empty space, or on anything
   *  else. */
  function disarmOpening() { setArmedOpening(null); }
  /** Arms an opening for dragging directly — the hold menu's "Ko'chirish". */
  function armOpening(wallId: string, elId: string) { setArmedOpening({ wallId, elId }); }

  function startHold(surface: RadialSurface, wallId: string | undefined, e: { nativeEvent?: PointerEvent; clientX?: number; clientY?: number; point?: { x: number; y: number; z: number }; stopPropagation?: () => void }, elId?: string) {
    // The press follows the click's rule (openSurfaceMenu): the nearest
    // surface the ray meets owns it. Without this, a long press on a wall also
    // reached the hit plane of a door set back in its niche behind it — its
    // hold-to-delete and drag with it — and the door's hold, starting last,
    // replaced the wall's ring with the door's. react-three-fiber's
    // stopPropagation only ends its own ray walk; the DOM event, and with it
    // OrbitControls, is untouched.
    e.stopPropagation?.();
    const cx = e.nativeEvent?.clientX ?? e.clientX ?? 0;
    const cy = e.nativeEvent?.clientY ?? e.clientY ?? 0;
    // The R3F event's world intersection point — where on the wall it was hit.
    holdPoint.current = e.point ? { x: e.point.x, y: e.point.y, z: e.point.z } : null;
    holdStart.current = { x: cx, y: cy };
    pressAt.current = Date.now();
    clearHoldTimerOnly();
    holdTimer.current = window.setTimeout(() => {
      // A second finger joined: the user is zooming, not holding the wall.
      if (pinch.multiTouchSince(pressAt.current)) { clearHold(); return; }
      // Held on a towel rail, a machine or the riser (#372 d): the hold is theirs.
      if (itemPressClaimed()) { clearHold(); return; }
      heldRef.current = true;
      // Freeze the camera so menu taps don't orbit the room, and drop any
      // active selection highlight noise.
      if (controlsRef.current) controlsRef.current.enabled = false;
      setRadial({ surface, wallId, elId, x: cx, y: cy, point: holdPoint.current ?? undefined });
    }, HOLD_MS);
  }
  function moveHold(e: { nativeEvent?: PointerEvent; clientX?: number; clientY?: number }) {
    if (!holdStart.current) return;
    const cx = e.nativeEvent?.clientX ?? e.clientX ?? 0;
    const cy = e.nativeEvent?.clientY ?? e.clientY ?? 0;
    if (Math.hypot(cx - holdStart.current.x, cy - holdStart.current.y) > HOLD_MOVE_TOL) clearHold();
  }
  /** @returns whether closing armed the ring's opening for dragging — the
   *  one dismissal after which its selection must stay (the amber border). */
  function closeRadial(): boolean {
    // A tap that dismisses the ring within half a second of it opening is the
    // second half of a double tap: the finger is still on the door. That arms
    // it for dragging; a considered dismiss a moment later does not.
    const r = radialRef.current;
    const armed = armsForDragging(r, openedAt.current, Date.now());
    if (armed) setArmedOpening({ wallId: r!.wallId, elId: r!.elId! });
    setRadial(null);
    if (controlsRef.current) controlsRef.current.enabled = true;
    // Safety net: if the trailing click never arrived, don't leave the guard
    // armed or the next genuine tap would be swallowed.
    heldRef.current = false;
    return armed;
  }

  /**
   * A tap away from the ring (its backdrop, or Escape): closes it, and
   * swallows the click the tap trails — on a phone that click lands on
   * whatever is under the finger now, the very wall the ring was opened on,
   * and opened it again. Only a click THERE (`at`, the dismissing tap): a fast
   * tap anywhere else is the user's next tap (phone QA #441 K2).
   * @returns whether closing armed a door for dragging.
   */
  function dismissRadial(at?: { x: number; y: number }): boolean {
    trailingClick.arm(Date.now(), at);
    return closeRadial();
  }

  /** Pointer handlers to spread onto a surface's wrapping <group>. */
  function holdBind(surface: RadialSurface, wallId?: string, elId?: string) {
    return {
      // Lets a tap that r3f handed to something BEHIND this surface find out
      // that this surface was nearer (see `nearerSurface`).
      userData: { [SURFACE_TAG]: { surface, wallId, elId } satisfies SurfaceTag },
      onClick: (e: any) => openSurfaceMenu(surface, wallId, e, elId),
      onPointerDown: (e: any) => startHold(surface, wallId, e, elId),
      onPointerMove: (e: any) => moveHold(e),
      onPointerUp: () => clearHold(),
      onPointerLeave: () => clearHold(),
      onPointerCancel: () => clearHold(),
    };
  }

  return { radial, holdBind, closeRadial, dismissRadial, armedOpening, disarmOpening, armOpening, openRingFor };
}
