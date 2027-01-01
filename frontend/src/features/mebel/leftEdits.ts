import type { MebelProject } from "@/lib/api";
import { isNewer, isOwnWork, sameProject } from "./openProject";
import { clearMebelDraft, readKeptCopies, readMebelDrafts, type MebelDraft } from "./projectDraft";
import { saveUnderWay } from "./savesUnderWay";

/** Whether the server's copy was changed by someone else since the draft's edits: it is newer than the one
 *  they were made on, and not the same page's own work. */
export const changedSince = (draft: MebelDraft, copy: MebelProject): boolean =>
  isNewer(copy.updated_at, draft.baseUpdatedAt) && !isOwnWork(copy, draft.known);

/** The draft equals the server's `copy`, and the server may hold something else all the same, now or later:
 *  the copy is older than the one the edits were made on (from memory, the project could not be read), or
 *  it is that one, with saves before the edits that were never answered (their page may have taken them
 *  over from another). One that still lands would replace a size put back since, and stay. */
export const mayBeReplaced = (d: MebelDraft, copy: MebelProject): boolean =>
  isNewer(d.baseUpdatedAt, copy.updated_at ?? null) || (d.baseUpdatedAt === (copy.updated_at ?? null) && d.known.length > 1);

/** These edits are done with: the page they were left on is not to send them any more either. */
export function dropEdits(d: MebelDraft): void {
  saveUnderWay(d.projectId, d.writer)?.handOver();
  clearMebelDraft(d.userId, d.projectId, d.writer);
}

/**
 * The edits left on this device that a project opened on the server's `copy` goes on from by itself
 * (`goOn`), or offers to restore. Those the server has after all (the answer was lost) go, and with them a
 * copy kept before they were made: the dropped size was typed again since, in another tab.
 */
export function editsLeft(userId: string | null, id: string, copy: MebelProject): { draft: MebelDraft; goOn: boolean } | null {
  // Left a moment ago, its save still on its way: that is what was on the screen.
  const onItsWay = (d: MebelDraft) => saveUnderWay(id, d.writer) !== undefined && !changedSince(d, copy);
  const [draft] = readMebelDrafts(userId, id).filter((d, i) => {
    if (!sameProject(d, copy) || onItsWay(d) || (i === 0 && mayBeReplaced(d, copy))) return true;
    [d, ...readKeptCopies(userId, id).filter((k) => k.editedAt < d.editedAt)].forEach(dropEdits);
    return false;
  });
  return draft ? { draft, goOn: onItsWay(draft) || sameProject(draft, copy) } : null;
}
