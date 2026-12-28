import { useModelLoads } from "@/features/studio/modelLoads";
import { useRef } from "react";
import { useProgress } from "@react-three/drei";
import { SceneLoadingPill } from "./SceneLoadingPill";

/**
 * The share the pill shows: the highest one seen while it has been up, so it never counts
 * backwards when new files join drei's count (93% → 78%, mobile measure 2026-12-10), and nothing
 * once it is gone, so the next load starts from 0.
 */
export function monotonicProgress(shown: number, progress: number, visible: boolean): number {
  return visible ? Math.max(shown, progress) : 0;
}

/**
 * Sits over the studio canvas while the scene has not drawn its first frame (`drawn`), and while
 * drei's loaders (models, textures, the environment map) are still fetching. The canvas's own
 * Suspense fallback is empty, and the loaders are idle in stretches before that first frame (the
 * page's code parsing, WebGL starting, the next file not asked for yet): going by them alone, the
 * pill went away when the studio UI came up and a blank viewport stood for 1.9 s (mobile measure
 * 2026-12-10). Lives outside <Canvas>: useProgress reads the global three.js loading manager, not
 * the R3F context. Before this page's code has arrived, the router shows the same pill
 * (StudioSceneFallback), so from the route to the first frame it is one unbroken pill.
 */
export function SceneLoadingOverlay({ drawn = true }: { drawn?: boolean }) {
  const { active, progress } = useProgress();
  const items = useModelLoads(s => s.items);
  const visible = active || !drawn || items.size > 0;
  const shown = useRef(0);
  // Pure in the inputs and idempotent, so a render that is thrown away does no harm.
  shown.current = monotonicProgress(shown.current, active ? progress : 0, visible);
  if (!visible) return null;
  const retries = [...items.values()].filter((retry): retry is () => void => !!retry);
  return <SceneLoadingPill progress={shown.current} drawn={drawn}
    remaining={items.size - retries.length} retries={retries} />;
}
