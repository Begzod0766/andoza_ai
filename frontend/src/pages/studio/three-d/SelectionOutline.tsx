import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { noRaycast } from "./constants";

/**
 * What a selected surface looks like: a blue line round its edge, and
 * nothing on the surface itself.
 *
 * Walls, floors and ceilings used to be tinted blue all over (an emissive
 * glow, or a translucent plane laid on top), which hid the very finish the
 * user was choosing — "it should be blue line edge around only not surface".
 * Doors and windows already drew an edge; this is the same look for the rest.
 *
 * Drawn over everything (no depth test), so the line is never half-buried in
 * the surface it outlines, and a little off the surface anyway for the
 * z-fighting of the rest of the scene against it.
 *
 * Never a target for a tap (phone QA 2026-12-21 F4): three's lines catch any ray passing within a metre
 * of them (Raycaster.params.Line.threshold), so the outline of a selected wall took taps on the empty sky
 * above it and opened the wall's ring, and with no depth test it did so for a wall the cutaway had hidden
 * too. The surface itself is what takes its taps.
 */
const SELECTION_BLUE = "#2563EB";

/** The outline's raycast: none (see above). */
export const outlineRaycast = noRaycast;

export function SelectionOutline({ geometry, position, rotation }: {
  /** The surface's own geometry: its outer edges are the outline. */
  geometry: THREE.BufferGeometry;
  position?: [number, number, number];
  rotation?: [number, number, number];
}) {
  const edges = useMemo(() => new THREE.EdgesGeometry(geometry), [geometry]);
  useEffect(() => () => edges.dispose(), [edges]);
  return (
    <lineSegments geometry={edges} position={position} rotation={rotation} renderOrder={998} raycast={outlineRaycast}>
      <lineBasicMaterial color={SELECTION_BLUE} depthTest={false} transparent opacity={0.95} />
    </lineSegments>
  );
}

/** The outline of a `w` x `h` rectangle, in its own XY plane. */
export function RectOutline({ w, h, position, rotation }: {
  w: number; h: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
}) {
  const geo = useMemo(() => new THREE.PlaneGeometry(w, h), [w, h]);
  useEffect(() => () => geo.dispose(), [geo]);
  return <SelectionOutline geometry={geo} position={position} rotation={rotation} />;
}
