/**
 * The saves of /mebel projects on their way, whichever page began them: the same project opened again
 * waits for its last page's save, as do a copy of it and a sign-out. Apart from projectSaver, which
 * brings the whole engine along, because every page can sign out. A room's saves are here too (lib/api/rooms,
 * lib/autosave), for the sign-out and for the studio, where the same room may be opened again meanwhile.
 */
export interface SaveUnderWay {
  projectId: string;
  /** The page it came from (MebelDraft.writer). */
  writer: string;
  done: Promise<unknown>;
  /** Another page goes on from this one's edits: nothing more is to be sent from here. */
  handOver(): void;
}

const underWay = new Set<SaveUnderWay>();

/** How long a project opened again waits for its own save still on the way. */
const SETTLE_TIMEOUT_MS = 5000;

export function saveBegan(save: SaveUnderWay): void {
  underWay.add(save);
  const ended = () => { underWay.delete(save); };
  save.done.then(ended, ended);
}

export const saveUnderWay = (projectId: string, writer: string): SaveUnderWay | undefined =>
  [...underWay].find((s) => s.projectId === projectId && s.writer === writer);

/** Resolves once no save of the project (of any, with null) is on its way, or it has taken too long. */
export async function saveSettled(projectId: string | null, timeoutMs = SETTLE_TIMEOUT_MS): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(true), timeoutMs); });
  const left = () => [...underWay].filter((s) => projectId === null || s.projectId === projectId);
  for (let saves = left(); saves.length > 0; saves = left()) {
    if (await Promise.race([Promise.allSettled(saves.map((s) => s.done)).then(() => false), tooLong])) break;
  }
  clearTimeout(timer);
}
