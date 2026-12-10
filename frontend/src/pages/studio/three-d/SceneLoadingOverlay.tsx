import { useProgress } from "@react-three/drei";
import { SceneLoadingPill } from "./SceneLoadingPill";

/**
 * Sits over the studio canvas while drei's loaders (models, textures, the
 * environment map) are still fetching. The canvas's own Suspense fallback is
 * empty, so without this the studio showed a black viewport for seconds with
 * nothing saying it was busy. Lives outside <Canvas>: useProgress reads the
 * global three.js loading manager, not the R3F context. Before this page's
 * code has arrived, the router shows the same pill (StudioSceneFallback).
 */
export function SceneLoadingOverlay() {
  const { active, progress } = useProgress();
  if (!active) return null;
  return <SceneLoadingPill progress={progress} />;
}
