/**
 * A /mebel project's edits kept on this device until the server has them, as lib/roomDraft keeps a
 * room's. One per account and project; written on every edit, sizes that do not validate included,
 * and removed once a save of the newest edit is confirmed. A project opened with one left offers it
 * back. Another account never reads it (the key), and a sign-out removes them all.
 */
import type { FurnitureProject } from "@/features/mebel/engine";

const PREFIX = "andoza-mebel-draft:";

export interface MebelDraft {
  userId: string;
  projectId: string;
  name: string;
  data: FurnitureProject;
  /** The server copy's `updated_at` the edits were made on. */
  baseUpdatedAt: string | null;
  /** When the last edit was made, ms (this device's clock). */
  editedAt: number;
  /** The open page that wrote it: a save confirmed in another tab must not remove it. */
  writer: string;
}

export const mebelDraftKey = (userId: string, projectId: string) => `${PREFIX}${userId}:${projectId}`;

export function readMebelDraft(userId: string | null | undefined, projectId: string): MebelDraft | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(mebelDraftKey(userId, projectId));
    const d = raw ? (JSON.parse(raw) as MebelDraft & { v: number }) : null;
    // The key is the account's; the body is checked too, so a copied value never crosses over.
    return d?.v === 1 && d.userId === userId && d.projectId === projectId && d.data ? d : null;
  } catch {
    return null;
  }
}

/** False when the device would not take it (storage full, private mode). */
export function writeMebelDraft(draft: MebelDraft): boolean {
  try {
    localStorage.setItem(mebelDraftKey(draft.userId, draft.projectId), JSON.stringify({ v: 1, ...draft }));
    return true;
  } catch {
    return false;
  }
}

/** Removes a project's draft; with `writer`, only the one that page wrote. */
export function clearMebelDraft(userId: string | null | undefined, projectId: string, writer?: string): void {
  if (!userId) return;
  if (writer && readMebelDraft(userId, projectId)?.writer !== writer) return;
  try { localStorage.removeItem(mebelDraftKey(userId, projectId)); } catch { /* nothing to do */ }
}

/** Every mebel draft on this device (a sign-out), or every one but `except`'s (someone else signed in). */
export function clearMebelDrafts({ except }: { except?: string } = {}): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const k of keys) {
      if (k?.startsWith(PREFIX) && !(except && k.startsWith(`${PREFIX}${except}:`))) localStorage.removeItem(k);
    }
  } catch { /* no storage */ }
}
