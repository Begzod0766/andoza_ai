/**
 * A /mebel project's edits kept on this device until the server has them, as lib/roomDraft keeps a
 * room's. One per account, project and open page, so that two tabs with one project never write over
 * each other's; written on every edit, sizes that do not validate included, and removed once a save of
 * the newest edit is confirmed. A project opened with one left offers it back. Another account never
 * reads it (the key), and a sign-out removes them all, after asking (lib/useSignOut).
 *
 * A guest of the mobile app who signs in to an account they have is given a new id, and the server moves
 * their projects to it. Their drafts wait here under the guest's id until the server gives the project
 * itself to the account signed in (claimGuestDrafts): that is what tells it from anyone else's.
 */
import type { FurnitureProject } from "@/features/mebel/engine";

const PREFIX = "andoza-mebel-draft:";
/** The last guest on this device. Kept apart from the signed-in account, which the app replaces by itself. */
const GUEST_KEY = "andoza-mebel-guest";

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
  /** Not edits, and nobody is asked about it: the copy kept when the person dropped some, until no save of
   *  those can bring them back (ProjectSaver.drop). `known`, after the first, are the dropped ones, made on
   *  the version `on`; `cutAt` is the kept copy's "Kesildi" mark. */
  kept?: { on: string | null; cutAt: string | null };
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

const readProject = (userId: string | null | undefined, projectId: string) =>
  (userId ? readAll(projectPrefix(userId, projectId), userId) : []);

/** A project's drafts on this device, the newest first. */
export const readMebelDrafts = (userId: string | null | undefined, projectId: string): MebelDraft[] =>
  readProject(userId, projectId).filter((d) => !d.kept);

/** The copies kept when edits of a project were dropped (MebelDraft.kept), the newest first. */
export const readKeptCopies = (userId: string | null | undefined, projectId: string): MebelDraft[] =>
  readProject(userId, projectId).filter((d) => d.kept);

/** The names of the account's projects with edits the server did not confirm. */
export function unsavedMebelProjects(userId: string | null | undefined): string[] {
  const drafts = userId ? readAll(`${PREFIX}${userId}:`, userId).filter((d) => !d.kept) : [];
  return [...new Map(drafts.reverse().map((d) => [d.projectId, d.name])).values()];
}

function lastGuest(): string | null {
  try { return localStorage.getItem(GUEST_KEY); } catch { return null; }
}

/** Called with whoever is signed in. One who signed up as the guest they were keeps their id: theirs are
 *  an account's drafts from then on. */
export function noteGuest({ id, is_guest }: { id: string; is_guest?: boolean }): void {
  try {
    if (is_guest) localStorage.setItem(GUEST_KEY, id);
    else if (is_guest === false && lastGuest() === id) localStorage.removeItem(GUEST_KEY);
  } catch { /* no storage: no drafts either */ }
}

/** The server gave these projects to `userId`: a guest's drafts of them are that account's now. */
export function claimGuestDrafts(userId: string | null | undefined, projectIds: string[]): void {
  const guest = lastGuest();
  if (!guest || !userId || guest === userId) return;
  for (const d of readAll(`${PREFIX}${guest}:`, guest)) {
    if (projectIds.includes(d.projectId) && writeMebelDraft({ ...d, userId })) clearMebelDraft(guest, d.projectId, d.writer);
  }
}

/** The newest draft of a project; with `writer`, what that page wrote, a kept copy too. */
export function readMebelDraft(userId: string | null | undefined, projectId: string, writer?: string): MebelDraft | null {
  if (!writer) return readMebelDrafts(userId, projectId)[0] ?? null;
  return readProject(userId, projectId).find((d) => d.writer === writer) ?? null;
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

/** Every mebel draft on this device (a sign-out), or every one but `except`'s and the last guest's
 *  (someone signed in). */
export function clearMebelDrafts({ except }: { except?: string } = {}): void {
  const kept = except ? [except, lastGuest()].filter(Boolean).map((id) => `${PREFIX}${id}:`) : [];
  try {
    for (const k of draftKeys(PREFIX)) if (!kept.some((p) => k.startsWith(p))) localStorage.removeItem(k);
    if (!except) localStorage.removeItem(GUEST_KEY);
  } catch { /* no storage */ }
}
