import { useEffect, useMemo, useRef, useState } from "react";
import { switchCovers } from "@/lib/roomSwitch";
import { type ViewPreset } from "./constants";
import { overviewFraming } from "./overviewFraming";
import { getCamera, fitFramingToAspect } from "./helpers";

/**
 * Camera framing for the 3D viewport: tracks the live canvas aspect ratio
 * (the Mebelirovka tab hands the viewport only half the width, so framing
 * has to be recomputed per tab instead of being derived from the room
 * dimensions alone), derives the current camera pose from the active preset
 * and cutaway mode, and recenters the camera whenever the room or cutaway
 * mode changes. Split out of ThreeDPage.tsx — see that file's header
 * comment for the full picture.
 */
/** Canvas aspect (width / height) the framing presets are written for. */
const REF_ASPECT = 1.6;

export function useCanvasFraming(params: {
  preset: ViewPreset;
  W: number;
  D: number;
  H: number;
  roomId: string;
  setPresetVersion: (updater: (n: number) => number) => void;
  /** Bumped by every re-frame request: the framing takes the canvas's shape as it is then. */
  presetVersion: number;
}) {
  const { preset, W, D, H, roomId, setPresetVersion, presetVersion } = params;

  // Live aspect ratio of the 3D canvas.
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  // The canvas's shape now, and the shape the camera was last framed for. Only a re-frame request
  // (presetVersion) hands the one to the other: a canvas that only changed height (a phone's keyboard,
  // the AI prompt's, coming up and going away) must not send the camera back to the room's framing and
  // lose the user's view (phone QA 2026-11-29). A width change asks for a re-frame below.
  // Start with the screen size until ResizeObserver has the precise slot.
  // Otherwise phones first paint the room at the unscaled desktop distance.
  const [framingSize, setFramingSize] = useState(() =>
    typeof window !== "undefined" && window.innerWidth && window.innerHeight
      ? { aspect: window.innerWidth / window.innerHeight, height: window.innerHeight }
      : { aspect: 16 / 9, height: 800 });
  const { aspect: canvasAspect, height: canvasHeight } = framingSize;
  const liveSize = useRef(framingSize);
  useEffect(() => { setFramingSize(liveSize.current); }, [presetVersion]);
  const lastCanvasWidth = useRef(0);
  useEffect(() => {
    const el = canvasBoxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width <= 0 || height <= 0) return;
      liveSize.current = { aspect: width / height, height };
      if (lastCanvasWidth.current === 0) setFramingSize(liveSize.current);
      // Any tab switch resizes this slot under a camera that keeps its old
      // pose, so the room ends up off to one side. Re-run the framing whenever
      // the width really changes — keyed on size rather than on which tab is
      // open, so it covers both directions and survives a remount.
      const prev = lastCanvasWidth.current;
      lastCanvasWidth.current = width;
      if (prev > 0 && Math.abs(width - prev) / prev > 0.05) {
        setPresetVersion((n) => n + 1);
      } else if (prev === 0 && width / height < REF_ASPECT) {
        // A narrow slot may be much smaller than the initial screen estimate.
        // Request a single re-frame once the exact size is known.
        setPresetVersion((n) => n + 1);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 1 on a comfortably wide canvas, growing as it narrows. Capped so a very
  // slim viewport doesn't fling the camera into the far plane.
  const fitScale = useMemo(() => {
    return canvasAspect >= REF_ASPECT ? 1 : Math.min(REF_ASPECT / canvasAspect, 2.2);
  }, [canvasAspect]);

  const cam = useMemo(() => {
    if (preset === 'corner') return overviewFraming(W, D, H, canvasAspect, canvasHeight);
    const base = getCamera(preset, W, D, H);
    if (preset === 'top') return fitFramingToAspect(base, fitScale, Math.max(W, D) * 4);
    return base;
  }, [preset, W, D, H, fitScale, canvasAspect, canvasHeight]);

  // Initial camera position — only used on first mount
  const initCam = useRef(cam).current;

  // The room arrives after the viewport mounts (loaded from the server, or its
  // size edited in the settings), and initCam was placed for whatever size the
  // store held at mount. Frame again when the size really changes.
  const sizeKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const key = `${W.toFixed(2)}|${D.toFixed(2)}|${H.toFixed(2)}`;
    const prev = sizeKeyRef.current;
    sizeKeyRef.current = key;
    // Not when the size changed because a tapped neighbour was opened in
    // place — the camera was kept where it was on purpose (lib/roomSwitch).
    if (prev && prev !== key && !switchCovers(roomId)) setPresetVersion((n) => n + 1);
  }, [W, D, H, setPresetVersion]);

  // Top view: keep camera above ceiling — ceiling is hidden so user can scroll "through" it
  const topMinDist = H * 2.4;
  const maxPolarAngle = Math.PI * 0.88;

  // Recenter the camera should a DIFFERENT room load under this page, so pan/orbit
  // drift does not carry over. StudioPage does not let that happen today: it takes the
  // page down on a room switch and the next room gets a new one, framed from initCam
  // (or from the view kept, lib/roomSwitch). So the mount pass is skipped: it needs no animation.
  const camKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = camKeyRef.current;
    camKeyRef.current = roomId;
    if (prev && prev !== roomId && !switchCovers(roomId)) setPresetVersion((n) => n + 1);
  }, [roomId, setPresetVersion]);

  return { canvasBoxRef, cam, initCam, topMinDist, maxPolarAngle };
}
