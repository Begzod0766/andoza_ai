import type { MebelProject } from "@/lib/api";
import { isOwnWork, sameProject } from "./openProject";
import { clearMebelDraft, readMebelDrafts, type MebelDraft } from "./projectDraft";
import { saveUnderWay } from "./savesUnderWay";

/** Whether the server's copy was changed by someone else since the draft's edits: it is neither the
 *  one they were made on nor the same page's own work. */
export const changedSince = (draft: MebelDraft, copy: MebelProject): boolean =>
  draft.baseUpdatedAt !== (copy.updated_at ?? null) && !isOwnWork(copy, draft.known);

/** These edits are done with: the page they were left on is not to send them any more either. */
export function dropEdits(d: MebelDraft): void {
  saveUnderWay(d.projectId, d.writer)?.handOver();
  clearMebelDraft(d.userId, d.projectId, d.writer);
}

/**
 * The edits left on this device that a project opened on the server's `copy` goes on from by itself
 * (`goOn`), or offers to restore. Those the server has after all (the answer was lost) go.
 */
export function editsLeft(userId: string | null, id: string, copy: MebelProject): { draft: MebelDraft; goOn: boolean } | null {
  // Left a moment ago, its save still on its way: that is what was on the screen.
  const onItsWay = (d: MebelDraft) => saveUnderWay(id, d.writer) !== undefined && !changedSince(d, copy);
  // Of the copy's own version, with saves before it that were never answered (its page may have taken
  // them over from another): one that still lands would replace a size put back since, and stay.
  const mayBeReplaced = (d: MebelDraft) => d.baseUpdatedAt === (copy.updated_at ?? null) && d.known.length > 1;
  const [draft] = readMebelDrafts(userId, id).filter((d, i) => {
    if (!sameProject(d, copy) || onItsWay(d) || (i === 0 && mayBeReplaced(d))) return true;
    dropEdits(d);
    return false;
  });
  return draft ? { draft, goOn: onItsWay(draft) || sameProject(draft, copy) } : null;
}
