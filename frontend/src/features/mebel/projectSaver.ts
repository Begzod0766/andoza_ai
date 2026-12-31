import { getMebelProject, MebelChangedError, saveMebelProject, type MebelProject } from "@/lib/api";
import { ApiError, openingSignIn } from "@/lib/api/client";
import { inTime, timeLimit, type TimeLimit } from "@/lib/timeLimit";
import type { FurnitureProject } from "@/features/mebel/engine";
import { dropEdits } from "./leftEdits";
import { fingerprint, isOwnWork, openProject, sameProject, savedName } from "./openProject";
import { clearMebelDraft, readMebelDraft, writeMebelDraft, type MebelDraft } from "./projectDraft";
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
   *  may still land, or has with its answer lost, would bring them back, so that copy is saved again. */
  drop(draft: MebelDraft): void;
  /** The page opened / went away. Going away saves what waits; nothing is retried after that. */
  start(): void;
  stop(): void;
}

/** Whether stamp `a` is later than `b`. Read as dates first: the server leaves out a zero fraction. */
export function isNewer(a: string | null | undefined, b: string | null): boolean {
  if (!a) return false;
  if (!b) return true;
  const by = Date.parse(a) - Date.parse(b);
  return by > 0 || (by === 0 && a > b);
}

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
export function createProjectSaver({ id, userId, copy, onSaved, onLeftUnsaved, signedIn = () => true }: {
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
}): ProjectSaver {
  const writer = Math.random().toString(36).slice(2);
  const listeners = new Set<() => void>();
  /** The version and content the server is known to hold. */
  let version = copy.updated_at ?? null;
  let held: { name: string; data: FurnitureProject } = copy;
  let heldMark = "";
  const hold = (v: string | null | undefined, content: { name: string; data: FurnitureProject }) => {
    version = v ?? version;
    held = content;
    heldMark = "";
  };
  /** The newest edit, until the server has it. */
  let shown: { project: FurnitureProject; valid: boolean } | null = null;
  let editedAt = 0;
  /** The newest edit that can be sent. */
  let waiting: FurnitureProject | null = null;
  /** Edits sent without an answer, by fingerprint: any of them may be what the server holds. */
  let unanswered: string[] = [];
  /** The one being sent. */
  let flying: string | null = null;
  let sending: Promise<void> | null = null;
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
    if (shown && !shown.valid) return "invalid";
    return problem ?? (shown || sending ? "saving" : "saved");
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

  const keepDraft = () => {
    if (!shown || !userId) return;
    // After the page is gone a draft is only brought up to date: a sign-out may have removed it.
    if (!open && !readMebelDraft(userId, id, writer)) return;
    kept = writeMebelDraft({
      userId, projectId: id, name: shown.project.name, data: shown.project, baseUpdatedAt: version,
      known: known(), editedAt, writer,
    });
    if (kept) forgetRestored();
  };
  const forgetRestored = () => {
    if (restoredFrom) clearMebelDraft(userId, id, restoredFrom);
    restoredFrom = null;
  };
  const dropDraft = () => { kept = false; clearMebelDraft(userId, id, writer); forgetRestored(); };

  /** The server holds `content` at `v`; an edit made since still waits. */
  function landed(v: string | null | undefined, content: { name: string; data: FurnitureProject }, sent: FurnitureProject) {
    hold(v, content);
    unanswered = [];
    flying = null;
    problem = null;
    failures = 0;
    rebases = 0;
    checkedAt = Date.now();
    if (shown?.project === sent) { shown = null; dropDraft(); } else keepDraft();
  }

  /** Refused with 409. The other save may be this page's own (its answer was lost), or have changed
   *  nothing but the version ("Kesildi"); anything else is for the person to decide. */
  async function rebase(sent: FurnitureProject, limit: TimeLimit): Promise<void> {
    const latest = await limit.within(getMebelProject(id, { signal: limit.signal }));
    if (sameProject(latest, { name: sent.name, data: sent })) {
      if (waiting === sent) waiting = null;
      landed(latest.updated_at, latest, sent);
      onSaved(latest, sent);
    } else if (isOurs(latest)) {
      hold(latest.updated_at, latest);
      unanswered = [];
      problem = null;
      // Not for ever without a pause; after it, from this version again.
      if (++rebases > MAX_REBASES) { rebases = 0; throw new Error("The project's version keeps moving"); }
    } else {
      theirs = latest;
      keepDraft();
    }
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
  function hearOf(draft: MebelDraft) {
    const now = readMebelDraft(userId, id, draft.writer) ?? draft;
    if (now.baseUpdatedAt === version) unanswered = now.known.slice(1);
  }

  /** The copy the page goes by, as an edit: the person chose it. */
  function editHeld() {
    waiting = openProject(held.name, held.data);
    shown = { project: waiting, valid: true };
    editedAt = Date.now();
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
    const run = (async () => {
      try {
        const saved = await limit.within(
          saveMebelProject(id, savedName(sent.name), sent, { expectedUpdatedAt: version, keepalive, signal: limit.signal }));
        landed(saved?.updated_at, { name: sent.name, data: sent }, sent);
        onSaved(saved, sent);
      } catch (e) {
        waiting ??= sent;
        try {
          if (!(e instanceof MebelChangedError) || dropped()) throw e;
          flying = null; // refused: it did not land
          await rebase(sent, limit);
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
      if (!shown) editHeld(); // nothing was edited here: the copy to keep is the one the page shows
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
      unanswered = [];
      problem = null;
      dropDraft();
      tell();
      return copyOfTheirs;
    },
    noteCopy(next) {
      if (!next.data || !isNewer(next.updated_at, version)) return false;
      if (state() === "saved" && !sameProject(next, held)) {
        hold(next.updated_at, next);
        return true;
      }
      // Someone else's, with edits here too: the version stays, so that the next save is refused.
      if (isOurs(next)) {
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
    // A session that ran out is on its way to the sign-in page: nothing to ask there. A conflict on a
    // page with no edits has nothing to lose either.
    atRisk: (closing = false) => !signedOut && !openingSignIn() && shown !== null
      && (!["saving", "gone"].includes(state()) || (closing && sending !== null && waiting !== null)),
    // Looked up, not remembered: a sign-out or another tab may have removed it.
    keptOnDevice: () => kept && readMebelDraft(userId, id, writer) !== null,
    takeOver(draft) {
      restoredFrom = draft.writer;
      hearOf(draft);
      saveUnderWay(id, draft.writer)?.handOver();
    },
    drop(draft) {
      hearOf(draft);
      dropEdits(draft);
      if (unanswered.length === 0 || shown || stuck()) return;
      editHeld();
      keepDraft();
      void send();
      tell();
    },
    start() {
      if (open) return;
      open = true;
      leftKnowing = false;
      away = false;
      window.addEventListener("online", onOnline);
      window.addEventListener("pagehide", onPageHide);
      document.addEventListener("visibilitychange", onVisibility);
    },
    stop() {
      if (!open) return;
      open = false;
      leftKnowing = !["saved", "saving"].includes(state());
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      unschedule();
      sendUnlessRefused();
    },
  };
}
