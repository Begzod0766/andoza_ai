import { useEffect, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { tourHandSpot, type TourHandRoom, type TourHandSpotKind } from "@/lib/tourHandSpots";

/** The anchor's size: laid out (StudioTour skips a 0 × 0 anchor), too small to see. */
export const TOUR_ANCHOR_PX = 2;

/**
 * Puts a `[data-tour-hand-for]` anchor (absolutely placed in its box) with its centre on `spot`,
 * px from the canvas's top left; `null` takes it off the layout, and the tour then points at its
 * target's fixed `data-tour-hand-y` height instead.
 */
export function placeTourHandAnchor(
  el: HTMLElement,
  spot: { x: number; y: number } | null,
  canvas: DOMRect,
  box: DOMRect,
): void {
  if (!spot) {
    if (el.style.display !== "none") el.style.display = "none";
    return;
  }
  el.style.display = "block";
  el.style.left = `${canvas.left - box.left + spot.x - TOUR_ANCHOR_PX / 2}px`;
  el.style.top = `${canvas.top - box.top + spot.y - TOUR_ANCHOR_PX / 2}px`;
}

export type TourHandAnchorRefs = Partial<Record<TourHandSpotKind, RefObject<HTMLDivElement | null>>>;

/**
 * While the Studio tour runs, keeps its hand anchors on the room as the camera sees it, every
 * frame (the camera glides back to the normal view as a step starts): the wall anchor on a wall
 * the camera faces, the floor anchor on the near half of the floor (lib/tourHandSpots).
 */
export function TourHandAnchors({ active, room, anchors }: {
  active: boolean;
  room: TourHandRoom;
  anchors: TourHandAnchorRefs;
}) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    if (active) return;
    for (const ref of Object.values(anchors)) if (ref?.current) ref.current.style.display = "none";
  }, [active, anchors]);

  useFrame(() => {
    if (!active) return;
    const canvas = gl.domElement.getBoundingClientRect();
    camera.updateMatrixWorld();
    for (const [kind, ref] of Object.entries(anchors) as [TourHandSpotKind, RefObject<HTMLDivElement | null> | undefined][]) {
      const el = ref?.current;
      if (!el) continue;
      const box = (el.offsetParent ?? el.parentElement)?.getBoundingClientRect();
      if (!box) continue;
      placeTourHandAnchor(el, tourHandSpot(kind, room, camera, { width: canvas.width, height: canvas.height }), canvas, box);
    }
  });
  return null;
}
