import { usePickTap } from '@/features/studio/usePickTap'
import { isHidden } from '@/lib/ownedItems'
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { useShownFurniture } from "@/hooks/useShownFurniture";
import { useRoomStore } from "@/store/roomStore";
import type { RoomGeometry, Washer } from "@/store/types";
import { wallWalk } from "@/lib/plumbingRuns";
import { isDishwasher, isKitchenSink, machineSize, washerBox, WASHER_WALL_GAP_MM } from "@/lib/washer";
import { overlaps, type Rect } from "@/lib/aiDesignLayout";
import { placedFurnitureBoxes } from "@/features/studio/nextFurnitureSpot";
import { dragToPositionMm, railPointerHandlers, railRaycast } from "./TowelRails3D";
import { grabbedTarget, usePressDrag } from "./pressDrag";
import { useTranslation } from "react-i18next";
import { useHoldToDelete } from "@/hooks/useHoldToDelete";
import { useFixtureSelection, type FixtureSel } from "@/features/studio/fixtureSelection";
import { BoxOutline, FixtureCard3D, fixtureHoldItem } from "./FixtureCard";
import { noRaycast } from "./constants";
import { clashRedShown } from "@/lib/plumbingStageOn";
import { clashColor } from "@/lib/wallItemClash";
import { useWallItemClashes } from "@/features/studio/wallItemClashes";

/** A machine's width, depth and height, metres (a dishwasher's own size, 2026-11-16). */
const dims = (m: Washer) => {
  const s = machineSize(m);
  return { W: s.w / 1000, D: s.d / 1000, H: s.h / 1000 };
};
/** A dishwasher's control strip along the top of its front, metres. */
const STRIP_H = 0.07;
const STRIP = "#9CA3AF";
const BODY = "#F5F5F4";
const DOOR = "#374151";
const DOOR_R = 0.2;
const DOOR_Y = 0.5;
/** A kitchen sink's worktop and its bowl, metres (2026-11-18). */
const SINK_TOP_H = 0.03;
const SINK_TOP = "#6B7280";
const SINK_STEEL = "#C0C4C8";
const SINK_BOWL_W = 0.45;
const SINK_BOWL_D = 0.38;

/** Where a machine's box stands: its centre, off its wall into the room, facing the room (group local +Z = inward). */
export function washerPose(m: Washer, geometry: RoomGeometry): { x: number; y: number; z: number; rotY: number } | null {
  const w = wallWalk(geometry).find((x) => x.id === m.wallId);
  if (!w) return null;
  const t = Math.min(w.lengthM, Math.max(0, m.positionMm / 1000));
  const { D, H } = dims(m);
  const out = (WASHER_WALL_GAP_MM + D * 1000 / 2) / 1000;
  return { x: w.startX + w.dirX * t + w.nx * out, y: H / 2, z: w.startZ + w.dirZ * t + w.nz * out, rotY: Math.atan2(w.nx, w.nz) };
}

/**
 * The machines and kitchen sinks drawn for a view. All of them also on a wall hidden to look into the
 * room (mobile QA 2026-11-18, #338: a kitchen's sink and dishwasher on the wall nearest the camera went
 * missing): they stand on the floor like the furniture, which stays too. A kitchen sink standing in a
 * kitchen set is not drawn (kitchen re-check 2026-11-19 R1): the set's model has its own sink, and two showed.
 */
export function shownWashers<T extends Washer>(washers: readonly T[], geometry: RoomGeometry, kitchenSets: readonly Rect[]): T[] {
  return washers.filter((m) => {
    if (isHidden(m)) return false
    // A dishwasher too (mobile QA 2026-11-19, #345): built in behind the set's front, its body showed under the plinth.
    if ((!isKitchenSink(m) && !isDishwasher(m)) || !kitchenSets.length) return true
    const box = washerBox(geometry, m)
    return !box || !kitchenSets.some((set) => overlaps(box, set, 0))
  })
}

/**
 * The washing machines (spec 2026-11-13): a plain white box each with a dark round door, drawn in code.
 * In a plumbing stage a machine slides along its wall by drag; the store keeps it off doors,
 * windows, towel rails, other machines and the wall's ends.
 */
export function Washers3D({ controlsRef, onSelect }: {
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  /** Selects a machine, as a tap selects furniture (PR2; it opened the fixtures panel, #359). None while capturing a frame. */
  onSelect?: (sel: FixtureSel) => void;
  /** Not used: a machine stands on the floor and is drawn whatever wall is hidden (#338). */
  hiddenWalls?: ReadonlySet<string>;
}) {
  const washers = useRoomStore((s) => s.washers);
  const { t } = useTranslation();
  const pickTap = usePickTap();
  const { bind: holdBind, wasHeld } = useHoldToDelete();
  const selected = useFixtureSelection((s) => (s.sel?.kind === "machine" ? s.sel.id : null));
  // The kitchen sets' footprints: a kitchen sink in one is the set's own (R1).
  const furniture = useShownFurniture();
  const catalog = useRoomStore((s) => s.catalogFurniture);
  const own = useRoomStore((s) => s.userFurniture);
  const kitchenSets = useMemo(
    () => placedFurnitureBoxes(useRoomStore.getState()).filter((p) => p.kitchenRow)
      .map((p) => ({ x: p.x / 1000, z: p.y / 1000, w: p.w, d: p.d, rotation: p.rotation })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [furniture, catalog, own],
  );
  const geometry = useRoomStore((s) => s.geometry);
  const moveWasher = useRoomStore((s) => s.moveWasher);
  // Caught and dragged in a plumbing stage, with a phone's sheet closed too (#359).
  const draggable = useRoomStore((s) => s.plumbingDrag);
  // Touching furniture (2026-11-15): drawn in warning red in a plumbing stage.
  const clashes = useWallItemClashes();
  // Red with a phone's sheet closed too (phone QA #396 4).
  const red = useRoomStore(clashRedShown);
  const { camera, gl } = useThree();
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  // A press on a machine is a drag only once it moves, so a pinch on it zooms (QA #372 6; as a rail's).
  const held = useRef<{ id: string; wallId: string; plane: THREE.Plane; to: (fingerMm: number) => number } | null>(null);
  const drag = usePressDrag(controlsRef, camera, {
    onBegin: () => {
      useRoomStore.getState().beginWasherDrag();
      document.body.style.cursor = "grabbing";
    },
    onMove: (e) => {
      const h = held.current;
      if (!h) return;
      const r = gl.domElement.getBoundingClientRect();
      raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(h.plane, hit)) return;
      const at = dragToPositionMm(geometry, h.wallId, hit.x, hit.z);
      if (at != null) moveWasher(h.id, Math.round(h.to(at)));
    },
    onEnd: (started) => {
      held.current = null;
      if (started) useRoomStore.getState().endWasherDrag();
      document.body.style.cursor = "";
    },
  });

  if (washers.length === 0) return null;

  const start = (m: Washer, e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;   // a right-click is not a drag
    e.stopPropagation();
    const w = wallWalk(geometry).find((x) => x.id === m.wallId);
    if (!w) return;
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(w.nx, 0, w.nz), new THREE.Vector3(w.startX, 0, w.startZ));
    // Caught where the press hit it: the drag keeps that point under the finger (phone QA #405 2).
    const pressMm = dragToPositionMm(geometry, m.wallId, e.point.x, e.point.z);
    held.current = { id: m.id, wallId: m.wallId, plane, to: pressMm == null ? (f) => f : grabbedTarget(pressMm, m.positionMm) };
    drag.press({ pointerId: e.pointerId, clientX: e.nativeEvent.clientX, clientY: e.nativeEvent.clientY });
  };

  return (
    <group>
      {shownWashers(washers, geometry, kitchenSets).map((m) => {
        const pose = washerPose(m, geometry);
        if (!pose) return null;
        const { W, D, H } = dims(m);
        return (
          <group key={m.id} userData={{ pressItem: true }} position={[pose.x, pose.y, pose.z]} rotation={[0, pose.rotY, 0]} {...railPointerHandlers(
              draggable && selected === m.id, e => start(m, e),
              onSelect && (() => onSelect({ kind: "machine", id: m.id })), drag.dragged,
              onSelect && { down: e => holdBind(fixtureHoldItem({ kind: "machine", id: m.id }, t)).onPointerDown(e), wasHeld },
              selected === m.id ? undefined : pickTap,
            )}>
            <mesh castShadow receiveShadow raycast={railRaycast(draggable, !!onSelect)}>
              <boxGeometry args={[W, H, D]} />
              <meshStandardMaterial color={clashColor(BODY, red, !!clashes[m.id])} roughness={0.45} metalness={0.05} />
            </mesh>
            {isKitchenSink(m) ? (
              // A kitchen sink (2026-11-18): a worktop on the cabinet and a steel bowl in it. Beside a
              // kitchen set it stands inside the set's own cabinets.
              <>
                <mesh position={[0, H / 2 + SINK_TOP_H / 2, 0]} castShadow receiveShadow raycast={noRaycast}>
                  <boxGeometry args={[W, SINK_TOP_H, D]} />
                  <meshStandardMaterial color={SINK_TOP} roughness={0.5} />
                </mesh>
                <mesh position={[0, H / 2 + SINK_TOP_H + 0.001, 0.02]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
                  <planeGeometry args={[SINK_BOWL_W, SINK_BOWL_D]} />
                  <meshStandardMaterial color={SINK_STEEL} roughness={0.25} metalness={0.8} />
                </mesh>
              </>
            ) : isDishwasher(m) ? (
              // A dishwasher: a grey control strip along the top of its front.
              <mesh position={[0, H / 2 - STRIP_H / 2, D / 2 + 0.002]} raycast={noRaycast}>
                <planeGeometry args={[W - 0.02, STRIP_H]} />
                <meshStandardMaterial color={STRIP} roughness={0.4} metalness={0.3} />
              </mesh>
            ) : (
              <mesh position={[0, DOOR_Y - H / 2, D / 2 + 0.002]} raycast={noRaycast}>
                <circleGeometry args={[DOOR_R, 40]} />
                <meshStandardMaterial color={DOOR} roughness={0.3} metalness={0.2} />
              </mesh>
            )}
            {/* Selected (PR2): furniture's blue line round it, and its card over it. */}
            {selected === m.id && onSelect && (<>
              <BoxOutline w={W} h={H} d={D} />
              <FixtureCard3D sel={{ kind: "machine", id: m.id }} box={{ w: W, h: H, d: D }} />
            </>)}
          </group>
        );
      })}
    </group>
  );
}
