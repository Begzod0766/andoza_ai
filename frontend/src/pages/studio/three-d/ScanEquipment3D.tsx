import { useMemo } from "react";
import type { RoomScan } from "@/lib/api";
import type { RoomGeometry } from "@/store/roomStore";
import { equipmentMeshes, scanBoxMeshes } from "@/lib/scanEquipment";
import { useRoomStore } from "@/store/roomStore";

/**
 * Monitors, PC towers, the AC, a projector, a whiteboard or a TV the scan's vision call saw
 * (`room_scan.finish_analysis.equipment`, lib/scanEquipment), as plain boxes. The owner's own, not
 * in the store: never selected, moved or priced. With them, the scanned pieces kept as plain boxes of
 * their size (designState.scanBoxes: no catalog model fits them).
 */
export function ScanEquipment3D({ roomScan, geometry, ceilingM }: {
  roomScan: RoomScan | null | undefined;
  geometry: RoomGeometry;
  ceilingM: number;
}) {
  const equipment = roomScan?.finish_analysis?.equipment;
  const scanBoxes = useRoomStore((s) => s.designState.scanBoxes);
  const meshes = useMemo(
    () => [...equipmentMeshes(equipment, geometry.vertices, ceilingM), ...scanBoxMeshes(scanBoxes, ceilingM)],
    [equipment, geometry.vertices, ceilingM, scanBoxes],
  );
  if (meshes.length === 0) return null;
  return (
    <group name="scan-equipment">
      {meshes.map((m, i) => (
        <mesh key={i} position={[m.x, m.y, m.z]} rotation={[0, m.rotationY, 0]} castShadow raycast={() => null}>
          <boxGeometry args={[m.width, m.height, m.depth]} />
          <meshStandardMaterial color={m.color} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}
