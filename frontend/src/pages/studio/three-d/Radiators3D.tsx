import { useMemo } from "react";
import { useRoomStore } from "@/store/roomStore";
import { RADIATOR_H_MM, RADIATOR_SECTION_MM, radiatorPose, saneRadiators } from "@/lib/radiator";
import { noRaycast } from "./constants";

const SEC_W = RADIATOR_SECTION_MM / 1000;
const H = RADIATOR_H_MM / 1000;
const DEPTH = 0.08;
const WHITE = "#F3F4F6";

/**
 * The room's heating radiators (part D, 2026-12-06): a row of white sections on their wall, as
 * many as the panel set. Drawn from the Montaj stage on; not dragged (the panel moves them).
 */
export function Radiators3D({ hiddenWalls }: { hiddenWalls?: ReadonlySet<string> }) {
  const geometry = useRoomStore((s) => s.geometry);
  const raw = useRoomStore((s) => s.designState.radiators);
  const items = useMemo(
    () => saneRadiators(raw, geometry)
      .filter((r) => !hiddenWalls?.has(r.wallId))
      .map((r) => ({ r, pose: radiatorPose(r, geometry) }))
      .filter((x): x is { r: (typeof x)["r"]; pose: NonNullable<(typeof x)["pose"]> } => x.pose !== null),
    [raw, geometry, hiddenWalls],
  );
  return (
    <>
      {items.map(({ r, pose }) => (
        <group key={r.id} position={[pose.x, pose.y, pose.z]} rotation={[0, pose.rotY, 0]}>
          {Array.from({ length: r.sections }, (_, i) => (
            <mesh
              key={i}
              position={[(i - (r.sections - 1) / 2) * SEC_W, 0, 0]}
              raycast={noRaycast}
              castShadow
              receiveShadow
            >
              {/* A section a little narrower than its pitch, so the gaps between them read. */}
              <boxGeometry args={[SEC_W - 0.008, H, DEPTH]} />
              <meshStandardMaterial color={WHITE} roughness={0.35} metalness={0.05} />
            </mesh>
          ))}
          {/* The top and bottom collectors that join the sections. */}
          {[H / 2 - 0.04, -H / 2 + 0.04].map((y) => (
            <mesh key={y} position={[0, y, -0.005]} raycast={noRaycast}>
              <boxGeometry args={[r.sections * SEC_W, 0.05, DEPTH - 0.02]} />
              <meshStandardMaterial color={WHITE} roughness={0.35} metalness={0.05} />
            </mesh>
          ))}
        </group>
      ))}
    </>
  );
}
