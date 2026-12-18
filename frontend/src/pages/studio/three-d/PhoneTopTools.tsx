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
  // ⟲ only once the free camera has left the opening view — after a ready view or the user's own
  // turning. Not at a picture camera: the list leads out of that.
  const showReset = !p.panorama && p.cameraStation == null && p.view !== "overview";
  return (
    <div data-testid="phone-top-tools" className="flex items-center gap-2">
      {showReset && <ResetViewButton onClick={p.onResetView} />}
      <div className="relative">
        <CameraButton
          active={p.listOpen || p.panorama || p.cameraStation != null}
          expanded={p.listOpen}
          onClick={p.onToggleList}
          tourId="camera"
        />
        {p.listOpen && (
          <CameraList
            place="fixed inset-x-3 top-[4.25rem]" onPick={p.onPick} panorama={p.panorama} cameraStation={p.cameraStation}
            view={p.view} onView={p.onView} showViews={p.showViews} onSnapshot={p.onSnapshot} onRender={p.onRender}
          />
        )}
      </div>
      <AiDesignerButton onClick={p.onOpenAi} tourId="ai" />
      <LockButton locked={p.viewLocked} onClick={p.onToggleLock} tourId="lock" tourVariant={p.lockTourVariant} />
    </div>
  );
}
