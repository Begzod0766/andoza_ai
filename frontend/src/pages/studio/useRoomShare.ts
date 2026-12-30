import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { createShareLink, revokeShareLink } from "@/lib/api";
import { useRoomStore } from "@/store/roomStore";

type OpenLink = { roomId: string; token?: string };

export function useRoomShare(roomId: string | undefined, save: () => Promise<void>) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const { toast } = useToast();
  const [link, setLink] = useState<OpenLink | null>(null);
  const request = useRef<OpenLink | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const copyReset = useRef<number>();

  function closeShare() {
    request.current = null;
    window.clearTimeout(copyReset.current);
    setLink(null);
    setCopyStatus('idle');
  }

  useLayoutEffect(() => {
    closeShare();
    return () => {
      request.current = null;
      window.clearTimeout(copyReset.current);
    };
  }, [roomId]);

  async function openShare() {
    if (!roomId || roomId === "local" || request.current) return;
    const pending = { roomId };
    request.current = pending;
    setLink(pending);
    try {
      if (useRoomStore.getState().isDirty) await save();
      if (request.current !== pending) return;
      const room = useRoomStore.getState();
      if (room.roomId !== roomId || room.isDirty) {
        toast({ variant: 'error', title: t('studio.page.saqlanmadi') });
        closeShare();
        return;
      }
      // Idempotent. Check again on each opening in case the owner revoked
      // the link on another device. Never display another room's response.
      const res = await createShareLink(roomId);
      if (request.current === pending) setLink({ roomId, token: res.share_token });
    } catch (err) {
      if (request.current !== pending) return;
      toast({ variant: 'error', title: t('studio.page.havola_yaratilmadi'), description: err instanceof Error ? err.message : undefined });
      closeShare();
    }
  }

  const open = !!link && link.roomId === roomId;
  const url = open && link.token ? `${window.location.origin}/share/${link.token}` : null;

  async function copyShare() {
    if (!url) return;
    const active = request.current;
    let status: 'copied' | 'error';
    try {
      await navigator.clipboard.writeText(url);
      status = 'copied';
    } catch {
      status = 'error';
    }
    if (active !== request.current) return;
    setCopyStatus(status);
    window.clearTimeout(copyReset.current);
    copyReset.current = window.setTimeout(() => setCopyStatus('idle'), 1500);
  }

  async function revokeShare() {
    if (!url || !roomId) return;
    const active = request.current;
    const ok = await confirm({
      title: t('studio.page.havola_bekor_sarlavha'), description: t('studio.page.havola_bekor_matn'),
      confirmLabel: t('studio.page.havola_bekor'), cancelLabel: t('studio.page.qoldirish'), destructive: true,
    });
    if (!ok || active !== request.current) return;
    try {
      await revokeShareLink(roomId);
      if (active === request.current) closeShare();
    } catch (err) {
      toast({ variant: 'error', title: t('studio.page.havola_bekor_xato'), description: err instanceof Error ? err.message : undefined });
    }
  }
  return { open, url, openShare, closeShare, copyShare, copyStatus, revokeShare };
}
