import { CameraList, type CameraViewProps } from "./CameraBar";
import { AiDesignerButton, CameraButton, LockButton } from "./CanvasButtons";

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
}

/**
 * The phone's rarely tapped tools, in the header row beside ? and ⋮ (spec 2026-12-01): the
 * cameras, the AI designer and the lock. The thumb's place at the foot of the screen goes to what
 * is tapped all the time — the stage, undo and "+". The camera list drops DOWN from here, over the
 * camera row under the header (which steps aside while it is open, see CameraBar), never over the
 * header's own buttons. The paid button sits behind a camera (Render), not here.
 */
export function PhoneTopTools(p: PhoneTopToolsProps) {
  return (
    <div data-testid="phone-top-tools" className="flex items-center gap-2">
      <div className="relative">
        <CameraButton
          compact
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
      <AiDesignerButton compact onClick={p.onOpenAi} tourId="ai" />
      <LockButton compact locked={p.viewLocked} onClick={p.onToggleLock} tourId="lock" tourVariant={p.lockTourVariant} />
    </div>
  );
}
