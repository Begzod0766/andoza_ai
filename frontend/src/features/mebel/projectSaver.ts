import { getMebelProject, MebelChangedError, saveMebelProject, type MebelProject } from "@/lib/api";
import { ApiError, isSentAway } from "@/lib/api/client";
import { inTime, timeLimit, type TimeLimit } from "@/lib/timeLimit";
import type { FurnitureProject } from "@/features/mebel/engine";
import { dropEdits } from "./leftEdits";
import { fingerprint, isNewer, isOwnWork, openProject, sameProject, savedName } from "./openProject";
import { clearMebelDraft, readKeptCopies, readMebelDraft, readMebelDrafts, writeMebelDraft, type MebelDraft } from "./projectDraft";
import { saveBegan, saveUnderWay } from "./savesUnderWay";

/** A save goes this long after the last edit. */
export const SAVE_DELAY_MS = 1000;
/** The waits before a failed save is tried again; the last one repeats. */
export const RETRY_DELAYS_MS = [2000, 5000, 15_000, 30_000, 60_000];
/** A save with no answer by then counts as failed, or one lost request would hold back all the next. */
export const SAVE_TIMEOUT_MS = 30_000;
/** The same for asking the server which version it holds: someone is waiting for the answer. */
const CHECK_TIMEOUT_MS = 10_000;
/** How long that answer is good for: enough to choose from a menu. */
const CHECK_HOLDS_MS = 15_000;
/** Saves in a row refused for a version that moved with nothing changed, before it counts as a failure. */
const MAX_REBASES = 3;
/** How many edits sent without an answer are remembered. */
const MAX_UNANSWERED = 20;

/**
 * - `invalid`: the newest edit does not validate, so it is only kept on this device;
 * - `error` / `offline`: a save failed and is tried again by itself;
 * - `refused`: the server will not take this edit, the next one may pass;
 * - `gone`: the project was deleted;
 * - `conflict`: saved elsewhere since it was opened here, the person has to choose.
 */
export type SaveState = "saved" | "saving" | "invalid" | "error" | "offline" | "refused" | "gone" | "conflict";

export interface ProjectSaver {
  /** The project as edited. One that does not validate is kept on this device, not sent. */
  edit(project: FurnitureProject, valid: boolean): void;
  /** Saves what waits now; true once the server holds the project as shown. */
  saveNow(): Promise<boolean>;
  state(): SaveState;
  subscribe(listener: () => void): () => void;
  /** The other device's copy, while the person has to choose. */
  conflict(): MebelProject | null;
  /** Their answer: save mine over it, or drop mine and get the other copy. */
  keepMine(): void;
  takeTheirs(): MebelProject | null;
  /** Whether the person has edits the server does not hold: without them a conflict is only that this
   *  page is older. */
  edited(): boolean;
  /** The server is known to hold `copy`: this project after "Kesildi", after a page left earlier
   *  saved, or read at last. True when it is newer than this page and no edit is waiting here: the
   *  page is to show it. */
  noteCopy(copy: MebelProject): boolean;
  /** The server said the project is no longer there. */
  noteGone(): void;
  /** Asks the server whether someone else saved since. False, with the conflict on, when they did;
   *  throws when the server does not answer. A save on its way is waited for first: the question is
   *  never open during one, or its answer could undo the person's. */
  isCurrent(): Promise<boolean>;
  /** isCurrent (or a save) said yes a moment ago. */
  checkedLately(): boolean;
  /** The `updated_at` of the server's copy this page goes by. */
  version(): string | null;
  /** Leaving now would leave edits the server does not have, and no save of them is on its way. With
   *  `closing` (the tab, not this page) an edit behind a save on its way counts too: it would go only
   *  after that one, from a page that is no longer there. */
  atRisk(closing?: boolean): boolean;
  /** Whether the unsaved edits are kept on this device. */
  keptOnDevice(): boolean;
  /** The edits of an earlier page's draft are this page's now: it goes once they are kept here, or
   *  saved. */
  takeOver(draft: MebelDraft): void;
  /** The person dropped the edits of an earlier page's draft: the copy shown stays. A save of them that
   *  may still land, or has with its answer lost, would bring them back, so that copy is saved again. It
   *  is no edit of theirs: nothing is asked about it (`onTheirs`). It is on this device until then, for
   *  the page opened next. */
  drop(draft: MebelDraft): void;
  /** That page, with what a page left before it was done (or closed) kept: it is seen to from here, and
   *  that one sends no more. The copy to show, when the server has the dropped edits, or this page an
   *  older copy from memory. */
  keepOn(): { name: string; data: FurnitureProject } | null;
  /** The page opened / went away. Going away saves what waits; nothing is retried after that. */
  start(): void;
  stop(): void;
}

type Held = Pick<MebelProject, "name" | "data" | "cut_at">;
type Problem = "error" | "offline" | "refused" | "gone" | null;

/** What a failed save means: worth trying again (no answer, the server down or busy), or not. */
function problemOf(e: unknown): Problem {
  if (e instanceof ApiError) {
    if (e.status === 404) return "gone";
    if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) return "refused";
  }
  return typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "error";
}

/**
 * Saves one open /mebel project: a second after the last edit, one save at a time, each naming the
 * version it was made on, so a save never lands over a newer one, from here or from another device
 * (409). A failed save is tried again until it lands. Every edit is also kept on this device
 * (projectDraft) until the server has it.
 */
export function createProjectSaver({ id, userId, copy, onSaved, onTheirs, onLeftUnsaved, signedIn = () => true }: {
  id: string;
  userId: string | null;
  /** The server's copy the editor opened. */
  copy: MebelProject;
  /** A save landed: the server's answer, and what was sent. Or, with nothing sent, the server's copy
   *  was read and is newer with nothing changed in it: "Kesildi" on another device. */
  onSaved(saved: MebelProject | undefined, sent?: FurnitureProject): void;
  /** The page is gone and its last save failed. */
  onLeftUnsaved?(): void;
  /** Whether `userId` is still the account signed in, with no sign-out since. */
  signedIn?(): boolean;
  /** Someone else saved since, and there is no edit here to ask about: for noteCopy. */
  onTheirs?(theirs: MebelProject): void;
}): ProjectSaver {
  const writer = Math.random().toString(36).slice(2);
  const listeners = new Set<() => void>();
  /** The version and content the server is known to hold, and its "Kesildi" mark. */
  let version = copy.updated_at ?? null;
  let held: Held = copy;
  let heldMark = "";
  let cutAt = copy.cut_at ?? null;
  const hold = (v: string | null | undefined, content: Held) => {
    version = v ?? version;
    held = content;
    heldMark = "";
    if (content.cut_at !== undefined) cutAt = content.cut_at;
    inDoubt = null;
  };
  /** The newest edit, until the server has it. */
  let shown: { project: FurnitureProject; valid: boolean } | null = null;
  let editedAt = 0;
  /** The newest edit that can be sent; with none `shown`, the copy on screen, to be saved again (drop). */
  let waiting: FurnitureProject | null = null;
  /** That copy is to go over the dropped edits, which the server turned out to have. */
  let behind = false;
  /** The marks of edits dropped on a page opened from memory, and the version they were made on, newer than
   *  this page's: whether a save of them landed, or still may, is known once the project is read. */
  let inDoubt: { on: string | null; sent: string[] } | null = null;
  /** The copy kept when edits were dropped (MebelDraft.kept), until a save lands or another copy is shown. */
  let again: { copy: FurnitureProject; on: string | null; sent: string[] } | null = null;
  /** Edits sent without an answer, by fingerprint: any of them may be what the server holds. */
  let unanswered: string[] = [];
  /** The one being sent. */
  let flying: string | null = null;
  let sending: Promise<void> | null = null;
  /** What the server had in place of the copy kept (rebase), to be shown. */
  let instead: MebelProject | null = null;
  let theirs: MebelProject | null = null;
  let problem: Problem = null;
  let failures = 0;
  let rebases = 0;
  let signedOut = false;
  let checkedAt = 0;
  /** The newest edit was written to this page's draft. */
  let kept = false;
  /** The draft the edits were restored from. */
  let restoredFrom: string | null = null;
  let open = false;
  let left = false;
  /** The page went away with the failure on show: the person knows. */
  let leftKnowing = false;
  /** The tab is closed or in the background: it may be stopped at any moment. */
  let away = false;
  /** Another page goes on from this one's edits: what still waits here is not sent. */
  let handedOver = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const state = (): SaveState => {
    if (theirs) return "conflict";
    if (problem === "gone") return "gone";
    if (!shown && !behind) return "saved";
    if (shown && !shown.valid) return "invalid";
    return problem ?? "saving";
  };
  let told: SaveState = "saved";
  const tell = () => {
    if (state() === told) return;
    told = state();
    listeners.forEach((l) => l());
  };
  const unschedule = () => { if (timer !== null) clearTimeout(timer); timer = null; };
  const schedule = (ms: number) => {
    unschedule();
    timer = setTimeout(() => { timer = null; void send(); }, ms);
  };
  const stuck = () => theirs !== null || problem === "gone";
  const gone = () => { problem = "gone"; tell(); };
  /** What the server may hold without anyone else having saved (isOwnWork). */
  const known = () => [heldMark ||= fingerprint(held), ...unanswered, ...(flying ? [flying] : [])];
  const isOurs = (latest: MebelProject) => isOwnWork(latest, known());
  const isHeld = (latest: MebelProject) => fingerprint(latest) === known()[0];

  /** The copy kept (`again`), as it goes to the server and to this device. */
  const keptCopy = ({ copy }: { copy: FurnitureProject }) => ({ name: copy.name, data: copy });
  /** Marked as cut since, with other sizes than on the screen: a copy kept does not go over that. */
  const cutSince = (latest: MebelProject) => !!latest.cut_at && latest.cut_at !== cutAt
    && !(again ? sameProject(latest, keptCopy(again)) : isHeld(latest));
  /** No record on the device names that dropped edit any more, though this page wrote one. */
  const isForgotten = (mark: string) => kept && !readMebelDraft(userId, id, writer)
    && !readKeptCopies(userId, id).some((d) => d.known.slice(1).includes(mark));
  /** Nor over the dropped size typed again since in another tab: its draft is newer than the drop, or its save
   *  has taken the copy kept off this device. (A tab opened since takes it over as well, but the size is among
   *  the dropped ones in its own.) */
  const typedSince = (latest: MebelProject) => again !== null && kept && (isForgotten(fingerprint(latest))
    || readMebelDrafts(userId, id).some((d) => d.editedAt > editedAt && sameProject(d, latest)));
  /** The copy kept is to go over the version this page knows of, where the dropped size was typed again: that
   *  save would not be refused, so the project is read first. */
  const isTaken = () => behind && !shown && (again?.sent.every(isForgotten) ?? false);
  const notOver = (latest: MebelProject) => cutSince(latest) || typedSince(latest);

  const keepDraft = () => {
    const data = shown?.project ?? again?.copy;
    if (!data || !userId) return;
    // After the page is gone a draft is only brought up to date: a sign-out may have removed it.
    if (left && !readMebelDraft(userId, id, writer)) return;
    kept = writeMebelDraft({
      userId, projectId: id, name: data.name, data, baseUpdatedAt: version, editedAt, writer,
      ...(shown || !again ? { known: known() } : { known: [fingerprint(keptCopy(again)), ...again.sent], kept: { on: again.on, cutAt } }),
    });
    if (kept) forgetRestored();
  };
  const forgetRestored = () => {
    if (restoredFrom) clearMebelDraft(userId, id, restoredFrom);
    restoredFrom = null;
  };
  const dropDraft = () => { kept = false; again = null; clearMebelDraft(userId, id, writer); forgetRestored(); };
  /** Another copy is on the screen: the one kept is done with. */
  const forgetKept = () => { if (again) dropDraft(); };

  /** The server holds `content` at `v`; an edit made since still waits. */
  function landed(v: string | null | undefined, content: Held, sent: FurnitureProject) {
    hold(v, content);
    unanswered = [];
    flying = null;
    problem = null;
    failures = 0;
    rebases = 0;
    behind = false;
    checkedAt = Date.now();
    // A copy kept, here or by an earlier page, has nothing to go over any more: what was dropped is older.
    // (Not when this very save is of the dropped edits, from the page they were made on. Another tab does not
    // know that they were dropped here, but its last edit is older than that.)
    if (!handedOver) readKeptCopies(userId, id).filter((d) => d.editedAt <= editedAt).forEach((d) => clearMebelDraft(userId, id, d.writer));
    if (shown && shown.project !== sent) keepDraft();
    else { shown = null; dropDraft(); }
  }

  /** Refused with 409. The other save may be this page's own (its answer was lost), or have changed
   *  nothing but the version ("Kesildi"); anything else is for the person to decide, if they have an edit
   *  here. Returned if they have none. */
  async function rebase(sent: FurnitureProject, limit: TimeLimit): Promise<MebelProject | null> {
    const latest = await limit.within(getMebelProject(id, { signal: limit.signal }));
    if (sameProject(latest, { name: sent.name, data: sent })) {
      if (waiting === sent) waiting = null;
      landed(latest.updated_at, latest, sent);
      onSaved(latest, sent);
    } else if (isOurs(latest) && (shown || handedOver || !(left || notOver(latest)))) {
      hold(latest.updated_at, latest);
      unanswered = [];
      problem = null;
      behind = !shown;
      // Not for ever without a pause; after it, from this version again.
      if (++rebases > MAX_REBASES) { rebases = 0; throw new Error("The project's version keeps moving"); }
    } else if (!shown && !handedOver) {
      // Also the dropped edits, on a page left (they may be typed again by now: the next page sees to them),
      // cut since, or typed again in another tab.
      waiting = null;
      return latest;
    } else {
      theirs = latest;
      keepDraft();
    }
    return null;
  }

  /** The page is gone, and a sign-out since then took its edits, as the person agreed: nothing more is
   *  sent for them. With no session it would only load the sign-in form anew, over what is typed there.
   *  The draft gone says nothing: the project opened again removes one the server has. */
  const dropped = () => !open && !signedIn();

  /** After a save: the edit still waiting goes next, soon or after the pause a failure asks for. */
  function goOn(sent: FurnitureProject) {
    if (handedOver) return;
    if (dropped()) { waiting = null; shown = null; }
    if (waiting && !stuck()) {
      const newer = waiting !== sent;
      if (problem === "refused" && newer) problem = null;
      if (!problem && (!open || away || !newer)) { void send(away); return; }
      if (open && !problem) { schedule(SAVE_DELAY_MS); return; }
      if (open && problem !== "refused") schedule(RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length) - 1]);
    }
    if (!open && shown && !leftKnowing) onLeftUnsaved?.();
  }

  /** What an earlier page sent without an answer may be what the server holds, or land yet: not if the
   *  server has another version than the one it names. The draft is read again: that page may have sent
   *  more since it was offered. */
  function hearOf(draft: MebelDraft): MebelDraft {
    const now = readMebelDraft(userId, id, draft.writer) ?? draft;
    if (now.baseUpdatedAt === version) unanswered = [...new Set([...unanswered, ...now.known.slice(1)])];
    return now;
  }

  /** The copy on screen is to stay, over any save of the dropped edits (`sent`, made on version `on`): it is
   *  saved once more, as soon as it is known what the server has. It is no edit (drop). */
  function keepCopy(content: Held, on: string | null, sent: string[]) {
    const before = again?.sent.filter((m) => !isForgotten(m)) ?? []; // not one typed again since (typedSince)
    again = { copy: openProject(content.name, content.data), on, sent: [...new Set([...before, ...sent])] };
    keepDraft(); // also with a save on its way, which knows of less
    if (isNewer(on, version)) { inDoubt = { on, sent: again.sent }; return; }
    unanswered = again.sent;
    waiting = again.copy;
    void send();
  }

  function send(keepalive = false): Promise<void> {
    if (sending) return sending;
    if (!waiting || stuck() || handedOver) return Promise.resolve();
    unschedule();
    const sent = waiting;
    waiting = null;
    flying = fingerprint({ name: sent.name, data: sent });
    // With what is on its way, should this page not live to hear of it. One removed since the edit
    // stays removed: that was a sign-out in another tab, and this one may be closing for it.
    if (!kept || readMebelDraft(userId, id, writer)) keepDraft();
    const limit = timeLimit(SAVE_TIMEOUT_MS);
    instead = null;
    const run = (async () => {
      try {
        if (isTaken()) { flying = null; instead = await rebase(sent, limit); return; }
        const saved = await limit.within(
          saveMebelProject(id, savedName(sent.name), sent, { expectedUpdatedAt: version, keepalive, signal: limit.signal }));
        landed(saved?.updated_at, { name: sent.name, data: sent }, sent);
        onSaved(saved, sent);
      } catch (e) {
        waiting ??= sent;
        try {
          if (!(e instanceof MebelChangedError) || dropped()) throw e;
          flying = null; // refused: it did not land
          instead = await rebase(sent, limit);
        } catch (why) {
          problem = problemOf(why);
          signedOut = why instanceof Error && why.message === "Unauthorized"; // apiClient opens /login
          // No answer, or the gateway's: the save may have landed all the same.
          const mark = flying;
          if (mark && (problem === "error" || problem === "offline")) unanswered = [...unanswered.filter((m) => m !== mark), mark].slice(-MAX_UNANSWERED);
          failures += 1;
        }
      } finally {
        flying = null;
        limit.clear();
      }
    })().finally(() => {
      sending = null;
      if (instead && open) onTheirs?.(instead); // a page left does not show it: it stays on its older copy
      goOn(sent);
      tell();
    });
    sending = run;
    saveBegan({
      projectId: id,
      writer,
      done: run,
      handOver() { handedOver = true; shown = null; },
    });
    tell();
    return run;
  }

  async function saveNow(): Promise<boolean> {
    let tried = false;
    for (;;) {
      if (sending) { await sending; tried = true; continue; }
      if (!waiting || stuck()) return state() === "saved";
      if (handedOver || (tried && problem)) return false;
      problem = null;
      tried = true;
      await send();
    }
  }

  const onOnline = () => { if (problem === "error" || problem === "offline") void send(); };
  const sendUnlessRefused = (keepalive = false) => { if (problem !== "refused") void send(keepalive); };
  const onPageHide = () => { away = true; sendUnlessRefused(true); };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") { onPageHide(); return; }
    away = false;
    onOnline();
  };

  return {
    edit(project, valid) {
      shown = { project, valid };
      editedAt = Date.now();
      keepDraft();
      if (valid) {
        waiting = project;
        if (problem === "refused") problem = null;
        if (!stuck() && !sending) schedule(SAVE_DELAY_MS);
      }
      tell();
    },
    saveNow,
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    conflict: () => theirs,
    edited: () => shown !== null,
    keepMine() {
      if (!theirs) return;
      if (!shown) { // nothing was edited here: the copy to keep is the one the page shows
        waiting ??= openProject(held.name, held.data);
        shown = { project: waiting, valid: true };
      }
      editedAt = Date.now(); // chosen now, after anything dropped in another tab
      hold(theirs.updated_at, theirs);
      theirs = null;
      unanswered = [];
      problem = null;
      keepDraft();
      void send();
      tell();
    },
    takeTheirs() {
      const copyOfTheirs = theirs;
      if (!copyOfTheirs) return null;
      hold(copyOfTheirs.updated_at, copyOfTheirs);
      theirs = null;
      shown = null;
      waiting = null;
      behind = false;
      unanswered = [];
      problem = null;
      dropDraft();
      tell();
      return copyOfTheirs;
    },
    noteCopy(next) {
      if (!next.data || !(isNewer(next.updated_at, version) || next === instead)) return false;
      if (inDoubt && !shown && !sending && !stuck()) {
        const { on, sent } = inDoubt;
        if (sent.includes(fingerprint(next)) && !notOver(next)) { // landed: the copy shown goes over them, and over nothing else
          version = next.updated_at ?? version;
          inDoubt = null;
          behind = true;
          keepCopy(held, on, sent);
          tell();
          return false;
        }
        hold(next.updated_at, next);
        if (sent.length > 0 && next.updated_at === on) keepCopy(next, on, sent); // it may land yet
        else forgetKept();
        return true;
      }
      const ours = isOurs(next);
      const spared = notOver(next);
      if (!shown && !sending && !stuck() && (spared || !(isHeld(next) || (waiting && ours)))) {
        hold(next.updated_at, next);
        // the copy that was to be saved again is not on the screen any more
        waiting = null;
        behind = false;
        unanswered = [];
        problem = null;
        unschedule();
        forgetKept();
        return true;
      }
      // Someone else's, with edits here too: the version stays, so that the next save is refused. (And the
      // one on its way will be, over a job cut at the dropped edits.)
      if (ours && !spared) {
        behind ||= !shown && !isHeld(next);
        hold(next.updated_at, next);
        unanswered = []; // they name an older version: none of them can land any more
      }
      return false;
    },
    noteGone: gone,
    async isCurrent() {
      let latest: MebelProject;
      try {
        latest = await inTime(CHECK_TIMEOUT_MS, (signal) => getMebelProject(id, { signal }));
      } catch (e) {
        if (problemOf(e) !== "gone") throw e;
        gone();
        return false;
      }
      while (sending) await sending;
      if (stuck()) return false;
      if (isNewer(latest.updated_at, version)) {
        if (!isOurs(latest)) {
          theirs = latest;
          keepDraft();
          tell();
          return false;
        }
        if (sameProject(latest, held)) {
          hold(latest.updated_at, latest);
          onSaved(latest);
        }
      }
      checkedAt = Date.now();
      return true;
    },
    checkedLately: () => Date.now() - checkedAt < CHECK_HOLDS_MS,
    version: () => version,
    // A page sent away (the session ran out, or was ended in another tab) has nothing to ask. A conflict
    // on a page with no edits has nothing to lose either.
    atRisk: (closing = false) => !signedOut && !isSentAway() && shown !== null
      && (!["saving", "gone"].includes(state()) || (closing && sending !== null && waiting !== null)),
    // Looked up, not remembered: a sign-out or another tab may have removed it.
    keptOnDevice: () => kept && readMebelDraft(userId, id, writer) !== null,
    takeOver(draft) {
      restoredFrom = draft.writer;
      const { baseUpdatedAt, known: [mark = "", ...sent] } = hearOf(draft);
      if (isNewer(baseUpdatedAt, version)) {
        // This page opened from memory, on an older copy than theirs: it goes by theirs, known by its mark.
        version = baseUpdatedAt;
        heldMark = mark;
        unanswered = sent;
      }
      saveUnderWay(id, draft.writer)?.handOver();
    },
    drop(draft) {
      const { baseUpdatedAt: on, known: [, ...sent] } = hearOf(draft);
      dropEdits(draft);
      if (isNewer(version, on) || shown || stuck()) return; // (none of an older version can land any more)
      editedAt = Date.now();
      if (sent.length > 0) keepCopy(held, on, sent);
      else if (isNewer(on, version)) inDoubt = { on, sent: again?.sent ?? [] };
      tell();
    },
    keepOn() {
      const all = readKeptCopies(userId, id);
      all.forEach(dropEdits);
      const [last] = all;
      if (!last?.kept) return null;
      const { baseUpdatedAt, kept: { on, cutAt: cutThen } } = last;
      // All that was dropped on that version, in another tab too: its record went with this one.
      const sent = all.filter((d) => d.kept?.on === on).flatMap((d) => d.known.slice(1));
      const older = isNewer(baseUpdatedAt, version); // opened from memory
      const back = sent.includes(fingerprint(held)) && (!cutAt || cutAt === cutThen);
      if (!older && !back && isNewer(version, on)) return null; // someone else's work, or saved since
      if (older || back) hold(older ? baseUpdatedAt : version, { ...last, cut_at: older ? cutThen : cutAt });
      behind = !older && back;
      editedAt = last.editedAt; // when they were dropped
      keepCopy(held, on, sent);
      tell();
      return older || back ? last : null;
    },
    start() {
      if (open) return;
      open = true;
      left = false;
      leftKnowing = false;
      away = false;
      window.addEventListener("online", onOnline);
      window.addEventListener("pagehide", onPageHide);
      document.addEventListener("visibilitychange", onVisibility);
    },
    stop() {
      if (!open) return;
      open = false;
      left = true;
      leftKnowing = !["saved", "saving"].includes(state());
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      unschedule();
      sendUnlessRefused();
    },
  };
}
