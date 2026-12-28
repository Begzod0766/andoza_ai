import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import type * as THREE from "three";
import { loadingShape } from "./loadingShape";

/** What a piece is drawn as while its model is still loading, in metres. */
export interface PlaceholderSize { w: number; d: number; h: number }

const DEFAULT_SIDE = 0.6;
const APPEAR_S = 0.22;

/** Pieces that were drawn as a placeholder: only they grow in when the model arrives. */
const waited = new Set<string>();

/** Record that a piece was drawn as a placeholder (the placeholder does this when it mounts). */
export function markWaited(itemId: string): void {
  waited.add(itemId);
}

/**
 * How big a just-loaded model is drawn this frame, from 0.85 up to 1 over a
 * fifth of a second; null once it has finished, or when the piece never
 * waited (a reload of the room must not make every piece bounce).
 */
export function appearScale(itemId: string, startedAt: number, now: number): number | null {
  if (!waited.has(itemId)) return null;
  const t = Math.min(1, (now - startedAt) / APPEAR_S);
  if (t >= 1) {
    waited.delete(itemId);
    return 1;
  }
  return 0.85 + 0.15 * (1 - Math.pow(1 - t, 3));
}


/**
 * The size to draw for a piece whose model has not arrived: its catalogue
 * footprint and height, or a modest cube where the catalogue does not say.
 */
export function placeholderSize(w: number | undefined, d: number | undefined, h: number | undefined): PlaceholderSize {
  const ok = (v: number | undefined) => (typeof v === "number" && isFinite(v) && v > 0.05 ? v : DEFAULT_SIDE);
  return { w: ok(w), d: ok(d), h: ok(h) };
}

// Keep the same drag target, angle and footprint until the GLB replaces it.
export function FurniturePlaceholder({
  itemId, name, x, y = 0, z, rotation, size, isDragging, dragPosRef, onPointerDown,
}: {
  itemId: string;
  name: string;
  x: number;
  /** Its bottom above the floor, metres: a hung piece's height (spec 2026-12-02); 0 on the floor. */
  y?: number;
  z: number;
  rotation: number;
  size: PlaceholderSize;
  isDragging: boolean;
  dragPosRef: RefObject<THREE.Vector3>;
  onPointerDown: (e: ThreeEvent<PointerEvent>) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const { w, d, h } = size;
  const shape = useMemo(() => loadingShape(name, { w, d, h }), [name, w, d, h]);
  useEffect(() => () => shape.dispose(), [shape]);
  useEffect(() => {
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) markWaited(itemId);
  }, [itemId]);

  useFrame(() => {
    if (isDragging && groupRef.current && dragPosRef.current) {
      groupRef.current.position.copy(dragPosRef.current);
    }
  });

  return (
    <group ref={groupRef} position={[x, y, z]} rotation={[0, rotation, 0]}>
      <mesh geometry={shape} onPointerDown={onPointerDown}>
        <meshStandardMaterial color="#b9bec3" roughness={0.9} transparent opacity={0.73} />
      </mesh>
    </group>
  );
}
