import { MenuBackdrop } from "@/components/studio/StudioDismiss"
import { useEffect, useState } from "react";
import { CameraList, type CameraViewProps } from "./CameraBar";
import { AiDesignerButton, CameraButton, LockButton, ResetViewButton } from "./CanvasButtons";

export interface PhoneTopToolsProps extends CameraViewProps {
  /** Whether the camera button has its list open. */
  listOpen: boolean;
  onToggleList(): void;
  /** Stand at a camera: null for the 360 one (ThreeDPage's `enterCamera`). */
  onPick(station: number | null): void;
  panorama: boolean;
  cameraStation: number | null;
  viewLocked: boolean;
  onToggleLock(): void;
  onOpenAi(): void;
  /** The lock's tour text ("restored" while the tour holds a lock it lifted). */
  lockTourVariant?: string;
  /** ⟲: back to the opening view (spec 2026-12-04, 6A). */
  onResetView(): void;
  /** The header slot is too narrow for four buttons: ⟲ is a ⋮ row instead (ToolsDrawerPanel). */
  resetInMenu?: boolean;
}

/**
 * ⟲ only once the free camera has left the opening view — after a ready view or the user's own
 * turning. Not at a picture camera: the list leads out of that.
 */
export function showsResetView(p: { panorama: boolean; cameraStation: number | null; view: CameraViewProps["view"] }): boolean {
  return !p.panorama && p.cameraStation == null && p.view !== "overview";
}

/** The four buttons with ⟲, 44 px each with 8 px between: the header slot's width they need. */
export const TOOLS_WITH_RESET_PX = 4 * 44 + 3 * 8;

/**
 * Whether ⟲ fits in the header slot beside the camera, AI and lock. A phone browser has ‹ at the
 * left and ? ⋮ at the right, which leave the slot ~179 px at 375 px — then ⟲ goes to ⋮. The app's
 * WebView has no ‹ (its AppBar has one), so there the slot is ~223 px and ⟲ stays in the row.
 * No slot (the tools float at the top right of the view) or no ResizeObserver: it fits.
 */
export function useResetFitsHeader(slot: HTMLElement | null | undefined): boolean {
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    if (!slot || typeof ResizeObserver === "undefined") { setWidth(null); return; }
    const read = () => setWidth(slot.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(slot);
    return () => ro.disconnect();
  }, [slot]);
  return width == null || width >= TOOLS_WITH_RESET_PX;
}

/**
 * The phone's rarely tapped tools, in the header row beside ? and ⋮ (spec 2026-12-01): the
 * cameras, the AI designer and the lock — led by ⟲ once the camera has left the opening view
 * (owner's brief 2026-12-18; it stood alone under ‹). The thumb's place at the foot of the screen goes to what
 * is tapped all the time — the stage, undo and "+". The camera list drops DOWN from here, over the
 * camera row under the header (which steps aside while it is open, see CameraBar), never over the
 * header's own buttons. The paid button sits behind a camera (Render), not here.
 */
export function PhoneTopTools(p: PhoneTopToolsProps) {
  useEffect(() => {
    if (!p.listOpen) return
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      p.onToggleList()
    }
    window.addEventListener("keydown", escape, true)
    return () => window.removeEventListener("keydown", escape, true)
  }, [p.listOpen, p.onToggleList])
  const showReset = !p.resetInMenu && showsResetView(p);
  return (
    <div data-testid="phone-top-tools" className="studio-toolbar flex items-center gap-1 rounded-full border border-line bg-card/95 shadow-sm">
      {showReset && <ResetViewButton onClick={p.onResetView} />}
      <div className="relative">
        <CameraButton
          active={p.listOpen || p.panorama || p.cameraStation != null}
          expanded={p.listOpen}
          onClick={p.onToggleList}
          tourId="camera"
        />
        {p.listOpen && (
          <>
          <MenuBackdrop close={p.onToggleList} />
          <CameraList onClose={p.onToggleList}
            place="fixed inset-x-3 top-[5.5rem]" onPick={p.onPick} panorama={p.panorama} cameraStation={p.cameraStation}
            view={p.view} onView={p.onView} showViews={p.showViews} onSnapshot={p.onSnapshot} onRender={p.onRender}
          />
          </>
        )}
      </div>
      {!p.viewLocked && <AiDesignerButton onClick={p.onOpenAi} tourId="ai" />}
      <LockButton locked={p.viewLocked} onClick={p.onToggleLock} tourId="lock" tourVariant={p.lockTourVariant} />
    </div>
  );
}
