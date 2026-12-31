/**
 * A /mebel project's edits kept on this device until the server has them, as lib/roomDraft keeps a
 * room's. One per account, project and open page, so that two tabs with one project never write over
 * each other's; written on every edit, sizes that do not validate included, and removed once a save of
 * the newest edit is confirmed. A project opened with one left offers it back. Another account never
 * reads it (the key), and a sign-out removes them all, after asking (lib/useSignOut).
 */
import type { FurnitureProject } from "@/features/mebel/engine";

const PREFIX = "andoza-mebel-draft:";

/** An emptied number field is NaN, which JSON turns into null, and a null setting of a stored project
 *  takes the factory default: restoring one changed sizes by itself. Here it stays NaN. */
const EMPTY = "\u0000empty";
const writeEmpty = (_: string, v: unknown) => (typeof v === "number" && !Number.isFinite(v) ? EMPTY : v);
const readEmpty = (_: string, v: unknown) => (v === EMPTY ? Number.NaN : v);

export interface MebelDraft {
  userId: string;
  projectId: string;
  name: string;
  data: FurnitureProject;
  /** The server copy's `updated_at` the edits were made on. */
  baseUpdatedAt: string | null;
  /** That copy, and the edits this page had sent without hearing back (openProject's `fingerprint`):
   *  the server holding one of these is not somebody else's change. */
  known: string[];
  /** When the last edit was made, ms (this device's clock). */
  editedAt: number;
  /** The open page that wrote it (part of the key). */
  writer: string;
}

const projectPrefix = (userId: string, projectId: string) => `${PREFIX}${userId}:${projectId}:`;
export const mebelDraftKey = (userId: string, projectId: string, writer: string) => projectPrefix(userId, projectId) + writer;

const draftKeys = (prefix: string): string[] =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k): k is string => k?.startsWith(prefix) ?? false);

function readAll(prefix: string, userId: string): MebelDraft[] {
  let keys: string[] = [];
  try { keys = draftKeys(prefix); } catch { /* no storage */ }
  return keys.flatMap((key) => {
    try {
      const d = JSON.parse(localStorage.getItem(key) ?? "null", readEmpty) as (MebelDraft & { v: number }) | null;
      // The key is the account's; the body is checked too, so a copied value never crosses over.
      return d?.v === 1 && d.userId === userId && key === mebelDraftKey(userId, d.projectId, d.writer) && d.data ? [{ ...d, known: d.known ?? [] }] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => b.editedAt - a.editedAt);
}

/** A project's drafts on this device, the newest first. */
export function readMebelDrafts(userId: string | null | undefined, projectId: string): MebelDraft[] {
  return userId ? readAll(projectPrefix(userId, projectId), userId) : [];
}

/** The names of the account's projects with edits the server did not confirm. */
export function unsavedMebelProjects(userId: string | null | undefined): string[] {
  const drafts = userId ? readAll(`${PREFIX}${userId}:`, userId) : [];
  return [...new Map(drafts.reverse().map((d) => [d.projectId, d.name])).values()];
}

/** A guest signed in to an account: the server moved their projects there, and the edits follow. */
export function handOverMebelDrafts(guestId: string, userId: string): void {
  for (const d of readAll(`${PREFIX}${guestId}:`, guestId)) {
    if (writeMebelDraft({ ...d, userId })) clearMebelDraft(guestId, d.projectId, d.writer);
  }
}

/** The newest draft of a project; with `writer`, the one that page wrote. */
export function readMebelDraft(userId: string | null | undefined, projectId: string, writer?: string): MebelDraft | null {
  return readMebelDrafts(userId, projectId).find((d) => !writer || d.writer === writer) ?? null;
}

/** False when the device would not take it (storage full, private mode). */
export function writeMebelDraft(draft: MebelDraft): boolean {
  try {
    localStorage.setItem(mebelDraftKey(draft.userId, draft.projectId, draft.writer), JSON.stringify({ v: 1, ...draft }, writeEmpty));
    return true;
  } catch {
    return false;
  }
}

/** Removes a project's drafts; with `writer`, only the one that page wrote. */
export function clearMebelDraft(userId: string | null | undefined, projectId: string, writer?: string): void {
  if (!userId) return;
  try {
    const keys = writer ? [mebelDraftKey(userId, projectId, writer)] : draftKeys(projectPrefix(userId, projectId));
    keys.forEach((k) => localStorage.removeItem(k));
  } catch { /* nothing to do */ }
}

/** Every mebel draft on this device (a sign-out), or every one but `except`'s (someone else signed in). */
export function clearMebelDrafts({ except }: { except?: string } = {}): void {
  try {
    for (const k of draftKeys(PREFIX)) {
      if (!(except && k.startsWith(`${PREFIX}${except}:`))) localStorage.removeItem(k);
    }
  } catch { /* no storage */ }
}
