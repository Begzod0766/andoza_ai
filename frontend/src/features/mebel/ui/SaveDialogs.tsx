import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useBlocker, type BlockerFunction } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { shortDateTime } from "./ProjectCard";

const stay = () => {};

/**
 * Which copy of the project is kept, asked twice at most: when it was saved elsewhere while open here
 * (`conflict`), and when it opens with edits on this device the server did not confirm (`draft`).
 * Neither closes on Escape or a tap outside: each answer drops one of the copies.
 */
export function CopyDialogs({ conflict, edited, onTheirs, onMine, draft, onRestore, onDiscard }: {
  conflict: boolean;
  /** There are unsaved edits on this side of it; without them the page is only the older copy. */
  edited: boolean;
  onTheirs: () => void;
  onMine: () => void;
  /** `changedSince`: the server's copy is not the one these edits were made on. */
  draft: { editedAt: number; changedSince: boolean } | null;
  onRestore: () => void;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Dialog open={conflict} onOpenChange={stay} hideClose focusSelf className="max-w-sm"
        title={t("mebel.sync.conflict_title")} description={t(edited ? "mebel.sync.conflict_text" : "mebel.sync.conflict_text_unedited")}>
        <div className="flex flex-col gap-2">
          <Button onClick={onTheirs}>{t("mebel.sync.conflict_theirs")}</Button>
          <Button variant="soft" onClick={onMine}>{t("mebel.sync.conflict_mine")}</Button>
        </div>
      </Dialog>
      <Dialog open={!conflict && draft != null} onOpenChange={stay} hideClose focusSelf className="max-w-sm"
        title={t(draft?.changedSince ? "mebel.sync.draft_title_changed" : "mebel.sync.draft_title")}
        description={draft ? t(draft.changedSince ? "mebel.sync.draft_text_changed" : "mebel.sync.draft_text",
          { time: shortDateTime(new Date(draft.editedAt).toISOString()) }) : undefined}>
        {/* The server's copy first when it is the newer one. */}
        <div className="flex flex-col gap-2">
          {draft?.changedSince && <Button onClick={onDiscard}>{t("mebel.sync.draft_discard")}</Button>}
          <Button variant={draft?.changedSince ? "soft" : "primary"} onClick={onRestore}>{t("mebel.sync.draft_restore")}</Button>
          {!draft?.changedSince && <Button variant="soft" onClick={onDiscard}>{t("mebel.sync.draft_discard")}</Button>}
        </div>
      </Dialog>
    </>
  );
}

/**
 * Asks before the person leaves edits the server does not have: the browser's own prompt on closing
 * the tab, a dialog inside the app. Only when saving has failed or cannot go on; a save still on its
 * way finishes by itself. `atRisk` is read at the moment of leaving, with true when it is the tab that
 * closes. Needs a data router.
 */
export function LeaveGuard({ atRisk, kept }: { atRisk: (closing?: boolean) => boolean; kept: () => boolean }) {
  const { t } = useTranslation();
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!atRisk(true)) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [atRisk]);

  const blocker = useBlocker(useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname && atRisk(), [atRisk]));
  const blocked = blocker.state === "blocked";

  return (
    <Dialog open={blocked} onOpenChange={(open) => { if (!open) blocker.reset?.(); }} className="max-w-sm"
      title={t("mebel.sync.leave_title")} description={blocked ? t(kept() ? "mebel.sync.leave_kept" : "mebel.sync.leave_lost") : undefined}>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="soft" size="sm" onClick={() => blocker.reset?.()}>{t("mebel.sync.leave_stay")}</Button>
        <Button variant={kept() ? "primary" : "danger"} size="sm" onClick={() => blocker.proceed?.()}>{t("mebel.sync.leave_go")}</Button>
      </div>
    </Dialog>
  );
}
