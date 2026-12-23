import { useEffect } from "react";
import { useProgress } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { capturePanoramaCanvas, panoramaSeamYaw } from "@/lib/panorama360";
import { useRoomStore } from "@/store/roomStore";
import { placedFurnitureBoxes } from "@/features/studio/nextFurnitureSpot";
import { SNAP_EVENT, type SnapRequest } from "@/lib/panoramaSnap";
import { cameraSpotWorld } from "@/lib/roomCentre";
import type { RoomGeometry } from "@/store/roomStore";

/**
 * Answers the render sheet's request for a panorama of the room.
 *
 * Always mounted inside the Canvas, unlike the 360 camera, which only listens
 * while it is the active mode: the render sheet should be able to ask whatever
 * the user happens to be looking at.
 */
export function PanoramaSnap({ geometry }: {
  /** The room's outline. The snapshot is taken from the middle of the floor, or
   *  the nearest free floor when furniture stands there — `cameraSpotWorld` —
   *  and not from the world origin, which is only the
   *  middle of a rectangle. In a drawn L-shaped room the origin is the mean of
   *  the outline's vertices and sits in the cut-away notch, so the render sheet
   *  used to send the gateway a panorama of the inside of a wall. */
  geometry: RoomGeometry;
}) {
  const { gl, scene, invalidate } = useThree();

  useEffect(() => {
    let mounted = true;
    const handler = async (e: Event) => {
      const request = (e as CustomEvent<SnapRequest>).detail;
      try {
        // Entering the room remounts wall attachments hidden in the cutaway.
        // Let them commit and wait for texture/model loads before charging.
        const { withCaptureLighting } = await import("@/lib/captureLighting");
        const deadline = performance.now() + 14000;
        let quietFrames = 0;
        while (quietFrames < 3) {
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          if (!mounted || performance.now() >= deadline) {
            request.resolve(null);
            return;
          }
          quietFrames = useProgress.getState().active ? 0 : quietFrames + 1;
        }
        // Turned so the picture's seam, which the render service blurs, is not on the furniture (kitchen
        // re-check 2026-11-19). Read at the moment of the request: the room as it is now. A rug lies flat.
        const boxes = placedFurnitureBoxes(useRoomStore.getState());
        // Clear of the furniture (cameraSpotWorld): never from inside the sofa. The 360 view
        // stands at the same point, so the user looks round what is sent.
        const eye = cameraSpotWorld(geometry, boxes);
        const pieces = boxes.filter((p) => p.role !== "rug")
          .map((p) => ({ x: p.x / 1000, z: p.y / 1000, w: p.w, d: p.d, rotation: p.rotation }));
        const roles = new Map(boxes.map(b => [b.id, b.role]));
        request.resolve(withCaptureLighting(scene, roles, () =>
          capturePanoramaCanvas(gl, scene, eye, panoramaSeamYaw(eye, pieces))
        ));
      } catch {
        request.resolve(null); // a GPU that would not grant the render target
      } finally {
        invalidate();
      }
    };
    window.addEventListener(SNAP_EVENT, handler);
    return () => { mounted = false; window.removeEventListener(SNAP_EVENT, handler); };
  }, [gl, scene, geometry, invalidate]);

  return null;
}
