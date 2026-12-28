import { Component, Suspense, useMemo, type ReactNode } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { useRoomStore } from "@/store/roomStore";
import type { Radiator } from "@/store/types";
import {
  RADIATOR_H_MM, RADIATOR_SECTION_GLB, RADIATOR_SECTION_MM, radiatorPose, sanePanel, saneRadiators, sectionOffsetsM,
  type RadiatorPanel,
} from "@/lib/radiator";
import { noRaycast } from "./constants";

const SEC_W = RADIATOR_SECTION_MM / 1000;
const H = RADIATOR_H_MM / 1000;
const DEPTH = 0.08;
const WHITE = "#F3F4F6";

type Item = { r: Radiator; pose: NonNullable<ReturnType<typeof radiatorPose>> };

/**
 * The room's heating radiators (part D, 2026-12-06), drawn from the Montaj stage on; not dragged (the
 * panel moves them). Each is a row of `sections` copies of one cast-iron section, a CC BY model
 * («Old Radiator» by thethieme, credited on /mualliflar), so the row is as wide as the estimate prices
 * it: one section per RADIATOR_SECTION_MM. Until the model has loaded, or if it cannot be, the plain
 * white sections stand in.
 */
export function Radiators3D({ hiddenWalls }: { hiddenWalls?: ReadonlySet<string> }) {
  const geometry = useRoomStore((s) => s.geometry);
  const raw = useRoomStore((s) => s.designState.radiators);
  // The shop radiator's colour (2026-12-14), else the model's own / plain white.
  const color = useRoomStore((s) => s.designState.radiatorColor) ?? null;
  // A shop steel panel (2026-12-15) is drawn as a flat panel of its own width × height.
  const rawPanel = useRoomStore((s) => s.designState.radiatorPanel);
  const panel = useMemo(() => sanePanel(rawPanel), [rawPanel]);
  const items = useMemo(
    () => saneRadiators(raw, geometry)
      .filter((r) => !hiddenWalls?.has(r.wallId))
      .map((r) => ({ r, pose: radiatorPose(r, geometry, panel) }))
      .filter((x): x is Item => x.pose !== null),
    [raw, geometry, hiddenWalls, panel],
  );
  if (items.length === 0) return null;
  if (panel) return <PanelRadiators items={items} panel={panel} color={color} />;
  const boxes = <BoxRadiators items={items} color={color} />;
  return (
    <ModelFailed fallback={boxes}>
      <Suspense fallback={boxes}>
        <ModelRadiators items={items} color={color} />
      </Suspense>
    </ModelFailed>
  );
}

/** The section model, repeated along each radiator and fitted to one section's width, height, depth. */
function ModelRadiators({ items, color }: { items: Item[]; color: string | null }) {
  const { scene } = useGLTF(RADIATOR_SECTION_GLB, '/draco/gltf165/');
  const part = useMemo(() => {
    let mesh: THREE.Mesh | null = null;
    scene.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
    if (!mesh) return null;
    const m = mesh as THREE.Mesh;
    const geo = m.geometry;
    geo.computeBoundingBox();
    const size = geo.boundingBox!.getSize(new THREE.Vector3());
    const min = geo.boundingBox!.min;
    // The file's section is ~7 cm by 57 cm: fitted to the studio's 8 cm pitch and 57 cm height.
    const scale: [number, number, number] = [SEC_W / size.x, H / size.y, DEPTH / size.z];
    // Its bottom at the radiator's bottom (the group is at the radiator's middle).
    const y = -H / 2 - min.y * scale[1];
    return { geo, material: m.material, scale, y };
  }, [scene]);
  // The model's own material, or a copy tinted the picked radiator's colour (never the shared one).
  const material = useMemo(() => {
    if (!part || !color) return part?.material;
    const base = Array.isArray(part.material) ? part.material[0] : part.material;
    const tinted = (base as THREE.MeshStandardMaterial).clone();
    tinted.color = new THREE.Color(color);
    tinted.map = null;
    return tinted;
  }, [part, color]);
  if (!part) return <BoxRadiators items={items} color={color} />;
  return (
    <>
      {items.map(({ r, pose }) => (
        <group key={r.id} position={[pose.x, pose.y, pose.z]} rotation={[0, pose.rotY, 0]}>
          {sectionOffsetsM(r.sections).map((x, i) => (
            <mesh
              key={i}
              geometry={part.geo}
              material={material}
              position={[x, part.y, 0]}
              scale={part.scale}
              raycast={noRaycast}
              castShadow
              receiveShadow
            />
          ))}
        </group>
      ))}
    </>
  );
}

/** The plain sections #498 drew: while the model loads, and if it cannot be loaded. */
function BoxRadiators({ items, color }: { items: Item[]; color: string | null }) {
  return (
    <>
      {items.map(({ r, pose }) => (
        <group key={r.id} position={[pose.x, pose.y, pose.z]} rotation={[0, pose.rotY, 0]}>
          {sectionOffsetsM(r.sections).map((x, i) => (
            <mesh key={i} position={[x, 0, 0]} raycast={noRaycast} castShadow receiveShadow>
              {/* A section a little narrower than its pitch, so the gaps between them read. */}
              <boxGeometry args={[SEC_W - 0.008, H, DEPTH]} />
              <meshStandardMaterial color={color ?? WHITE} roughness={0.35} metalness={0.05} />
            </mesh>
          ))}
          {/* The top and bottom collectors that join the sections. */}
          {[H / 2 - 0.04, -H / 2 + 0.04].map((y) => (
            <mesh key={y} position={[0, y, -0.005]} raycast={noRaycast}>
              <boxGeometry args={[r.sections * SEC_W, 0.05, DEPTH - 0.02]} />
              <meshStandardMaterial color={color ?? WHITE} roughness={0.35} metalness={0.05} />
            </mesh>
          ))}
        </group>
      ))}
    </>
  );
}

/** Ribs pressed into a steel panel's front, one per this many metres of its width. */
const PANEL_RIB_PITCH = 0.033;

/**
 * Steel panel radiators (2026-12-15): a flat body of the shop panel's width × height with its fine
 * vertical ribs, a top grille and the side caps, all in the panel's colour. Not the section model:
 * a panel has no sections, and is as high as it is sold (a 300 mm one is low, a 900 mm one tall).
 */
function PanelRadiators({ items, panel, color }: { items: Item[]; panel: RadiatorPanel; color: string | null }) {
  const w = panel.widthMm / 1000;
  const h = panel.heightMm / 1000;
  const depth = 0.1;
  const ribs = Math.max(2, Math.floor((w - 0.04) / PANEL_RIB_PITCH));
  const tint = color ?? WHITE;
  return (
    <>
      {items.map(({ r, pose }) => (
        <group key={r.id} position={[pose.x, pose.y, pose.z]} rotation={[0, pose.rotY, 0]}>
          <mesh raycast={noRaycast} castShadow receiveShadow>
            <boxGeometry args={[w, h, depth]} />
            <meshStandardMaterial color={tint} roughness={0.4} metalness={0.05} />
          </mesh>
          {/* The pressed vertical ribs on the front face. */}
          {Array.from({ length: ribs }, (_, i) => (
            <mesh key={i} position={[(i - (ribs - 1) / 2) * PANEL_RIB_PITCH, 0, depth / 2 + 0.002]} raycast={noRaycast}>
              <boxGeometry args={[0.012, h - 0.05, 0.004]} />
              <meshStandardMaterial color={tint} roughness={0.5} metalness={0.05} />
            </mesh>
          ))}
          {/* The top grille. */}
          <mesh position={[0, h / 2 + 0.001, 0]} raycast={noRaycast}>
            <boxGeometry args={[w - 0.02, 0.002, depth - 0.02]} />
            <meshStandardMaterial color={tint} roughness={0.8} metalness={0} />
          </mesh>
        </group>
      ))}
    </>
  );
}

/** A model that will not load leaves the plain sections, not a broken scene. */
class ModelFailed extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
