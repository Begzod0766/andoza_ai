import type { Room } from "@/lib/api";
import type { StudioTourStepId } from "@/lib/studioTour";

/** What StudioPage hands the page open in it. */
export interface StudioContext {
  room: Room;
  onSave: () => Promise<void>;
  /** The middle of the header row, where the tab strip goes. Null until the
   *  header has mounted it — and absent entirely on a page that is not inside
   *  StudioPage's layout, which keeps the strip floating over its viewport. */
  cameraSlot?: HTMLDivElement | null;
  tabSlot?: HTMLDivElement | null;
  /** A node inside the header's ⋮ dropdown, for this page's own menu rows.
   *  Null while the dropdown is closed. */
  menuSlot?: HTMLDivElement | null;
  /** Closes the ⋮ dropdown — for a row that opens a sheet, which would
   *  otherwise sit under the still-open menu. */
  closeMenu?: () => void;
  /** Lets the header float over the viewport without a background (inside the
   *  native app only; StudioPage decides). On while the live 3D view shows. */
  setOverlayHeader?: (on: boolean) => void;
  /** The server's copy of this room is in the store (see StudioPage); edits
   *  made before then would be lost or would stop it loading. */
  roomReady?: boolean;
  /** The Studio tour is on screen (StudioPage owns it); rings and selections are put away. */
  studioTourActive?: boolean;
  /** The tour's current step, null while none is on screen. */
  studioTourStep?: StudioTourStepId | null;
  /** Tells StudioPage whether this is a live editing view the tour can run over. */
  setStudioTourReady?: (ready: boolean) => void;
  /** "?" was pressed away from the live 3D view: a camera or the 360 view goes back to 3D for it. */
  studioTourWanted?: boolean;
  /** Hands StudioPage the camera check the tour runs before each step (useTourCamera). */
  setStudioTourPrepare?: (prepare: ((id: StudioTourStepId, force: boolean) => number) | null) => void;
}
