import { useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { blocksCamera } from "@/lib/cameraClearance";

/** A layer nothing renders or raycasts: the camera and every raycaster in the
 *  studio work on layer 0 only. Moving an object here takes it out of both. */
const OUT_OF_THE_WAY_LAYER = 31;

/**
 * Hides its children — from the eye AND from taps — while the camera is
 * within reach of them (see lib/cameraClearance). `visible = false` alone is
 * not enough: R3F's raycaster ignores visibility, so an invisible chandelier
 * would still swallow every tap. Layers it does respect.
 *
 * `centreY` is where the body's middle sits relative to this group's origin —
 * a hanging fixture's origin is the top of its body, so its centre is below.
 */
export function CameraClearance({
  radiusM, centreY = 0, children,
}: { radiusM: number; centreY?: number; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const hidden = useRef(false);
  const centre = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera }) => {
    const g = ref.current;
    if (!g) return;
    g.getWorldPosition(centre);
    centre.y += centreY;
    const hide = blocksCamera(camera.position, centre, radiusM);
    if (hide === hidden.current) return;
    hidden.current = hide;
    g.visible = !hide;
    g.traverse((o) => o.layers.set(hide ? OUT_OF_THE_WAY_LAYER : 0));
  });

  return <group ref={ref}>{children}</group>;
}
