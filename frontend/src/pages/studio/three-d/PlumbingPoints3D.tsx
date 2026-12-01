import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Line } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useStore } from "zustand";
import type { Line2, OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { useRoomStore } from "@/store/roomStore";
import type { PlumbingPoint, RoomGeometry } from "@/store/roomStore";
import { riserPose, roomRiser, wallWalk } from "@/lib/plumbingRuns";
import { plumbingLayerShown } from "@/lib/plumbingStageOn";
import { pipeScheme, pathToPoint, schemeInput, routeOf, WATER_TRUNK_HEIGHTS, WATER_TRUNK_MM, schemePolylines, drawnPoints, FLOOR_LIFT_M, PIPE_COLOUR as COLOUR } from "@/lib/pipeScheme";
import { withRailPoints } from "@/lib/towelRail";
import { withWasherPoints } from "@/lib/washer";
import type { RiserAt } from "@/lib/plumbingRuns";
import { createPipeTap, itemInFront, pipeClickStops, pipeHitRadius } from "./pipeTap";
import type { SchemeKind } from "@/lib/pipeScheme";
import { usePipeSelection } from "@/features/studio/pipeSelection";
import { tapNote } from "@/lib/tapDebug";
import { usePipeGrow, runLengths, writeCut, type PipeGrow } from "./usePipeGrow";
import type { SchemePolyline } from "@/lib/pipeScheme";

type Pt = [number, number, number];
const HEAD_RADIUS = 0.02;

/** A scheme line's width, px: the Ø110 way thicker. */
export const lineWidth = (diameterMm: number) => (diameterMm === 110 ? 4 : 2);
/** A growing pipe's width: its static self's, so the hand-over at the end does not thin it (phone QA 2026-11-29). */
export const growWidth = (diameterMm: number) => lineWidth(diameterMm);
const NO_SEGMENTS = new Float32Array(0);

/**
 * A pipe drawn only as far as `getT()` says (0…1 of its length), re-cut every frame on the lines' own
 * geometry and head: no React state per frame. One fat line per run, built once at its full length (so the
 * GPU keeps every segment; three caches a geometry's instance count on its first draw), whose segment array
 * is rewritten in place each frame with `instanceCount` set to the segments the cut has reached. A run the
 * cut has not reached is hidden; a small glowing head sits at the growing end while it is under way.
 */
export function GrowLine({ runs, colour, width, getT }: { runs: Pt[][]; colour: string; width: number; getT: () => number }) {
  const lines = useRef<Array<Line2 | null>>([]);
  const head = useRef<THREE.Mesh>(null);
  const lengths = useMemo(() => runLengths(runs), [runs]);
  const arrays = useRef<Float32Array[]>([]);
  useFrame(() => {
    const t = getT();
    const out = arrays.current;
    out.length = runs.length;
    for (let i = 0; i < runs.length; i++) {
      const l = lines.current[i];
      out[i] = l ? ((l.geometry.attributes.instanceStart as THREE.InterleavedBufferAttribute).data.array as Float32Array) : NO_SEGMENTS;
    }
    const counts = writeCut(runs, lengths, t, out);
    let tip = -1;
    for (let i = 0; i < runs.length; i++) {
      const l = lines.current[i];
      const n = counts[i];
      if (n > 0) tip = i;
      if (!l) continue;
      l.visible = n > 0;
      if (n > 0) {
        l.geometry.instanceCount = n;
        (l.geometry.attributes.instanceStart as THREE.InterleavedBufferAttribute).data.needsUpdate = true;
      }
    }
    if (head.current) {
      head.current.visible = tip >= 0 && t < 1;
      if (tip >= 0) { const a = out[tip], o = (counts[tip] - 1) * 6; head.current.position.set(a[o + 3], a[o + 4], a[o + 5]); }
    }
  });
  return (
    <group>
      {runs.map((r, i) => (
        // No `visible` prop: drei spreads it onto the LineMaterial too, and a hidden material is never drawn
        // (iOS QA #409). The Line2 alone is hidden here until useFrame shows its cut.
        <Line key={i} ref={(l: Line2 | null) => { if (l && !lines.current[i]) l.visible = false; lines.current[i] = l; }} points={r} color={colour} lineWidth={width} frustumCulled={false} />
      ))}
      <mesh ref={head} visible={false}>
        <sphereGeometry args={[HEAD_RADIUS, 12, 12]} />
        <meshStandardMaterial color={colour} emissive={colour} emissiveIntensity={1} />
      </mesh>
    </group>
  );
}

/** The pipes that are growing: the whole scheme once per session, or the path to a new point from the riser. */
function GrowingPipes({ grow, whole, pipes, paths }: {
  grow: PipeGrow; whole: boolean; pipes: SchemePolyline[]; paths: Array<{ id: string; kind: PlumbingPoint["kind"]; diameterMm: number; runs: Pt[][] }>;
}) {
  // One set of runs per line, kept while the scheme is the same: a new array would rebuild the line's geometry.
  const wholeRuns = useMemo(() => (whole ? pipes.map((l) => [drawnPoints(l)]) : []), [whole, pipes]);
  if (whole) {
    // Trunks in the first half of the reveal, branches in the second.
    return (
      <>
        {pipes.map((l, i) => {
          const branch = l.key.startsWith("branch-");
          return (
            <GrowLine key={l.key} runs={wholeRuns[i]} colour={COLOUR[l.kind]} width={growWidth(l.diameterMm)}
              getT={() => { const w = grow.wholeScheme ?? 1; return branch ? Math.min(1, Math.max(0, w * 2 - 1)) : Math.min(1, w * 2); }} />
          );
        })}
      </>
    );
  }
  return (
    <>
      {paths.map((p) => <GrowLine key={p.id} runs={p.runs} colour={COLOUR[p.kind]} width={growWidth(p.diameterMm)} getT={() => grow.growing.get(p.id) ?? 1} />)}
    </>
  );
}

/** What a tap on a pipe hands its listener (Task 11 selects the pipe with it). */
export type PipeHit = { kind: SchemeKind; diameterMm: number; point: THREE.Vector3; key: string };

/**
 * A tube along a drawn polyline, one straight piece per segment; null where it has no length. Not one curve
 * through the corners: a CatmullRom between them bowed up to 30 cm off a trunk, out behind its wall, so a tap
 * on the trunk missed it and went to the wall's ring (phone QA 2026-11-29).
 */
export function hitTube(points: Pt[], radius: number): THREE.BufferGeometry | null {
  const pts = points.filter((q, i) => i === 0 || Math.hypot(q[0] - points[i - 1][0], q[1] - points[i - 1][1], q[2] - points[i - 1][2]) > 1e-4);
  if (pts.length < 2) return null;
  const pieces = pts.slice(1).map((q, i) =>
    new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(...pts[i]), new THREE.Vector3(...q)), 1, radius, 6, false));
  if (pieces.length === 1) return pieces[0];
  const merged = mergeGeometries(pieces);
  pieces.forEach((g) => g.dispose());
  return merged;
}

/**
 * The static pipes' hit targets (spec 2026-11-24 § B): one unseen tube per polyline, 3 cm in radius, 5 cm
 * on a touch screen. A press on one that no item is in front of is the pipe's: the wall behind must not
 * take it (claimItemPress), and a tap that does not move, hold or pinch ends in `onTap`. A tube draws nothing.
 */
function PipeHitTubes({ pipes, onTap }: { pipes: SchemePolyline[]; onTap?: (e: PointerEvent, hit: PipeHit) => void }) {
  const radius = useMemo(() => pipeHitRadius(), []);
  // No tubes are built while a drag is under way (history not tracking: the one drag signal, as in usePipeGrow).
  const dragActive = useStore(useRoomStore.temporal, (t) => !t.isTracking);
  const tubes = useMemo(() => dragActive ? [] : pipes.flatMap((l) => {
    const geometry = hitTube(drawnPoints(l), radius);
    return geometry ? [{ key: l.key, kind: l.kind, diameterMm: l.diameterMm, geometry }] : [];
  }), [pipes, radius, dragActive]);
  useEffect(() => () => { tubes.forEach((t) => t.geometry.dispose()); }, [tubes]);
  const hit = useRef<PipeHit | null>(null);
  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;
  const [tap] = useState(() => createPipeTap({ onTap: (e) => { if (hit.current) onTapRef.current?.(e, hit.current); } }));
  useEffect(() => () => tap.dispose(), [tap]);
  return (
    <>
      {tubes.map((t) => (
        <mesh key={t.key} geometry={t.geometry} userData={{ pipe: { kind: t.kind, diameterMm: t.diameterMm } }}
          onPointerDown={(e: ThreeEvent<PointerEvent>) => {
            if (e.button !== 0 || itemInFront(e.intersections, e.distance)) { tapNote("pipe-hit", `${t.key} lost: item in front`); return; }
            tapNote("pipe-hit", `${t.key} at ${e.distance.toFixed(2)} m, ${e.intersections.length} hits`);
            e.stopPropagation();
            hit.current = { kind: t.kind, diameterMm: t.diameterMm, point: e.point.clone(), key: t.key };
            tap.press(e.nativeEvent);
          }}
          // The click a press trails goes to every object the press hit: a window behind the pipe must not get it.
          onClick={(e: ThreeEvent<MouseEvent>) => { if (pipeClickStops(e.intersections, e.distance)) e.stopPropagation(); }}>
          {/* visible={false}: not drawn, still raycast (Mesh.raycast ignores material.visible). */}
          <meshBasicMaterial visible={false} />
        </mesh>
      ))}
    </>
  );
}

/** The collector's box, metres (2026-11-18): 40 wide, 25 tall, 8 deep, its middle 30 cm up (at the default trunk), 6 cm off the wall. */
const COLLECTOR = { w: 0.4, h: 0.25, d: 0.08, y: 0.3, out: 0.06 };

/** The short pipe from the riser into the collector box (2026-11-18), at the water lines' height: the lines
 * meet at the riser, the box stands beside it. */
export function collectorFeed(geometry: RoomGeometry, riser: RiserAt, trunkMm = WATER_TRUNK_MM): [[number, number, number], [number, number, number]] | null {
  const r = riserPose(riser, geometry);
  const b = collectorPose(geometry, riser, trunkMm);
  // A floor feed is lifted as every floor line is (drawnPoints), so the floor does not cover it.
  const y = Math.max(trunkMm / 1000, FLOOR_LIFT_M);
  return r && b ? [[r.x, y, r.z], [b.x, y, b.z]] : null;
}

/**
 * Where the collector stands: on the riser's wall at the riser, its whole width on the wall; facing the room (local +Z).
 * It follows the water trunk's height so its feed meets it (2026-11-24): its bottom at the trunk (on the floor for a
 * floor trunk, at 1 m for a high one); at the default 200 mm it keeps its old 30 cm middle, so no room changes.
 */
export function collectorPose(geometry: RoomGeometry, riser: RiserAt, trunkMm = WATER_TRUNK_MM): { x: number; y: number; z: number; rotY: number } | null {
  const w = wallWalk(geometry).find((x) => x.id === riser.wallId);
  if (!w) return null;
  const half = Math.min(COLLECTOR.w / 2, w.lengthM / 2);
  const t = Math.min(w.lengthM - half, Math.max(half, riser.positionMm / 1000));
  const y = trunkMm === WATER_TRUNK_MM ? COLLECTOR.y : trunkMm / 1000 + COLLECTOR.h / 2;
  return { x: w.startX + w.dirX * t + w.nx * COLLECTOR.out, y, z: w.startZ + w.dirZ * t + w.nz * COLLECTOR.out, rotY: Math.atan2(w.nx, w.nz) };
}

const RADIUS = 0.04;
const OFF_WALL = 0.01;

/** Where a point's disc sits: on its wall, at its height, facing into the room (spec 2026-11-08). */
export function plumbingPointPose(point: PlumbingPoint, geometry: RoomGeometry): { x: number; y: number; z: number; rotY: number } | null {
  const w = wallWalk(geometry).find((x) => x.id === point.wallId);
  if (!w) return null;
  const t = Math.min(w.lengthM, Math.max(0, point.positionMm / 1000));
  return {
    x: w.startX + w.dirX * t + w.nx * OFF_WALL,
    y: Math.max(point.heightMm / 1000, RADIUS),
    z: w.startZ + w.dirZ * t + w.nz * OFF_WALL,
    rotY: Math.atan2(w.nx, w.nz),
  };
}

/**
 * The drain and water points on the walls, as small coloured discs; a point added by hand can be
 * dragged along its wall and up or down (a fixture's own points move with the fixture). While the
 * Quvurlar stage's toggle is on the room's pipe scheme is drawn: a trunk per pipe kind along the
 * walls and a vertical branch to each point (spec 2026-11-11), the Ø110 way thicker.
 */
export function PlumbingPoints3D({ controlsRef, hiddenWalls, onPipeTap }: {
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  hiddenWalls?: ReadonlySet<string>;
  /** A tap on a pipe: the studio selects it (usePipeSelection) and its card opens. */
  onPipeTap?: (e: PointerEvent, hit: PipeHit) => void;
}) {
  const saved = useRoomStore((s) => s.plumbing);
  const towelRails = useRoomStore((s) => s.towelRails);
  const washers = useRoomStore((s) => s.washers);
  const geometry = useRoomStore((s) => s.geometry);
  // A towel rail's two points are worked out from it, never saved: drawn with the rest.
  const plumbing = useMemo(() => withWasherPoints(withRailPoints(saved, towelRails, geometry), washers, geometry), [saved, towelRails, washers, geometry]);
  const showPipeRuns = useRoomStore((s) => s.showPipeRuns);
  const pickedKey = usePipeSelection((s) => s.sel?.key ?? null);
  // Only in the 3D at Quvurlar or while a plumbing panel is on (prod check 2026-11-18: the points were in a render).
  const layer = useRoomStore((s) => plumbingLayerShown(s));
  const manualRiser = useRoomStore((s) => s.plumbingRiser);
  const collector = useRoomStore((s) => s.designState.waterScheme === "collector");
  const pipeAvoid = useRoomStore((s) => s.designState.pipeAvoid);
  const waterTrunk = useRoomStore((s) => s.designState.waterTrunk);
  const route = useMemo(() => routeOf({ pipeAvoid, waterTrunk }), [pipeAvoid, waterTrunk]);
  const movePlumbing = useRoomStore((s) => s.movePlumbing);
  const { camera, gl } = useThree();
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const [dragging, setDragging] = useState<string | null>(null);
  const draggingRef = useRef<string | null>(null);

  useEffect(() => {
    if (!dragging) return;
    const point = useRoomStore.getState().plumbing.find((p) => p.id === dragging);
    const w = point && wallWalk(geometry).find((x) => x.id === point.wallId);
    if (!w) return;
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(w.nx, 0, w.nz), new THREE.Vector3(w.startX, 0, w.startZ));
    const hit = new THREE.Vector3();
    const move = (e: PointerEvent) => {
      const r = gl.domElement.getBoundingClientRect();
      raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return;
      const along = (hit.x - w.startX) * w.dirX + (hit.z - w.startZ) * w.dirZ;
      movePlumbing(dragging, {
        positionMm: Math.round(Math.min(w.lengthM, Math.max(0, along)) * 1000),
        heightMm: Math.round(Math.max(0, hit.y) * 1000),
      });
    };
    const end = () => {
      useRoomStore.getState().endPlumbingDrag();
      draggingRef.current = null;
      setDragging(null);
      if (controlsRef.current) controlsRef.current.enabled = true;
      document.body.style.cursor = "";
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); };
  }, [dragging, geometry, camera, gl, raycaster, movePlumbing, controlsRef]);

  // The scene can go away mid-drag: the drag ends with it, or undo stays paused and the camera locked.
  useEffect(() => () => {
    if (!draggingRef.current) return;
    useRoomStore.getState().endPlumbingDrag();
    if (controlsRef.current) controlsRef.current.enabled = true;
    document.body.style.cursor = "";
  }, [controlsRef]);

  const riserAt = useMemo(() => roomRiser(geometry, manualRiser), [geometry, manualRiser]);
  const pipes = useMemo(
    () => (layer && showPipeRuns ? schemePolylines(geometry, pipeScheme(geometry, riserAt, plumbing, collector, route), hiddenWalls) : []),
    [layer, showPipeRuns, geometry, plumbing, hiddenWalls, riserAt, collector, route],
  );

  // Growing from the riser (spec 2026-11-24 § A). Every drag (a point, the riser, a rail, a machine) pauses the undo
  // history, so "history is not tracking" is the one signal for all of them. Capture and render paths leave the pipe
  // layer off (the 360 and the camera stations force the full view), which turns `enabled` off with it.
  const dragActive = useStore(useRoomStore.temporal, (t) => !t.isTracking);
  const roomId = useRoomStore((s) => s.roomId);
  const pointIds = useMemo(() => plumbing.map((p) => p.id), [plumbing]);
  const grow = usePipeGrow({ pointIds, enabled: layer && showPipeRuns, suppress: dragActive || dragging != null, roomKey: roomId });
  const growingIds = grow.active ? [...grow.growing.keys()].sort().join("|") : "";
  const wholeGrowing = grow.active && grow.wholeScheme !== null;
  const paths = useMemo(() => {
    if (!growingIds || wholeGrowing) return [];
    const riserMm = schemeInput(geometry, riserAt, plumbing, collector, route).riserMm;
    const scheme = pipeScheme(geometry, riserAt, plumbing, collector, route);
    return growingIds.split("|").flatMap((id) => {
      const p = plumbing.find((q) => q.id === id);
      const runs = p ? pathToPoint(geometry, scheme, riserMm, id, hiddenWalls) : [];
      const diameterMm = scheme.branches.find((b) => b.pointId === id)?.diameterMm ?? 20;
      return p && runs.length > 0 ? [{ id, kind: p.kind, diameterMm, runs: runs.map((r) => drawnPoints({ key: id, kind: p.kind, diameterMm, points: r })) }] : [];
    });
  }, [growingIds, wholeGrowing, geometry, riserAt, plumbing, collector, route, hiddenWalls]);
  // While the whole scheme grows the static pipes wait for it. While points grow, the static scheme is the
  // one WITHOUT them, so the trunk stretch a new point adds waits for its grow too, not just its branch.
  const staticPipes = useMemo(() => {
    if (wholeGrowing) return [];
    if (paths.length === 0) return pipes;
    const held = new Set(paths.map((p) => p.id));
    return schemePolylines(geometry, pipeScheme(geometry, riserAt, plumbing.filter((p) => !held.has(p.id)), collector, route), hiddenWalls);
  }, [wholeGrowing, paths, pipes, geometry, riserAt, plumbing, collector, route, hiddenWalls]);
  const trunkMm = WATER_TRUNK_HEIGHTS[route.waterTrunk ?? 'default'];
  const box = layer && showPipeRuns && collector && !hiddenWalls?.has(riserAt.wallId) ? collectorPose(geometry, riserAt, trunkMm) : null;
  const feed = box ? collectorFeed(geometry, riserAt, trunkMm) : null;
  if (plumbing.length === 0 || !layer) return null;

  const start = (p: PlumbingPoint, e: ThreeEvent<PointerEvent>) => {
    if (p.fixtureId || p.railId || p.washerId || e.button !== 0) return;   // not a fixture's or a rail's point, not a right-click
    e.stopPropagation();
    useRoomStore.getState().beginPlumbingDrag();
    draggingRef.current = p.id;
    setDragging(p.id);
    if (controlsRef.current) controlsRef.current.enabled = false;
    document.body.style.cursor = "grabbing";
  };

  return (
    <group>
      {plumbing.filter((p) => !hiddenWalls?.has(p.wallId)).map((p) => {
        const pose = plumbingPointPose(p, geometry);
        if (!pose) return null;
        return (
          <mesh key={p.id} position={[pose.x, pose.y, pose.z]} rotation={[Math.PI / 2, 0, -pose.rotY]} userData={{ pressItem: true }} onPointerDown={(e) => start(p, e)}>
            <cylinderGeometry args={[RADIUS, RADIUS, 0.01, 20]} />
            <meshStandardMaterial color={COLOUR[p.kind]} emissive={COLOUR[p.kind]} emissiveIntensity={0.25} />
          </mesh>
        );
      })}
      {staticPipes.map((l) => (
        // The tapped line joins the transparent pass (opacity 1) so its glow's renderOrder can put the glow first.
        <Line key={l.key} points={drawnPoints(l)} color={COLOUR[l.kind]} lineWidth={lineWidth(l.diameterMm) + (l.key === pickedKey ? 2 : 0)}
          {...(l.key === pickedKey ? { transparent: true, renderOrder: 1 } : {})} />
      ))}
      {/* The tapped pipe's glow: the same line, wider and faint, drawn beneath it (before it, Task 11 review). */}
      {staticPipes.filter((l) => l.key === pickedKey).map((l) => (
        <Line key={`glow-${l.key}`} points={drawnPoints(l)} color={COLOUR[l.kind]} lineWidth={lineWidth(l.diameterMm) + 7} transparent opacity={0.35} depthWrite={false} renderOrder={-1} />
      ))}
      <PipeHitTubes pipes={staticPipes} onTap={onPipeTap} />
      {(wholeGrowing || paths.length > 0) && <GrowingPipes grow={grow} whole={wholeGrowing} pipes={pipes} paths={paths} />}
      {/* The collector the lines start from, and the pipe from the riser into it (2026-11-18). */}
      {feed && <Line points={feed} color={COLOUR.cold} lineWidth={3} />}
      {box && (
        <mesh position={[box.x, box.y, box.z]} rotation={[0, box.rotY, 0]}>
          <boxGeometry args={[COLLECTOR.w, COLLECTOR.h, COLLECTOR.d]} />
          <meshStandardMaterial color="#CBD5E1" metalness={0.4} roughness={0.4} />
        </mesh>
      )}
    </group>
  );
}
