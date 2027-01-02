import { useDismissSwipe, MenuBackdrop } from "@/components/studio/StudioDismiss"
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { currentUserId, isOfflineError, trackRoomSaved } from "./roomSaving";
import { useRoomShare } from "./useRoomShare";
import { newerRoom, saveRoomDesign, sinceRead } from "./saveRoomDesign";
import { bringPictures, withServerPictures } from "./missingPictures";
import { leftOutOf } from "@/lib/draftPictures";
import { useViewLockStore } from "@/store/viewLockStore";
import { riserToSave } from "@/lib/plumbingRuns";
import { createAutosave, roomContentChanged } from "@/lib/autosave";
import { onBeforeReload } from "@/lib/safeReload";
import { restoreStudioHistory, writeStudioResume } from "@/lib/studioResume";
import { SaveStatus, type SaveStatusValue } from "@/components/studio/SaveStatus";
import { defaultApartmentName, defaultRoomName } from '@/lib/defaultNames';
import { storeGeometryToApiGeometry } from "@/lib/apiRoomGeometry";
import { useNoPageZoom } from "@/hooks/useNoPageZoom";
import { ApiError } from "@/lib/api/client";
import { RoomChangedError } from "@/lib/api/rooms";
import {
  clearRoomDraft, dropRoomDraft, dropSavedDrafts, isRoomDraftKept, lastRoomEditAt, markRoomDraft,
  offerLeftDraft, offerRoomDraft, readRoomDraft, sentOf, takeRoomDraft, writeRoomDraft,
  type RoomDraft, type RoomDraftPayload, type ServerRoom,
} from "@/lib/roomDraft";
import { RoomSyncDialogs, useDraftQuestion, restoreVersion } from "@/components/studio/RoomSyncDialogs";
import { roomCopyStamp } from "@/lib/roomCopyStamp";
import { showRoomOpen } from "@/lib/openTabs";
import { saveBegan, saveSettled } from "@/features/mebel/savesUnderWay";
import { NavLink, Outlet, useParams, useNavigate, useLocation } from "react-router-dom";
import RoomSettingsSheet from "@/components/studio/RoomSettingsSheet";
import { Ruler } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getRoom, getDraftRoom, createApartment, createRoom, updateRoom, deleteRoom,
  getRooms,
} from "@/lib/api";
import type { Room } from "@/lib/api";
import { useTranslation } from "react-i18next";
import { noteRoomSaved } from "@/lib/roomThumbnailRefresh";
import { useRoomStore, computeFloorArea, persistableDesignState } from "@/store/roomStore";
import { keepShelf } from "@/store/keepShelf";
import { effectiveRoomType } from "@/lib/roomType";
import { usePlumbingPricesLoad } from "./usePlumbingPricesLoad";
import { useRestoreUserModels } from "@/hooks/useRestoreUserModels";
import { WebOnly } from "@/lib/embedded";
import { redoRoom, undoRoom } from "@/lib/roomHistory";
import { UndoRedoButtons } from "@/components/studio/UndoRedoButtons";
import { MENU_ICON, MENU_ROW } from "@/components/studio/menuRow";
import { UnsavedChangesGuard } from "@/components/studio/UnsavedChangesGuard";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { StudioMenu } from "@/components/studio/StudioMenu";
import { roomKindKnown } from "@/components/studio/PhoneMenuRows";
import { useAppThemeAttribute } from "@/hooks/useAppThemeAttribute";
import { DiscardDesignMenuItem } from "@/components/studio/DiscardDesignMenuItem";
import { StudioTour, isTourTargetShown, type StudioTourFinishReason } from "@/components/studio/StudioTour";
import {
  STUDIO_TOUR_STEPS, isStudioTourDone, markStudioTourDone, presentSteps, shouldStartStudioTour,
  type StudioTourStep, type StudioTourStepId,
} from "@/lib/studioTour";

import { track } from "@/lib/track";
import { untilReload } from "@/lib/untilReload";
import { useSmetaOverlay } from "@/lib/smetaOverlay";
import { BrandLoader } from "@/components/BrandLoader";

// The estimate drawn over the studio (lib/smetaOverlay); its code loads only when it is opened.
const SmetaPage = lazy(untilReload(() => import("@/pages/smeta/SmetaPage")));

// Read live at navigation time (not from the last render): a save marks the
// store clean and may navigate in the same tick.
const getIsDirty = () => useRoomStore.getState().isDirty;

/** What a save of the store's room sends (a saved room's PATCH body, without the guard). */
function savePayload(s: ReturnType<typeof useRoomStore.getState>): RoomDraftPayload {
  const stateBlob = {
    geometry: s.geometry,
    ceilingHeight: s.ceilingHeight,
    name: s.name || defaultRoomName(),
    designState: s.designState,
    furniture: s.furniture,
    electricals: s.electricals,
    plumbing: s.plumbing,
    towelRails: s.towelRails,
    washers: s.washers,
    // Where the pipes run to, so the estimate measures from the same place: the riser the user
    // set (marked `manual`), else the door corner (lib/plumbingRuns riserToSave).
    plumbingRiser: riserToSave(s.geometry, s.plumbingRiser),
    lights: s.lights,
    layoutPos: s.layoutPos,
  };
  return {
    name: s.name || defaultRoomName(),
    ceiling_h: s.ceilingHeight / 1000,
    // Geometry in backend format: lengths in metres, positions 0-1
    // fractions, a polygon's outline kept (lib/apiRoomGeometry).
    geometry: storeGeometryToApiGeometry(s.geometry),
    state: stateBlob as unknown as Record<string, unknown>,
    // Wall/floor → real do'kon Material links (applySurface) — the
    // smeta engine prices paint/wallpaper/floor against these.
    surfaces: s.surfaces,
  };
}

export default function StudioPage() {
  const { t } = useTranslation()
  // Opened by direct link, outside AppShell — apply the theme here too.
  useAppThemeAttribute();
  // A pinch here is for the 3D view; the page itself must not zoom, or the
  // bottom buttons and the ⋮ menu end up off screen.
  useNoPageZoom();
  // Once per opening of the Studio (the tab strip switches inside it without remounting).
  useEffect(() => { track("studio_opened"); }, []);
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const locked = useViewLockStore((s) => s.locked) && /\/(ichkarida|mebel|chiroqlar)\/?$/.test(location.pathname);
  const { open: smetaOpen, closeSmeta } = useSmetaOverlay();
  const queryClient = useQueryClient();
  // Narrow selectors only — a whole-store subscription here (`useRoomStore()`)
  // would re-run this component's memoized `localRoom` derivation (and every
  // effect below) on every store write from anywhere in the app, since
  // Zustand hands back a new top-level state object on each `set()`. Actions
  // (`loadDraftState`, `setApartmentId`) are stable references in Zustand and
  // safe to select directly.
  const geometry = useRoomStore((s) => s.geometry);
  const apartmentId = useRoomStore((s) => s.apartmentId);
  // A flat of several rooms: the tour's ⋮ step names «Xonalarni siljitish» then. The 3D view's
  // own query (useFlatRooms), read through the shared cache; that hook refreshes it on a switch.
  const flatAptId = apartmentId && apartmentId !== 'local' ? apartmentId : null;
  const { data: flatRooms } = useQuery({
    queryKey: ['apt-rooms', flatAptId],
    queryFn: () => getRooms(flatAptId!),
    enabled: !!flatAptId,
    staleTime: 5_000,
  });
  const flatTour = (flatRooms?.length ?? 0) > 1;
  const name = useRoomStore((s) => s.name);
  const roomType = useRoomStore((s) => s.roomType);
  // The store's id (as RoomSettingsSheet's picker uses): null for a draft not
  // saved yet, so the header's type picker keeps the pick local until then.
  const storeRoomId = useRoomStore((s) => s.roomId);
  const ceilingHeight = useRoomStore((s) => s.ceilingHeight);
  const draftId = useRoomStore((s) => s.draftId);
  const loadDraftState = useRoomStore((s) => s.loadDraftState);
  const setApartmentId = useRoomStore((s) => s.setApartmentId);
  // Restore user-imported model blobs from IndexedDB — mounted HERE (not in
  // DesignPanel) so uploaded models reappear on reload without opening panels
  useRestoreUserModels();
  const isDirty = useRoomStore((s) => s.isDirty);
  /** What the last save said, and of which room: this page stays mounted when another room is opened, which starts clean. */
  const [lastSave, setLastSave] = useState<{ room?: string; status: SaveStatusValue }>({ status: 'idle' });
  const saveStatus = lastSave.room === roomId ? lastSave.status : 'idle';
  const setSaveStatus = (status: SaveStatusValue, room = roomId) => setLastSave({ room, status });
  const savedToIdle = () => setLastSave((l) => (l.status === 'saved' ? { ...l, status: 'idle' } : l));
  /** When the server last confirmed the room (its copy opened, or a save): «Saqlandi 14:32». */
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  /** The room whose save was refused (409): it changed elsewhere. It is not saved until the person picks a copy. */
  const conflictRef = useRef<string | null>(null);
  const conflictOpen = saveStatus === 'conflict';
  const [conflictBusy, setConflictBusy] = useState(false);
  /** Unsaved edits of this room found on the device, offered back (lib/roomDraft). */
  const [draftOffer, setDraftOffer] = useState<RoomDraft | null>(null);
  /** When the last edit was made (ms): a draft is cleared only up to the edit a save carried. */
  const lastEditAtRef = lastRoomEditAt;
  /** The page is closing (pagehide / hidden): the save goes as a keepalive request. */
  const leavingRef = useMemo(() => ({ current: false }), [roomId]);
  /** Rooms this page opened that were deleted elsewhere (2026-11-19): never saved again, and never made again. */
  const deletedRef = useRef(new Set<string | undefined>());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // The header used to be measured, to place the drawers that opened beneath
  // it. There are none left — the last of them moved into the ⋮ menu — so the
  // height is nobody's business any more.
  const headerRef = useRef<HTMLElement | null>(null);
  const [cameraSlot, setCameraSlot] = useState<HTMLDivElement | null>(null);
  const [tabSlotEl, setTabSlotEl] = useState<HTMLDivElement | null>(null);
  // The header floats over the 3D viewport with no background (its buttons have their own), so
  // the scene gets that row of the screen too — on every screen width, the phone's layout
  // (2026-12-06). Only while a page asks for it — the live 3D view — since a page with its own
  // content at the top would sit under the buttons.
  const [overlayHeader, setOverlayHeader] = useState(false);
  const floatingHeader = overlayHeader;
  // A slot inside the ⋮ dropdown for the current tab's own menu rows (the 3D
  // view's scan toggle, sun clock, AI builder and design-panel button). Null
  // while the dropdown is closed, which is exactly when they should not
  // render — see ToolsDrawerPanel.
  const [menuSlotEl, setMenuSlotEl] = useState<HTMLDivElement | null>(null);
  // Focus targets for the share popover's focus management: the kebab
  // button is the stable "trigger" to restore focus to on close (the
  // "Ulashish" menu item that actually opened it unmounts immediately,
  // since opening the popover also closes the kebab dropdown).
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sharePopoverRef = useRef<HTMLDivElement>(null);
  const shareCloseButtonRef = useRef<HTMLButtonElement>(null);
  const sharePopoverWasOpenRef = useRef(false);

  // The Studio tour (StudioTour). The 3D view says when it is a live editing view
  // (setStudioTourReady); the first such view starts the tour, and "?" in the header replays it.
  // It opens only with at least one target on screen, so a tour that showed nothing is never
  // remembered as seen.
  const [tourReady, setStudioTourReady] = useState(false);
  const [tourSteps, setTourSteps] = useState<StudioTourStep[] | null>(null);
  // The step on screen, for the 3D view (it hides its buttons on the "tap a wall" step).
  const [tourStep, setTourStep] = useState<StudioTourStepId | null>(null);
  // Once the tour has been on screen it never starts on its own again here: with a storage that
  // will not keep "done", it would reopen the moment Skip closed it.
  const tourShownRef = useRef(false);
  // "?" pressed away from the live 3D view (a camera, the 2D plan, the smeta): the tour opens as
  // soon as that view is back. For this visit only.
  const [tourReplayPending, setTourReplayPending] = useState(false);
  // The 3D view's camera check before each step (useTourCamera), handed up through the outlet.
  const tourPrepareRef = useRef<((id: StudioTourStepId, force: boolean) => number) | null>(null);
  const setStudioTourPrepare = useCallback((fn: ((id: StudioTourStepId, force: boolean) => number) | null) => {
    tourPrepareRef.current = fn;
  }, []);
  const openTour = () => {
    const steps = presentSteps(STUDIO_TOUR_STEPS, isTourTargetShown);
    if (steps.length === 0) return;
    tourShownRef.current = true;
    setMenuOpen(false);
    closeShare();
    setTourSteps(steps);
  };
  const tourOpen = tourSteps !== null;
  // Every ending is remembered for now; the reason matters once the tour cleans up after itself.
  const finishTour = (_reason: StudioTourFinishReason) => {
    markStudioTourDone();
    setTourSteps(null);
    setTourStep(null);
  };

  const { toast } = useToast();
  const confirm = useConfirm();
  const { open: sharePopoverOpen, url: shareUrl, openShare, closeShare, copyShare, copyStatus, revokeShare } =
    useRoomShare(roomId, handleSave);
  const shareSwipe = useDismissSwipe(closeShare);

  // Focus management for the share popover: move focus into it (its close
  // button) on open, close on Escape or an outside click, and restore focus
  // to the kebab button (the stable trigger — see menuButtonRef above) when
  // it closes.
  useEffect(() => {
    if (sharePopoverOpen) {
      sharePopoverWasOpenRef.current = true;
      shareCloseButtonRef.current?.focus();

      function onKeyDown(e: KeyboardEvent) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeShare();
        }
      }
      function onPointerDown(e: MouseEvent) {
        // A portalled confirmation is above the popover, not an outside click.
        if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return;
        if (sharePopoverRef.current && !sharePopoverRef.current.contains(e.target as Node)) {
          closeShare();
        }
      }
      document.addEventListener('keydown', onKeyDown);
      document.addEventListener('mousedown', onPointerDown);
      return () => {
        document.removeEventListener('keydown', onKeyDown);
        document.removeEventListener('mousedown', onPointerDown);
      };
    }
    if (sharePopoverWasOpenRef.current) {
      sharePopoverWasOpenRef.current = false;
      menuButtonRef.current?.focus();
    }
  }, [sharePopoverOpen]);

  // Undo/redo keyboard shortcuts — mounted here (the shell wrapping every
  // studio tab via <Outlet/>) rather than duplicated per-tab, since the
  // history lives on the shared roomStore regardless of which tab is open.
  // ThreeDPage.tsx has its own keydown listener for tool-mode shortcuts
  // (1-5, t, k, n, l, delete, ...); it already ignores any ctrl/meta/alt
  // combo, so this doesn't fight with it.
  useEffect(() => {
    if (locked) return;
    function onKeyDown(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const isMod = e.ctrlKey || e.metaKey;
      if (!isMod || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoRoom();
        else undoRoom();
      } else if (key === 'y') {
        e.preventDefault();
        redoRoom();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [locked]);

  /** A save already running — a second caller waits for it rather than
   *  starting another, and the autosave never overlaps one. */
  const inFlight = useMemo(() => ({ current: null as Promise<boolean> | null }), [roomId]);
  /** `updated_at` of the server copy the store last took or wrote, so the
   *  same copy fetched again is not loaded over the store (which would clear
   *  the undo history for nothing). Outlives the page: back from the estimate (#359). */
  const loadedAtRef = useMemo(() => roomCopyStamp(roomId), [roomId]);
  /** The save the whole studio uses — the autosave, the room list, the AI
   *  builder. Resolves once the running save is done. */
  async function handleSave(): Promise<void> {
    // AI materials can finish loading during a PATCH. Drain those edits as well
    // before the caller checks isDirty. Joining just the first PATCH reported
    // a false failure and left a duplicate timer behind.
    const autosave = autosaveRef.current;
    if (autosave && roomId && roomId !== "local" && useRoomStore.getState().roomId === roomId) {
      autosave.changed();
      await autosave.settle();
      return;
    }
    await saveNow();
  }
  /** The store holds this room, in the copy this page knows. */
  const here = () => useRoomStore.getState().roomId === roomId && !loadedAtRef.replaced;
  /** The page is off the screen; what it began may still be on its way. */
  const leftRef = useMemo(() => ({ current: false }), [roomId]);
  /** The room on the page by now: what began for another one may end after the switch. */
  const shownRef = useRef(roomId);
  shownRef.current = roomId;
  function saveNow(): Promise<boolean> {
    if (inFlight.current) return inFlight.current;
    const p = saveOnce().finally(() => { inFlight.current = null; });
    inFlight.current = p;
    return p;
  }
  async function saveOnce(): Promise<boolean> {
    // The store still holds the room left behind (the next one has not loaded, or failed to):
    // writing it to this URL's room would overwrite that room with the other's design.
    // Another copy of this room there is the same: this page was left, and the store has its edits no more.
    if (!leftRef.current) loadedAtRef.follow();
    if (roomId && roomId !== "local" && !here()) return false;
    if (deletedRef.current.has(roomId)) return true;
    // Refused once (409): nothing is sent again by itself, the person picks a copy (RoomSyncDialogs).
    if (conflictRef.current === roomId) return true;
    // Edits left on the device wait for an answer, and this copy is without them: it does not go over what was saved of them.
    if (roomId && (draftOffer?.roomId === roomId || (!useRoomStore.getState().isDirty && readRoomDraft(currentUserId(), roomId)))) return true;
    setSaveStatus('saving');
    const startedSaves = loadedAtRef.saves;
    const startedStamp = loadedAtRef.current;
    /** The saves before this one that had no answer: one of them may be what the server has, whatever becomes of this. */
    const unanswered = readRoomDraft(currentUserId(), roomId)?.sent ?? loadedAtRef.sent;
    try {
      if (roomId && loadedAtRef.missing) {
        keepDraft();
        await bringPictures(roomId, loadedAtRef);
        if (!here()) return true; // the edits are on the device, for the next time
      }
      const s = useRoomStore.getState();
      const payload = savePayload(s);
      const { geometry: geometryPayload, state: stateBlob } = payload;

      // Try to update existing DB room first
      if (roomId && roomId !== "local") {
        try {
          // Guarded by the copy the edits were made on (tashqi tahlil 01): a room saved on another
          // device or window since is refused (409), not overwritten.
          const expected = loadedAtRef.current;
          if (!expected) throw new RoomChangedError();
          const base = queryClient.getQueryData<Room>(["room", roomId]);
          // Noted first: a page that is closing hears no answer (lib/roomDraft `sent`).
          const sent = [...unanswered, sentOf(payload)];
          keepDraft({ sent: loadedAtRef.sent = navigator.onLine ? sent : unanswered });
          const startedEditAt = lastEditAtRef.current;
          // Rebase over a change of something else only when the query cache still has the exact version edited.
          const edited = base?.updated_at === expected && base.id === roomId ? base : { id: roomId, updated_at: expected };
          const saved = await saveRoomDesign(edited, payload, leavingRef.current, sent);
          loadedAtRef.saved(saved.updated_at, s.isDirty ? null : expected);
          if (!here()) {
            // Left, and another room or a new copy of this one is in the store. This one's own copy and draft know of it.
            clearRoomDraft(currentUserId(), roomId, startedEditAt, saved.updated_at);
            queryClient.setQueryData<Room>(["room", roomId], (kept) => (kept ? newerRoom(kept, saved) : kept));
            return true;
          }
          // The fetched room is the saved one now. Leaving for the estimate (its own page)
          // unmounts the studio, and the room stays fresh in the cache for minutes: coming
          // back read the copy fetched when the studio opened, loaded it over the store and
          // the next autosave wrote it back, losing every edit saved in between.
          queryClient.setQueryData<Room>(["room", roomId], (kept) => (kept ? newerRoom(kept, saved) : saved));
          // The nav-tab price badge previews room.state as of the last save
          // — without this it'd keep showing the pre-save number for up to
          // its 30s staleTime after a save the user just watched succeed.
          queryClient.invalidateQueries({ queryKey: ["studio-nav-total", roomId] });
          setSavedAt(new Date());
          trackRoomSaved();
          // The card follows the saved design while the 3D view is open (lib/roomThumbnailRefresh).
          noteRoomSaved(roomId);
          // An edit made since `s` was read is not in this save (made on this page, or on the room opened again).
          if (roomContentChanged(s, useRoomStore.getState())) {
            // Edited while this save was on its way: still unsaved, and the autosave has it queued.
            // The device keeps it, on the copy this save made, until that next save is confirmed.
            keepDraftRef.current({ sent: [] });
            setSaveStatus('saving');
            return true;
          }
          // The draft goes, with an edit made since and undone again (one of another tab stays).
          clearRoomDraft(currentUserId(), roomId, lastEditAtRef.current);
          useRoomStore.getState().markSaved();
          setSaveStatus('saved');
          setTimeout(savedToIdle, 2500);
          return true;
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 404)) throw err;
          // A room this page opened from the server (`expected`) and the server no longer has was deleted elsewhere
          // (2026-11-19): it used to be made again, with a new id, without a word. Said so, and left deleted —
          // also when another room is open by now, whose stamp `loadedAtRef` no longer tells of this one.
          deletedRef.current.add(roomId);
          setSaveStatus('deleted');
          return true;
        }
      }

      // Never saved (no id of the server's) — create apartment + room
      let aptId = s.apartmentId;
      if (!aptId) {
        const apt = await createApartment({ name: s.name || defaultApartmentName() });
        aptId = apt.id;
      }
      const newRoom = await createRoom(aptId, {
        name: s.name || defaultRoomName(),
        room_type: s.roomType ?? effectiveRoomType(null, s.name) ?? undefined,
        ceiling_h: s.ceilingHeight / 1000,
        geometry: geometryPayload!,
      });
      // Save full state to the new room
      const created = await updateRoom(newRoom.id, {
        state: stateBlob,
        surfaces: s.surfaces,
      });
      setSavedAt(new Date());
      if (created.updated_at) roomCopyStamp(newRoom.id).current = created.updated_at;
      useRoomStore.getState().setRoomId(newRoom.id);
      useRoomStore.getState().markSaved();
      setSaveStatus('saved', newRoom.id);
      trackRoomSaved();
      queryClient.invalidateQueries({ queryKey: ["studio-nav-total", newRoom.id] });
      // Replace stale URL with the real room ID
      const currentTab = location.pathname.split('/').pop() ?? 'ichkarida';
      navigate(`/studio/${newRoom.id}/${currentTab}`, { replace: true });
      setTimeout(savedToIdle, 2500);
      return true;
    } catch (err) {
      // An answer, if not the one hoped for: this save did not arrive.
      if (err instanceof RoomChangedError || (err instanceof ApiError && err.status < 500)) markRoomDraft(currentUserId(), roomId, { sent: loadedAtRef.sent = unanswered });
      if (err instanceof RoomChangedError) {
        // Not somebody else's change, if this very copy was saved meanwhile by the page left a moment ago: over that, then.
        if (here()) await saveSettled(`room:${roomId}`);
        // A wizard PATCH advances the same copy's stamp without a Studio save.
        if (here() && (loadedAtRef.saves !== startedSaves ||
          (!loadedAtRef.replaced && loadedAtRef.current !== startedStamp))) return saveOnce();
        // Saved on another device or window since this one read it (tashqi tahlil 01). Not sent
        // again by itself: the edits stay in the store and on the device until the person picks.
        if (!here()) {
          // Another room is open by now: the edits are on the device, offered back in their own room.
          markRoomDraft(currentUserId(), roomId, { conflict: true });
          return true;
        }
        conflictRef.current = roomId ?? null;
        keepDraft({ conflict: true });
        setSaveStatus('conflict');
        return true;
      }
      // The edits stay on the device meanwhile (lib/roomDraft).
      keepDraftRef.current();
      // A failed save must never be silent: it stays on screen, with a retry,
      // until a save succeeds — the autosave keeps trying by itself.
      if (!leftRef.current) setSaveStatus(isOfflineError(err) ? 'offline' : 'error');
      return false;
    }
  }

  /** Keeps the store's unsaved edits of this room on the device (lib/roomDraft), per account. */
  function keepDraft(opts: Pick<RoomDraft, 'conflict' | 'sent'> = {}) {
    const uid = currentUserId();
    const s = useRoomStore.getState();
    if (!uid || !roomId || draftOffer?.roomId === roomId || s.roomId !== roomId || !s.isDirty || deletedRef.current.has(roomId)) return;
    const p = savePayload(s);
    writeRoomDraft(
      uid, roomId, loadedAtRef.current,
      // Oversized inline pictures are left out, as the store's own copy does (persistableDesignState), and noted.
      { ...p, state: { ...p.state, designState: persistableDesignState(s.designState) } },
      { editedAt: lastEditAtRef.current ||= Date.now(), apartmentId: s.apartmentId, roomType: s.roomType, leftOut: leftOutOf(s.designState, loadedAtRef.missing), sent: readRoomDraft(uid, roomId)?.sent ?? loadedAtRef.sent, ...opts },
    );
  }
  // A direct history hop keeps this page mounted. Its cleanup must still use the room being left.
  const keepDraftRef = useMemo(() => ({ current: keepDraft }), [roomId]);
  keepDraftRef.current = keepDraft;

  // ── Autosave ─────────────────────────────────────────────────────────────
  // "Make autosave option and remove save button": every edit marks the
  // store dirty; the autosave saves once the edits have paused (lib/autosave),
  // again for anything edited meanwhile, and tries again by itself after a
  // failure. Leaving the page, or hiding the tab, saves at once.
  const saveNowRef = useMemo(() => ({ current: saveNow }), [roomId]);
  saveNowRef.current = saveNow;
  // Made and torn down inside ONE effect: React runs every effect twice on
  // mount in development (StrictMode), and an autosave made outside and
  // disposed by the first cleanup was dead for the second mount — nothing
  // saved at all.
  /** The live autosave, for a reload of the app's own to settle (below). */
  const autosaveRef = useRef<ReturnType<typeof createAutosave> | null>(null);
  useEffect(() => {
    const autosave = createAutosave(() => saveNowRef.current());
    autosaveRef.current = autosave;
    leftRef.current = false;
    // An EDIT: something a save writes changed. Not a view setting, and not
    // the store's own bookkeeping — on either of those the room saved as
    // soon as it opened, and once more after every save.
    // The edits go to the device a beat after they are made (lib/roomDraft), before any save.
    let draftTimer: ReturnType<typeof setTimeout> | null = null;
    const keepDraftNow = () => {
      if (draftTimer !== null) { clearTimeout(draftTimer); draftTimer = null; }
      keepDraftRef.current();
    };
    const unsubscribe = useRoomStore.subscribe((st, prev) => {
      if (st.roomId === roomId && st.isDirty && roomContentChanged(prev, st)) {
        // One after another, even in the same millisecond: a save tells by it which edits it carried.
        lastEditAtRef.current = Math.max(Date.now(), lastEditAtRef.current + 1);
        autosave.changed();
        if (draftTimer === null) draftTimer = setTimeout(keepDraftNow, 400);
      }
    });
    // Leaving: the edits are on the device first, then the save goes as a keepalive request, which
    // outlives the page (updateRoom: a body over 64 KB cannot, and the draft keeps it then).
    const flush = () => {
      keepDraftNow();
      leavingRef.current = true;
      try { autosave.flush(); } finally { leavingRef.current = false; }
    };
    const onHidden = () => { if (document.visibilityState === 'hidden') flush(); };
    // Back online: what waited is saved now, not at the next 30 s retry.
    const onOnline = () => { if (useRoomStore.getState().isDirty) { autosave.changed(); autosave.flush(); } };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('online', onOnline);
    return () => {
      unsubscribe();
      keepDraftNow();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('online', onOnline);
      // Leaving the studio: whatever is waiting goes now.
      autosave.flush();
      leftRef.current = true;
      autosave.dispose();
      if (autosaveRef.current === autosave) autosaveRef.current = null;
    };
  }, [roomId]);
  useEffect(() => showRoomOpen(roomId), [roomId]); // after the autosave: its last save begins as the page is left
  // Left with its saves on the way, and opened again: if they fail, the page left shows it to nobody. Only this
  // page's room: with another one loading, the store still holds the edits of the room left.
  useEffect(() => {
    const unsaved = () => shownRef.current === roomId && useRoomStore.getState().roomId === roomId && useRoomStore.getState().isDirty;
    if (unsaved() && readRoomDraft(currentUserId(), roomId)) {
      void saveSettled('studio', 60_000).then(() => { if (unsaved()) autosaveRef.current?.changed(); });
    }
  }, [roomId]);
  // A reload of the app's own (a new version, a chunk of the old build gone: lib/safeReload) waits
  // for the room to be saved, and keeps the stage and the undo history for after it (phone QA
  // 2026-11-24 #12: they were lost). A save that failed stops the reload.
  useEffect(() => onBeforeReload(async () => {
    if (deletedRef.current.has(roomId)) return true;
    // Through the autosave, so nothing is left waiting in it: its pagehide flush sent the same
    // change a second time, which moved updated_at past the copy the history was kept for
    // (phone QA 2026-11-24, #393 #10: undo lost on the 2nd try).
    if (autosaveRef.current && !(await autosaveRef.current.settle())) return false;
    if (useRoomStore.getState().isDirty || inFlight.current) {
      if (!(await saveNowRef.current())) return false;
    }
    const id = useRoomStore.getState().roomId;
    if (id) writeStudioResume(id, loadedAtRef.current);
    return true;
  }), [loadedAtRef, roomId]);
  // The leave-page warning is for changes a save FAILED to keep; a change the
  // autosave simply has not got to yet is saved on the way out.
  const saveFailedRef = useRef(false);
  saveFailedRef.current = saveStatus === 'error' || conflictOpen;

  // A persisted wizard draft must never replace a different, saved room.
  useEffect(() => {
    if (!draftId || (roomId && roomId !== "local")) return;
    const hasElements = geometry.walls.some(w => w.elements.length > 0);
    if (hasElements) return;
    let active = true;
    getDraftRoom(draftId)
      .then(draft => { if (active && draft?.state) loadDraftState(draft.state as Record<string, unknown>) })
      .catch(() => undefined);
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId, roomId]);

  // Build a synthetic Room from store data for offline/local use
  const localRoom = useMemo<Room>(() => {
    const wallA = geometry.walls.find((w) => w.id === "A");
    const wallB = geometry.walls.find((w) => w.id === "B");
    const lengthM = (wallA?.length ?? 4000) / 1000;
    const widthM = (wallB?.length ?? 3000) / 1000;
    return {
      id: roomId ?? "local",
      apartment_id: apartmentId ?? "local",
      name: name || defaultRoomName(),
      // The store's type is the store's room's: while it still holds another (a room switch
      // loading, or a fetch that failed), this room's type is not known.
      room_type: storeRoomId && storeRoomId !== roomId ? null : roomType,
      area: computeFloorArea(geometry) / 1e6,
      ceiling_height: ceilingHeight / 1000,
      width: widthM,
      length: lengthM,
      num_doors: geometry.walls.reduce(
        (s, w) => s + w.elements.filter((e) => e.type === "eshik").length, 0,
      ),
      num_windows: geometry.walls.reduce(
        (s, w) => s + w.elements.filter((e) => e.type === "deraza").length, 0,
      ),
      has_balcony: geometry.walls.some((w) =>
        w.elements.some((e) => e.type === "balkon"),
      ),
      renovation_level: "orta",
      design_state: {},
      created_at: new Date().toISOString(),
    };
    // Narrow deps: only the specific fields this derivation actually reads.
    // A whole-store `storeState` object here previously recomputed on every
    // Zustand `set()` anywhere in the app (new top-level object per write),
    // not just when geometry/name/ceilingHeight/apartmentId changed.
  }, [roomId, geometry, apartmentId, name, ceilingHeight, roomType, storeRoomId]);

  const { data: apiRoom, error, refetch, isFetching } = useQuery({
    queryKey: ["room", roomId],
    queryFn: async ({ signal }): Promise<Room> => {
      const controller = new AbortController();
      const cancel = () => controller.abort();
      signal.addEventListener("abort", cancel, { once: true });
      // A refresh shared with another API call may outlive the room request.
      // Bound the whole wait, and cancel the room's own fetch as well.
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race([
          getRoom(roomId!, controller.signal),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(new DOMException("Room request timed out", "TimeoutError"));
              controller.abort();
            }, 5000);
          }),
        ]);
        if (result?.id !== roomId) throw new Error("Unexpected room id");
        // Saved while it was being read: the copy that save made is the newer one (studio-709-6).
        return sinceRead(queryClient, result);
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
      }
    },
    enabled: !!roomId && roomId !== "local",
    networkMode: "always",
    retry: false,
  });

  const question = useDraftQuestion(draftOffer?.roomId === roomId ? draftOffer : null, apiRoom as ServerRoom | undefined, isFetching);

  // The room's kind lives in ⋮ (PhoneMenuRows): unknown — neither picked nor guessed — ⋮ wears a
  // dot. Only once the store holds this room, as the ⋮ row itself (a pick is PATCHed to the store's room).
  const kindUnknown = !!storeRoomId && storeRoomId === roomId && !roomKindKnown(roomType, name);

  const httpStatus = error instanceof ApiError ? error.status : undefined;
  const authRequired = httpStatus === 401 || error?.message === "Unauthorized";
  const loadMessage = httpStatus === 404 ? t('studio.page.xona_topilmadi')
    : error?.name === "TimeoutError" ? t('studio.page.vaqt_tugadi')
    : t('studio.page.xona_yuklanmadi');

  // Always use localRoom for rendering: it mirrors the Zustand store so settings
  // sheet changes (ceiling height, wall lengths) reflect immediately in all 3D views.
  // apiRoom is used only for the status banner and initial state loading (useEffect below).
  // The LiDAR `room_scan` metadata is server-only (it is not mirrored into the
  // store), so fold it back in from the fetched room for the scan overlay.
  const room = useMemo<Room>(
    () => (apiRoom?.room_scan ? { ...localRoom, room_scan: apiRoom.room_scan } : localRoom),
    [localRoom, apiRoom],
  );

  // Which room the effect below has settled: the server's copy is in the store,
  // or was deliberately kept out (unsaved edits). Pages wait for it before
  // editing the room on their own, e.g. placing a model from a link.
  const [settledRoomId, setSettledRoomId] = useState<string | null>(null);

  /** Edits of this room this device never got the server to confirm: offered back unless the
   *  server has them (tashqi tahlil 02). */
  const offerDraft = (copy: Room | null, id = copy!.id) => {
    setDraftOffer(null);
    offerRoomDraft(currentUserId(), id, copy as ServerRoom | null, askAbout);
  };
  /** What another tab left is known a moment later: another room may be on the page by then, or none. */
  const askAbout = (draft: RoomDraft) => {
    if (shownRef.current !== draft.roomId || leftRef.current || draft.userId !== currentUserId()) return;
    setDraftOffer(draft);
  };

  // When a saved room loads from API and has a full state blob, restore it into the store.
  useEffect(() => {
    if (!apiRoom || apiRoom.id !== roomId) return;
    setSettledRoomId(apiRoom.id);
    dropSavedDrafts(currentUserId(), apiRoom as Room & ServerRoom);
    // Keep the store's apartment linkage in sync — localRoom.apartment_id
    // (and the "+ add room" flow) read it from the store, not the API response.
    setApartmentId(apiRoom.apartment_id ?? null);
    const state = (apiRoom as unknown as { state?: Record<string, unknown> }).state;
    const s = useRoomStore.getState();
    if (s.roomId !== apiRoom.id) {
      // The store holds a DIFFERENT room's data (e.g. switching rooms from the
      // top-view floor plan). Replace it wholesale so every room opens with its
      // own geometry and design instead of inheriting the previous room's.
      // The user-imported model LIBRARY is a per-user asset, not per-room —
      // carry it across the reset or uploaded models vanish on room switch.
      keepShelf(() => { s.resetRoom(); if (state) loadDraftState(state); });
      // loadRoom last: authoritative ids + geometry (with door/window elements)
      // from the API override whatever the state blob carried.
      useRoomStore.getState().loadRoom(apiRoom);
      // Saved before plumbing existed: the fixtures get their points (and the autosave writes them).
      if (state && !("plumbing" in state)) useRoomStore.getState().seedFixturePoints();
      loadedAtRef.current = apiRoom.updated_at ?? null;
      // The edits a refused save was about left the store with the other room: their draft is offered below.
      conflictRef.current = null;
      setSaveStatus(deletedRef.current.has(roomId) ? 'deleted' : 'idle');
      setSavedAt(apiRoom.updated_at ? new Date(apiRoom.updated_at) : null);
      // Back from a reload of the app's own: its undo history, if the room is the copy saved before.
      restoreStudioHistory(apiRoom.id, apiRoom.updated_at ?? null);
      offerDraft(apiRoom);
      return;
    }
    // The same room, fetched again (opened again, or on the tab regaining
    // focus): the server's copy is what the room is, and the store takes it
    // — unless the store holds edits not saved yet, or a save is on its way,
    // which must not be overwritten by an older copy. It used to keep the
    // local copy whenever it had any walls with openings, which with the
    // autosave meant a stale copy from this device could be saved straight
    // over what another device had done since.
    if (s.isDirty || inFlight.current) return;
    if (settledRoomId !== apiRoom.id) offerDraft(apiRoom); // left without an answer, and opened again
    // What was offered has been saved meanwhile, by the page left: nothing of it is kept on the device.
    setDraftOffer((d) => (d && isRoomDraftKept(d) ? d : null));
    // The copy the store has already, or one read before the last save of it and answered after: that took the edits
    // saved off the screen, and the next one was refused (studio-709-6).
    if (apiRoom.updated_at && loadedAtRef.current && Date.parse(apiRoom.updated_at) <= Date.parse(loadedAtRef.current)) return;
    if (state) loadDraftState(state);
    useRoomStore.getState().loadRoom(apiRoom);
    if (state && !("plumbing" in state)) useRoomStore.getState().seedFixturePoints();
    loadedAtRef.current = apiRoom.updated_at ?? null;
    setSavedAt(apiRoom.updated_at ? new Date(apiRoom.updated_at) : null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiRoom, roomId]);

  // Opened offline (the fetch failed): this room's edits kept on the device are offered,
  // since there is no server copy to show (tashqi tahlil 02).
  useEffect(() => {
    if (!error || apiRoom || !roomId || authRequired || httpStatus === 403 || httpStatus === 404) return;
    const s = useRoomStore.getState();
    if (s.roomId === roomId && s.isDirty) return;
    offerDraft(null, roomId);
  }, [apiRoom, roomId, error, authRequired, httpStatus]);

  /** Puts a server copy of the room in the store, as opening it does. */
  function takeServerCopy(r: Room) {
    const state = (r as unknown as { state?: Record<string, unknown> }).state;
    if (state) loadDraftState(state);
    useRoomStore.getState().loadRoom(r);
    if (state && !("plumbing" in state)) useRoomStore.getState().seedFixturePoints();
    loadedAtRef.current = r.updated_at ?? null;
    setSavedAt(r.updated_at ? new Date(r.updated_at) : null);
    queryClient.setQueryData(["room", r.id], r);
  }

  /** The draft offered is put back in the store, unsaved, and the autosave takes it from there. */
  function restoreDraft() {
    const server = queryClient.getQueryData<Room | null>(["room", roomId]) ?? null;
    const d = draftOffer && withServerPictures(draftOffer, server);
    setDraftOffer(null);
    if (!draftOffer || !d || !roomId || d.roomId !== roomId) return;
    const s = useRoomStore.getState();
    keepShelf(() => { if (s.roomId !== roomId) s.resetRoom(); loadDraftState(d.payload.state ?? {}); });
    const base = (server ?? { id: roomId, apartment_id: d.apartmentId ?? null, room_type: d.roomType ?? null }) as Record<string, unknown>;
    useRoomStore.getState().loadRoom({
      ...base,
      id: roomId,
      name: d.payload.name ?? (base.name as string | undefined),
      ceiling_h: d.payload.ceiling_h ?? (base.ceiling_h as number | undefined),
      geometry: (d.payload.geometry ?? base.geometry ?? null) as never,
      surfaces: (d.payload.surfaces ?? base.surfaces ?? null) as Record<string, unknown> | null,
    });
    useRoomStore.setState({ isDirty: true });
    // A newer server copy than the one offered must still pass the normal conflict check.
    loadedAtRef.restore(restoreVersion(question, draftOffer, server as ServerRoom | null), server ? undefined : d.leftOut);
    lastEditAtRef.current = d.editedAt;
    takeRoomDraft(draftOffer, loadedAtRef.current);
    autosaveRef.current?.changed();
  }

  function discardDraft() {
    const d = draftOffer;
    setDraftOffer(null);
    if (!d) return;
    dropRoomDraft(d);
    if (useRoomStore.getState().isDirty) autosaveRef.current?.changed();
    offerLeftDraft(d.userId, d.roomId, (queryClient.getQueryData(["room", d.roomId]) ?? null) as ServerRoom | null, askAbout);
  }

  /** 409, «Boshqa qurilmadagi nusxani ochish»: the server's copy replaces the edits here. */
  async function openTheirCopy() {
    if (!roomId) return;
    loadedAtRef.follow();
    setConflictBusy(true);
    try {
      const latest = await getRoom(roomId);
      if (leftRef.current || !here()) return; // the edits stay, on the device and for the page opened next
      takeServerCopy(latest);
      clearRoomDraft(currentUserId(), roomId);
      conflictRef.current = null;
      setSaveStatus('idle');
    } catch {
      toast({ variant: 'error', title: t('studio.page.konflikt_xato') });
    } finally {
      setConflictBusy(false);
    }
  }

  /** 409, «Mening nusxamni saqlash»: saved over the server's latest copy, which the person chose to. */
  function keepMyCopy() {
    const done = saveMyCopy();
    // Opened again meanwhile: that page waits for it, or it would ask the same question.
    saveBegan({ projectId: 'studio', writer: '', done, handOver() {} });
  }
  async function saveMyCopy() {
    if (!roomId) return;
    loadedAtRef.follow();
    setConflictBusy(true);
    try {
      const latest = await getRoom(roomId);
      if (!here()) return; // another room or copy is open by now, and the edits are offered there
      loadedAtRef.current = latest.updated_at ?? null;
      conflictRef.current = null;
      setSaveStatus('idle');
      useRoomStore.setState({ isDirty: true });
      keepDraft({ conflict: false });
      // Through the autosave, for an edit made meanwhile — unless that one is another room's by now.
      await (shownRef.current === roomId ? handleSave() : saveNow());
    } catch {
      toast({ variant: 'error', title: t('studio.page.konflikt_xato') });
    } finally {
      setConflictBusy(false);
    }
  }
  // After the effect above (its room switch resets the prices): the pipes are priced from them.
  usePlumbingPricesLoad(apiRoom);

  // The tour (see above) opens once the room has finished loading — its server copy is in the
  // store, or there is none to wait for (offline, an error): the tour counts furniture added
  // after it opened as practice, so furniture still arriving must not be.
  const roomLoaded = settledRoomId === roomId || roomId === "local" || !!error;
  const tourCanOpen = tourReady && roomLoaded;
  useEffect(() => {
    if (tourOpen || !tourCanOpen) return;
    if (tourReplayPending) {
      setTourReplayPending(false);
      openTour();
      return;
    }
    if (!tourShownRef.current && shouldStartStudioTour({ done: isStudioTourDone(), editingView: tourCanOpen })) openTour();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- openTour reads only setters and the DOM
  }, [tourCanOpen, tourOpen, tourReplayPending]);
  const onTourHelp = () => {
    if (tourCanOpen) openTour();
    else setTourReplayPending(true);
  };

  // Keep the editor unmounted until this route owns the data. A background
  // refetch failure must not hide this room's unsaved work.
  const matchingRoom = roomId === storeRoomId;
  const canUseLocal = matchingRoom && (isDirty || (!!apiRoom && !authRequired && httpStatus !== 404 && httpStatus !== 403));
  if (roomId && roomId !== "local" && (error ? !canUseLocal : !matchingRoom || settledRoomId !== roomId)) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-paper gap-4">
        {question && <RoomSyncDialogs conflict={false} busy={false}
          onOpenTheirs={() => {}} onKeepMine={() => {}} draft={question}
          onRestoreDraft={restoreDraft} onDiscardDraft={discardDraft} />}
        <header className="text-ink text-lg">
          {error ? <p role="alert">{loadMessage}</p> : <p role="status">{t("common.yuklanmoqda")}</p>}
        </header>
        {error && (
          <button type="button" disabled={isFetching} onClick={() => void refetch()}
            className="bg-brand text-white px-6 py-2 rounded-lg font-semibold disabled:opacity-50">
            {t('common.qayta_urinish')}
          </button>
        )}
        {authRequired && <NavLink to="/login" className="underline">{t('studio.page.kirish')}</NavLink>}
        {httpStatus === 404 && <NavLink to="/wizard" className="underline">{t('studio.page.yangi_xona_yaratish')}</NavLink>}
        <NavLink to="/projects" className="text-ink underline">{t('common.orqaga')}</NavLink>
      </div>
    );
  }
  return (
    <>
    {/* While the estimate is open over it (?smeta=1) the studio stays mounted, so the 3D scene is
        not loaded again on the way back: fixed and invisible, it keeps its size (the canvas is not
        resized to nothing) while the estimate scrolls the page as it does at /smeta/:roomId. */}
    <div
      data-testid="studio-root"
      data-studio-viewport={floatingHeader && !smetaOpen ? "3d" : undefined}
      aria-hidden={smetaOpen || undefined}
      className={`studio-no-select flex flex-col h-[100dvh] overflow-hidden bg-paper ${smetaOpen ? "fixed inset-x-0 top-0 invisible pointer-events-none" : "relative"}`}
    >
      {/* Header — was two rows (title bar, then a separate tab-nav row);
          merged into one grid row so the canvas gets a full row of vertical
          space back. Three columns: [back+title] auto-width and left-aligned,
          [tabs] takes the remaining space and centers within it, [save+menu]
          auto-width on the right. */}
      {/* data-tour-cover: the Studio tour keeps the header in its shade, even where it floats
          over the scene the first step spotlights (StudioTour's `uncovered`). */}
      <header
        ref={headerRef}
        data-tour-cover data-surface-menu-header=""
        className={
          floatingHeader
            ? // Clicks through the empty parts reach the scene; the buttons keep theirs. While the ⋮
              // menu is open (it holds the phone's stage and room-kind lists) the header stands over
              // every label the 3D floats (drei <Html>, z up to 210 — prod QA #453), under the tour (300).
              `absolute inset-x-0 top-0 ${menuOpen ? "z-[250]" : "z-30"} text-ink pointer-events-none [&>div>*]:pointer-events-auto`
            : "bg-card text-ink border-b border-line"
        }
      >
        {/* Six 44px buttons, gaps and padding need 344px. Keep the touch targets full size. */}
        <div className="px-2 min-[344px]:px-4 py-2 grid grid-cols-[auto_1fr_auto] items-center gap-2 min-[344px]:gap-3 max-[680px]:[&:has(.panorama-actions)>div:nth-child(2)]:col-span-2">
          {/* Back button + title, left-aligned */}
          <div className="flex items-center gap-2 min-w-0 max-[680px]:[&:has(.panorama-actions)]:col-span-3">
            {/* Hidden inside the native app, whose AppBar has its own back arrow (lib/embedded). */}
            <WebOnly>
              <NavLink
                to="/projects"
                aria-label={t("common.orqaga")}
                className={`w-11 h-11 rounded-full flex items-center justify-center flex-shrink-0 ${floatingHeader
                  ? "studio-surface-button studio-surface-icon"
                  : "bg-card-soft text-ink hover:bg-line transition-colors"}`}
              >
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M11 4L6 9l5 5"/>
                </svg>
              </NavLink>
            </WebOnly>
            <div ref={setCameraSlot} className="empty:hidden" />
          </div>

          {/* The tab strip rides in the middle of the header (2026-09-28, at
              the user's request), where it used to float over the viewport
              below — one row of chrome instead of two. A page that has no
              strip to portal in simply leaves this empty. */}
          {/* Floating over the phone's 3D it holds the camera, AI and lock (PhoneTopTools, spec
              2026-12-01) at its right end, and lets taps on its empty part through to the scene. */}
          <div
            ref={setTabSlotEl}
            data-testid="header-tab-slot"
            className={`flex items-center min-w-0 ${floatingHeader ? "justify-end !pointer-events-none [&>*]:pointer-events-auto" : "justify-center"}`}
          />

          {/* Save status + kebab. There is no save button: the studio saves on
              its own (see the autosave above), and this only says how that is
              going — nothing at all when it is simply saved. */}
          <div className={`flex items-center gap-2 flex-shrink-0 relative ${floatingHeader ? "" : "studio-bar-end"}`}>
            {/* A phone has no Ctrl+Z (mobile QA 2026-11-11 #1). Over the phone's 3D they stand in its bottom row
                instead, under the thumb (ThreeDPage, spec 2026-12-01); over a 2D plan, under ? and ⋮ (global.css). */}
            {!floatingHeader && (
              <div data-tour="undo" className="flex-shrink-0">
                {!locked && <UndoRedoButtons />}
              </div>
            )}
            {/* Below the row, not in it: its changes moved undo/redo under the finger (QA #380). */}
            <SaveStatus status={saveStatus} savedAt={savedAt} onRetry={() => void handleSave()} />
            {/* The tour again. On every view, so the row never shifts; away from the live 3D view
                the tour waits for it (onTourHelp). */}
            <button
              type="button"
              data-tour="help"
              onClick={onTourHelp}
              aria-label={t('studio.tour.help_btn')}
              title={t('studio.tour.help_btn')}
              className={`w-11 h-11 rounded-full flex items-center justify-center text-[17px] font-semibold ${floatingHeader
                ? "studio-surface-button"
                : "bg-card-soft text-ink-muted hover:bg-line transition-colors"}`}
            >
              ?
            </button>
            <div className="relative">
              <StudioMenu ref={menuButtonRef} glass={floatingHeader} tourId="menu" open={menuOpen} onOpenChange={setMenuOpen}
                // The tour's step on ⋮ says what is in it for this room.
                tourVariant={flatTour ? "phone_flat" : kindUnknown ? "phone_untyped" : "phone"}
                // The room's kind is a ⋮ row: while it is unknown, ⋮ wears a dot.
                badge={kindUnknown ? t('studio.menu.type_badge') : undefined}>
                <div ref={setMenuSlotEl} />
                {/* The way to the sizes: the header has no size line. */}
                <button
                  disabled={locked}
                  onClick={() => { setMenuOpen(false); setSettingsOpen(true) }}
                  className={`${MENU_ROW} border-b border-line disabled:opacity-40`}
                >
                  <Ruler className={MENU_ICON} aria-hidden="true" />
                  <span>{t("studio.page.olcham_eshik_deraza")}</span>
                </button>
                {!locked && <DiscardDesignMenuItem roomId={room.id} onDone={() => setMenuOpen(false)} />}
                {room.id !== 'local' && (
                  <button
                    onClick={() => { setMenuOpen(false); void openShare() }}
                    className={`${MENU_ROW} border-b border-line`}
                  >
                    <svg className={MENU_ICON} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                      <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
                    </svg>
                    <span>{t('studio.page.ulashish')}</span>
                  </button>
                )}
                <button
                  disabled={locked}
                  onClick={async () => {
                    // Close the menu first: it sits above the dialog's overlay.
                    setMenuOpen(false)
                    if (await confirm({ title: t('studio.page.xona_ochirish_sarlavha'), description: t('studio.page.qaytarib_bolmaydi'), destructive: true })) {
                      try {
                        await deleteRoom(room.id)
                        // The room is gone, so its unsaved edits are too —
                        // don't let the leave-guard ask about them.
                        useRoomStore.getState().markSaved()
                        navigate('/projects')
                      } catch (err) {
                        toast({ variant: 'error', title: t('studio.page.xona_ochirilmadi'), description: err instanceof Error ? err.message : undefined })
                      }
                    }
                  }}
                  className={`${MENU_ROW} !text-red-500 hover:!bg-red-500/10`}
                >
                  <svg className={`${MENU_ICON} !text-red-500`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3" />
                  </svg>
                  {/* Says WHAT it deletes: with a model selected, a bare
                      "Delete" read as deleting the model (QA 2026-11-05 #15). */}
                  <span>{t("studio.page.xonani_ochirish")}</span>
                </button>
            </StudioMenu>
              {sharePopoverOpen && <MenuBackdrop close={closeShare} />}
              {sharePopoverOpen && (
                <div
                  ref={sharePopoverRef}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="share-popover-title"
                  className="absolute right-0 top-12 bg-card text-ink rounded-lg shadow-panel border border-line z-50 w-72 p-3"
                >
                  <div {...shareSwipe} className="flex touch-none items-center justify-between mb-2">
                    <p id="share-popover-title" className="text-xs font-semibold text-ink">{t('studio.page.ulashish_havolasi')}</p>
                    <button
                      ref={shareCloseButtonRef}
                      onClick={closeShare}
                      className="size-11 text-ink-muted hover:text-ink text-sm leading-none"
                      aria-label={t("common.yopish")}
                    >
                      ✕
                    </button>
                  </div>
                  {!shareUrl && (
                    <p className="text-xs text-ink-muted py-2" aria-live="polite">{t('studio.page.havola_yaratilmoqda')}</p>
                  )}
                  {shareUrl && (
                    <>
                      <p className="text-[11px] text-ink-muted mb-2">
                        {t("studio.havola_faqat_korish")}
                      </p>
                      <div className="flex items-center gap-1.5">
                        <input
                          readOnly
                          value={shareUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          aria-label={t("studio.page.ulashish_havolasi")}
                          className="h-11 flex-1 min-w-0 text-xs bg-card-soft rounded-md px-2 py-1.5 text-ink"
                        />
                        <button
                          onClick={copyShare}
                          className={[
                            "shrink-0 min-h-11 text-xs font-semibold px-2.5 py-1.5 rounded-md transition-colors",
                            copyStatus === 'copied'
                              ? "bg-emerald-700 text-white"
                              : copyStatus === 'error'
                                ? "bg-red-100 text-red-600"
                                : "bg-brand text-white hover:bg-brand/90",
                          ].join(' ')}
                        >
                          <span aria-live="polite">
                            {copyStatus === 'copied' ? t('studio.page.nusxalandi') : copyStatus === 'error' ? t('studio.page.xato') : t('studio.page.nusxalash')}
                          </span>
                        </button>
                      </div>
                      <a href={shareUrl} target="_blank" rel="noopener noreferrer"
                        className="mt-2 flex min-h-11 items-center rounded-md px-2 text-sm font-medium text-accent hover:bg-card-soft">
                        {t("share.preview")} ↗
                      </a>
                      <button
                        onClick={revokeShare}
                        className="min-h-11 w-full text-left text-sm text-bad hover:bg-red-500/10 rounded-md px-2 py-1.5 font-medium transition-colors"
                      >
                        {t("studio.page.havola_bekor")}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {error && (
        <div role="alert" className="bg-warning-tint border-b border-warning/30 px-4 py-2 text-xs text-warning-dark flex items-center gap-2">
          <span>{loadMessage}</span>
          <button type="button" className="underline" disabled={isFetching} onClick={() => void refetch()}>
            {t("common.qayta_urinish")}
          </button>
          {authRequired && <NavLink to="/login" className="underline">{t('studio.page.kirish')}</NavLink>}
        </div>
      )}

      <RoomSettingsSheet open={!locked && settingsOpen} onClose={() => setSettingsOpen(false)} />

      {roomId && <UnsavedChangesGuard roomId={roomId} isDirty={() => getIsDirty() && saveFailedRef.current} />}
      <RoomSyncDialogs
        conflict={conflictOpen}
        busy={conflictBusy}
        onOpenTheirs={() => void openTheirCopy()}
        onKeepMine={keepMyCopy}
        draft={question}
        onRestoreDraft={restoreDraft}
        onDiscardDraft={discardDraft}
      />

      {/* Content */}
      <main className="flex-1 overflow-hidden">
        <Suspense
          fallback={
            <div className="flex items-center justify-center h-full">
              <span className="text-muted animate-pulse">{t("common.yuklanmoqda")}</span>
            </div>
          }
        >
          <Outlet context={{ room, onSave: handleSave, tabSlot: tabSlotEl, cameraSlot, menuSlot: menuSlotEl, closeMenu: () => setMenuOpen(false), setOverlayHeader, roomReady: settledRoomId === roomId, studioTourActive: tourOpen, studioTourStep: tourStep, setStudioTourReady, studioTourWanted: tourReplayPending, setStudioTourPrepare }} />
        </Suspense>
      </main>

      {tourSteps && <StudioTour steps={tourSteps} roomId={roomId ?? "local"} onStepChange={setTourStep} onFinish={finishTour} prepare={(id, force) => tourPrepareRef.current?.(id, force) ?? 0} />}
    </div>
    {smetaOpen && (
      <Suspense fallback={<BrandLoader />}>
        <SmetaPage onClose={closeSmeta} />
      </Suspense>
    )}
    </>
  );
}
