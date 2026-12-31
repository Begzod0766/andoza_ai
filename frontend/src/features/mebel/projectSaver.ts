import { getMebelProject, MebelChangedError, saveMebelProject, type MebelProject } from "@/lib/api";
import { ApiError, openingSignIn } from "@/lib/api/client";
import type { FurnitureProject } from "@/features/mebel/engine";
import { sameProject, savedName } from "./openProject";
import { clearMebelDraft, readMebelDraft, writeMebelDraft } from "./projectDraft";

/** A save goes this long after the last edit. */
export const SAVE_DELAY_MS = 1000;
/** The waits before a failed save is tried again; the last one repeats. */
export const RETRY_DELAYS_MS = [2000, 5000, 15_000, 30_000, 60_000];
/** A save with no answer by then counts as failed, or one lost request would hold back all the next. */
export const SAVE_TIMEOUT_MS = 30_000;
/** How long a project opened again waits for its own save still on the way. */
const SETTLE_TIMEOUT_MS = 5000;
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
  /** The server gave the project a new version without an edit ("Kesildi"). */
  noteVersion(copy: MebelProject): void;
  /** Leaving now would leave edits the server does not have, and no save of them is on its way. */
  atRisk(): boolean;
  /** Whether the unsaved edits are kept on this device. */
  keptOnDevice(): boolean;
  /** The edits of an earlier page's draft (`writer`) are this page's now: it goes once they are kept
   *  here, or saved. */
  takeOver(writer: string): void;
  /** The page opened / went away. Going away saves what waits; nothing is retried after that. */
  start(): void;
  stop(): void;
}

/** Saves on their way, by project: a project opened again waits for its own (saveSettled). */
const onTheirWay = new Map<string, Promise<unknown>>();

/** Resolves once no save of the project is on its way, or it has taken too long. */
export async function saveSettled(id: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(true), SETTLE_TIMEOUT_MS); });
  for (let save = onTheirWay.get(id); save; save = onTheirWay.get(id)) {
    if (await Promise.race([save.then(() => false), tooLong])) break;
  }
  clearTimeout(timer);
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
export function createProjectSaver({ id, userId, copy, onSaved, onLeftUnsaved }: {
  id: string;
  userId: string | null;
  /** The server's copy the editor opened. */
  copy: MebelProject;
  /** A save landed: the server's answer, and what was sent. */
  onSaved(saved: MebelProject | undefined, sent: FurnitureProject): void;
  /** The page is gone and its last save failed. */
  onLeftUnsaved?(): void;
}): ProjectSaver {
  const writer = Math.random().toString(36).slice(2);
  const listeners = new Set<() => void>();
  /** The version and content the server is known to hold. */
  let version = copy.updated_at ?? null;
  let held: { name: string; data: FurnitureProject } = copy;
  /** The newest edit, until the server has it. */
  let shown: { project: FurnitureProject; valid: boolean } | null = null;
  /** The newest edit that can be sent. */
  let waiting: FurnitureProject | null = null;
  /** Edits sent without an answer: any of them may be what the server holds. */
  let unanswered: FurnitureProject[] = [];
  let sending: Promise<void> | null = null;
  let theirs: MebelProject | null = null;
  let problem: Problem = null;
  let failures = 0;
  let rebases = 0;
  let signedOut = false;
  /** The newest edit was written to this page's draft. */
  let kept = false;
  /** The draft the edits were restored from. */
  let restoredFrom: string | null = null;
  let open = false;
  /** The page went away with the failure on show: the person knows. */
  let leftKnowing = false;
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

  const keepDraft = () => {
    if (!shown || !userId) return;
    // After the page is gone a draft is only brought up to date: a sign-out may have removed it.
    if (!open && !readMebelDraft(userId, id, writer)) return;
    kept = writeMebelDraft({
      userId, projectId: id, name: shown.project.name, data: shown.project,
      baseUpdatedAt: version, editedAt: Date.now(), writer,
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
    version = v ?? version;
    held = content;
    unanswered = [];
    problem = null;
    failures = 0;
    rebases = 0;
    if (shown?.project === sent) { shown = null; dropDraft(); } else keepDraft();
  }

  /** Refused with 409. The other save may be this page's own (its answer was lost), or have changed
   *  nothing but the version ("Kesildi"); anything else is for the person to decide. */
  async function rebase(sent: FurnitureProject, signal: AbortSignal): Promise<void> {
    const latest = await getMebelProject(id, { signal });
    if (sameProject(latest, { name: sent.name, data: sent })) {
      if (waiting === sent) waiting = null;
      landed(latest.updated_at, latest, sent);
      onSaved(latest, sent);
    } else if (sameProject(latest, held) || unanswered.some((p) => sameProject(latest, { name: p.name, data: p }))) {
      if (++rebases > MAX_REBASES) throw new Error("The project's version keeps moving");
      version = latest.updated_at ?? version;
      held = latest;
      unanswered = [];
      problem = null;
    } else {
      theirs = latest;
      keepDraft();
    }
  }

  /** After a save: the edit still waiting goes next, soon or after the pause a failure asks for. */
  function goOn(sent: FurnitureProject) {
    if (waiting && !stuck()) {
      const newer = waiting !== sent;
      if (problem === "refused" && newer) problem = null;
      if (!problem && (!open || !newer)) { void send(); return; }
      if (open && !problem) { schedule(SAVE_DELAY_MS); return; }
      if (open && problem !== "refused") schedule(RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length) - 1]);
    }
    if (!open && shown && !leftKnowing) onLeftUnsaved?.();
  }

  function send(keepalive = false): Promise<void> {
    if (sending) return sending;
    if (!waiting || stuck()) return Promise.resolve();
    unschedule();
    const sent = waiting;
    waiting = null;
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), SAVE_TIMEOUT_MS);
    const run = (async () => {
      try {
        const saved = await saveMebelProject(id, savedName(sent.name), sent, { expectedUpdatedAt: version, keepalive, signal: abort.signal });
        landed(saved?.updated_at, { name: sent.name, data: sent }, sent);
        onSaved(saved, sent);
      } catch (e) {
        waiting ??= sent;
        try {
          if (!(e instanceof MebelChangedError)) throw e;
          await rebase(sent, abort.signal);
        } catch (why) {
          problem = problemOf(why);
          signedOut = why instanceof Error && why.message === "Unauthorized"; // apiClient opens /login
          // No answer, or the gateway's: the save may have landed all the same.
          if (problem === "error" || problem === "offline") unanswered = [...unanswered.filter((p) => p !== sent), sent].slice(-MAX_UNANSWERED);
          failures += 1;
        }
      } finally {
        clearTimeout(timeout);
      }
    })().finally(() => {
      sending = null;
      if (onTheirWay.get(id) === run) onTheirWay.delete(id);
      goOn(sent);
      tell();
    });
    sending = run;
    onTheirWay.set(id, run);
    tell();
    return run;
  }

  async function saveNow(): Promise<boolean> {
    let tried = false;
    for (;;) {
      if (sending) { await sending; tried = true; continue; }
      if (!waiting || stuck()) return state() === "saved";
      if (tried && problem) return false;
      problem = null;
      tried = true;
      await send();
    }
  }

  const onOnline = () => { if (problem === "error" || problem === "offline") void send(); };
  const sendUnlessRefused = (keepalive = false) => { if (problem !== "refused") void send(keepalive); };
  const onPageHide = () => sendUnlessRefused(true);
  const onVisibility = () => { if (document.visibilityState === "hidden") onPageHide(); else onOnline(); };

  return {
    edit(project, valid) {
      shown = { project, valid };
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
    keepMine() {
      if (!theirs) return;
      version = theirs.updated_at ?? version;
      held = theirs;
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
      version = copyOfTheirs.updated_at ?? version;
      held = copyOfTheirs;
      theirs = null;
      shown = null;
      waiting = null;
      unanswered = [];
      problem = null;
      dropDraft();
      tell();
      return copyOfTheirs;
    },
    noteVersion(next) {
      // Someone else's edits under the new version: the next save must still be refused.
      if (next.updated_at && next.data && sameProject(next, held)) version = next.updated_at;
    },
    // A session that ran out is on its way to the sign-in page: nothing to ask there.
    atRisk: () => !signedOut && !openingSignIn() && !["saved", "saving", "gone"].includes(state()),
    // Looked up, not remembered: a sign-out or another tab may have removed it.
    keptOnDevice: () => kept && readMebelDraft(userId, id, writer) !== null,
    takeOver(from) { restoredFrom = from; },
    start() {
      if (open) return;
      open = true;
      leftKnowing = false;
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
