import { useLayoutEffect, useRef } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { NavigateFunction } from "react-router-dom";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import type { useToast } from "@/components/ui/Toast";
import { deleteRoom, type Room } from "@/lib/api";
import { beginRoomSwitch, endRoomSwitch, type RoomSwitchView } from "@/lib/roomSwitch";
import { useRoomStore } from "@/store/roomStore";
import { rememberRoom, waitForNeighbour } from "./neighbourSave";
import { keepFocusOnNextSwitch } from "./useRoomFocus";

/**
 * Opening and deleting the rooms of the flat. Split out of ThreeDPage.tsx — see that file's header
 * comment for the full picture.
 */
export function useFlatRoomActions({ room, aptId, aptRooms, queryClient, navigate, onSave, closeMenu, t, toast }: {
  room: Room;
  aptId: string | null;
  aptRooms: Room[] | undefined;
  queryClient: QueryClient;
  navigate: NavigateFunction;
  onSave: () => Promise<void>;
  closeMenu?: () => void;
  t: TFunction;
  toast: ReturnType<typeof useToast>["toast"];
}) {
  const confirm = useConfirm();
  // Two taps can wait on the same slow save. Only the latest request
  // may navigate, and only while its source room is still on screen.
  const request = useRef(0);
  useLayoutEffect(() => () => { request.current++; }, [room.id]);
  // A forced save changes the server timestamp even for a clean room.
  // The leave guard still handles any edit made while navigation is waiting.
  const saveEdits = async () => {
    const current = useRoomStore.getState();
    if (current.roomId !== room.id || !current.isDirty) return;
    try { await onSave(); } catch { /* let the leave guard handle an offline edit */ }
  };
  const ready = async (id: string) => {
    if (await waitForNeighbour(queryClient, id)) return true;
    toast({ variant: "error", title: t("studio.three_d.qoshni_saqlanmadi") });
    return false;
  };
  /** Opens a room at its own first view. A tap on a neighbour that the unsaved-edits dialog stopped is not
   *  carried on by it: its switch would keep that old view and tap there. */
  const openAtStart = (id: string) => {
    endRoomSwitch();
    navigate(`/studio/${id}/ichkarida`);
  };
  /** Another room of the flat, saved first so what was done here is there on coming back. */
  const openRoom = async (id: string) => {
    const ticket = ++request.current;
    closeMenu?.();
    await saveEdits();
    if (ticket === request.current && await ready(id) && ticket === request.current) openAtStart(id);
  };

  async function handleDeleteSibling(id: string, name: string) {
    if (!(await confirm({ title: t('studio.three_d.xonani_ochirish_tasdiq', { name }), description: t('studio.page.qaytarib_bolmaydi'), destructive: true }))) return;
    try {
      await deleteRoom(id);
      queryClient.invalidateQueries({ queryKey: ['apt-rooms', aptId] });
    } catch (err) {
      toast({ variant: 'error', title: t('studio.page.xona_ochirilmadi'), description: err instanceof Error ? err.message : undefined });
    }
  }

  /** Deletes the open room only — never the project. Shown only while the
   *  flat has another room, so it opens that one afterwards. */
  async function handleDeleteActiveRoom() {
    const next = aptRooms?.find((r) => r.id !== room.id);
    if (!next) return;
    if (!(await confirm({ title: t('studio.three_d.xonani_ochirish_tasdiq', { name: room.name }), description: t('studio.page.qaytarib_bolmaydi'), destructive: true }))) return;
    try {
      await deleteRoom(room.id);
      // The room is gone, so its unsaved edits are too: no save, no leave-guard.
      useRoomStore.getState().markSaved();
      queryClient.invalidateQueries({ queryKey: ['apt-rooms', aptId] });
      openAtStart(next.id);
    } catch (err) {
      toast({ variant: 'error', title: t('studio.page.xona_ochirilmadi'), description: err instanceof Error ? err.message : undefined });
    }
  }

  /** A room opened from the scene: by a tap on it, or by its mark (no `tap`), which shows it alone. */
  const switchRoom = async (
    id: string, offset: { offsetXM: number; offsetZM: number }, tap: { x: number; y: number } | null, keepFlat?: boolean, view?: RoomSwitchView,
  ) => {
    const ticket = ++request.current;
    // "Seamless switch": open the tapped room without the view
    // moving, and replay the tap on it (lib/roomSwitch). Its data
    // is already here from the flat's room list, so it opens at
    // once instead of waiting on a fetch.
    await saveEdits();
    if (ticket !== request.current || !(await ready(id)) || ticket !== request.current) return;
    const target = queryClient.getQueryData<Room[]>(["apt-rooms", aptId])?.find(r => r.id === id);
    if (target) rememberRoom(queryClient, target);
    if (!tap) return openAtStart(id);
    beginRoomSwitch({ toId: id, ...offset, tap, view });
    if (keepFlat) keepFocusOnNextSwitch(id);
    navigate(`/studio/${id}/ichkarida`);
  };

  return { openRoom, handleDeleteSibling, handleDeleteActiveRoom, switchRoom };
}
