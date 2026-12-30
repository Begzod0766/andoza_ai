import { useMemo, useRef } from "react";
import { useWallFocusStore, VIEW_TURN } from "@/store/wallFocusStore";
import { wallFraming } from "@/lib/wallFraming";
import { wallDefsFromVertices } from "@/lib/wallDefsFromVertices";
import { pickSideWalls, topViewFraming } from "@/lib/viewPresets";

import type { RoomGeometry } from "@/store/roomStore";
import { rendersAsAbcdRectangle } from "@/lib/borrowedOpenings";

type Vec3 = [number, number, number];

/** A wizard rectangle can have no vertices until the first reload, or an old
 * outline after a wall edit. Use the same four walls that RoomShell draws. */
export function cameraOutline(geometry: RoomGeometry): RoomGeometry["vertices"] {
  if (!rendersAsAbcdRectangle(geometry)) return geometry.vertices;
  const [{ length: width }, { length: depth }] = geometry.walls;
  return [[0, 0], [width, 0], [width, depth], [0, depth]];
}

/**
 * Where CameraAnimator should take the camera: the room's (or the flat's) framing, or —
 * right after a wall chip press — that wall.
 *
 * A wall press is a one-off request, not a mode: any later framing request (a preset or
 * recentre bumping `presetVersion`, the flat toggle changing `framedKey`) takes over again.
 * The wall goal is keyed on its numbers, like the framing, so a geometry write-back with the
 * same values does not hand the animator new arrays and send the camera flying back.
 */
export function useCameraGoal({ framedCam, framedKey, presetVersion, vertices, wallIds, height, fovDeg, aspect }: {
  framedCam: { position: Vec3; target: Vec3 };
  framedKey: string;
  presetVersion: number;
  vertices: [number, number][] | undefined;
  wallIds: string[];
  height: number;
  fovDeg: number;
  /** The canvas's width / height. */
  aspect: number;
}): { position: Vec3; target: Vec3; version: number } {
  const turnTo = useWallFocusStore((st) => st.turnTo);
  const nonce = useWallFocusStore((st) => st.nonce);

  // What the latest press was made against: the press stays live only while neither the
  // preset nor the framing has moved on since.
  const stamp = useRef({ nonce, preset: presetVersion, framed: framedKey });
  if (stamp.current.nonce !== nonce) stamp.current = { nonce, preset: presetVersion, framed: framedKey };
  const live = stamp.current.preset === presetVersion && stamp.current.framed === framedKey;

  const raw = useMemo(() => {
    if (!turnTo || !vertices || vertices.length < 3) return null;
    const walls = Object.values(wallDefsFromVertices(vertices, wallIds));
    // A ready view (spec 2026-12-04, 6A): the sides are named from the room's opening view.
    if (turnTo.startsWith(VIEW_TURN)) {
      const view = turnTo.slice(VIEW_TURN.length);
      if (view === "top") return topViewFraming(walls, framedCam, { heightM: height, fovDeg, aspect });
      const side = pickSideWalls(walls, framedCam)[view as "front" | "left" | "right"] ?? null;
      return wallFraming(walls, side, { height, fovDeg, aspect });
    }
    return wallFraming(walls, turnTo, { height, fovDeg, aspect });
  }, [turnTo, vertices, wallIds, height, fovDeg, aspect, framedCam]);
  const key = JSON.stringify(raw);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the numbers
  const wallFrame = useMemo(() => raw, [key]);

  const goal = live && wallFrame ? wallFrame : framedCam;
  return { position: goal.position, target: goal.target, version: presetVersion + nonce };
}
