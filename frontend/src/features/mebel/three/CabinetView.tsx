import { Component, useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { Part } from "@/features/mebel/engine";
import { useThemeStore } from "@/store/themeStore";
import { FLOOR, FOV, LIGHT, fitCamera, meshSpecs, sceneColors, type MeshSpec } from "./scene";

/** Re-frames the view when the set of boxes changes size (a cabinet added, the AI's proposal applied). */
function FitView({ specs }: { specs: MeshSpec[] }) {
  const { camera, size, controls } = useThree();
  const fit = fitCamera(specs, FOV, Math.max(1, size.width) / Math.max(1, size.height));
  const key = [...fit.position, ...fit.target].map((v) => v.toFixed(2)).join(",");
  useEffect(() => {
    camera.position.set(...fit.position);
    const orbit = controls as unknown as { target?: { set(x: number, y: number, z: number): void }; update?(): void } | null;
    orbit?.target?.set(...fit.target);
    orbit?.update?.();
    camera.lookAt(...fit.target);
    // only when the frame itself moves, not on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, controls]);
  return null;
}

/** How far a press may stray and still be a click, px: a finger is less steady than a mouse. */
const STRAY = { mouse: 3, touch: 10 };

/**
 * Tells a click from a press that turned or zoomed the view: the browser sends a click after both.
 * `handlers` go on the element round the view; `isClick` is asked when the click comes.
 */
export function usePress() {
  const press = useRef({ x: 0, y: 0, moved: false });
  return {
    handlers: {
      onPointerDownCapture: (e: PointerEvent) => {
        // a second finger: a zoom, whatever the first one does after it
        press.current = e.isPrimary ? { x: e.clientX, y: e.clientY, moved: false } : { ...press.current, moved: true };
      },
      onPointerMoveCapture: (e: PointerEvent) => {
        const p = press.current;
        if (!e.isPrimary || e.buttons === 0) return;
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > (e.pointerType === "mouse" ? STRAY.mouse : STRAY.touch)) p.moved = true;
      },
      // turned while the button is held, it zooms the view
      onWheelCapture: () => { press.current.moved = true; },
    },
    isClick: () => !press.current.moved,
  };
}

/** Without WebGL the picture cannot be drawn; the page round it has to go on. */
class DrawnOrSaid extends Component<{ children: ReactNode; otherwise: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.otherwise : this.props.children; }
}

const note = "flex items-center justify-center p-4 text-center text-sm text-ink-muted";

/** The cabinets in 3D; clicking a part selects it, as clicking its cut-list row does. */
export function CabinetView({
  parts, selectedPartId, onSelect, wallLift,
}: { parts: Part[]; selectedPartId: string | null; onSelect(id: string): void; wallLift?: (cabinetId: string) => number }) {
  const { t } = useTranslation();
  const specs = meshSpecs(parts, selectedPartId, { center: true, wallLift });
  const scene = sceneColors(useThemeStore((s) => s.theme));
  const press = usePress();
  return (
    <DrawnOrSaid otherwise={<p role="status" className={`${note} h-full w-full bg-card`}>{t("mebel.view3d_off")}</p>}>
      <div className="relative h-full w-full" style={{ background: scene.background }} {...press.handlers}>
        <Canvas camera={{ position: [1.2, 1.2, 2.4], fov: FOV }} dpr={[1, 2]}>
          <FitView specs={specs} />
          <ambientLight intensity={LIGHT.ambient} />
          <directionalLight position={LIGHT.sunAt} intensity={LIGHT.sun} />
          {specs.map((s) => (
            <mesh
              key={s.id}
              position={s.position}
              onClick={(e) => { e.stopPropagation(); if (press.isClick()) onSelect(s.id); }}
            >
              <boxGeometry args={s.size} />
              <meshStandardMaterial color={s.color} />
            </mesh>
          ))}
          <gridHelper key={scene.background} args={[FLOOR.size, FLOOR.squares, scene.grid[0], scene.grid[1]]} />
          <OrbitControls makeDefault />
        </Canvas>
        {/* parts, but none with a place in the room */}
        {parts.length > 0 && specs.length === 0 && (
          <p role="status" className={`${note} pointer-events-none absolute inset-0`}>{t("mebel.view3d_free")}</p>
        )}
      </div>
    </DrawnOrSaid>
  );
}
