/**
 * A hidden tap log for phone QA (#414 3a, 2026-12-01): a tap right after a pipe card's ✕ opened nothing on
 * an iPhone, and could not be made to happen anywhere else. With `?tapdebug=1` in the address the studio
 * notes every pointer, touch and click event, with what the app did with it (the pipe's raycast, a tap kept
 * or dropped and why, a miss, the wall ring, the card's state), and shows them on screen to screenshot or copy.
 *
 * Off unless asked for: without the flag nothing is listened to and `tapNote` returns at its first line.
 * `?tapdebug=0` turns it off again. The flag and the log live in sessionStorage (this tab only), each read
 * and write in a try/catch. No personal data: event types, times, rounded positions, the element's tag,
 * role, aria-label or test id (the app's own labels, never its text), and the app's own ids.
 */

const FLAG_KEY = "andoza.tapdebug";
const LOG_KEY = "andoza.tapdebug.log";
/** Lines kept: the last few seconds of tapping, a screen of them. */
export const TAP_LOG_MAX = 60;

export interface TapEntry { t: number; kind: string; detail: string }

let on: boolean | null = null;
let entries: TapEntry[] = [];
let t0 = 0;
const listeners = new Set<() => void>();

function readFlag(): boolean {
  if (typeof window === "undefined") return false;
  let q: string | null = null;
  try { q = new URLSearchParams(window.location.search).get("tapdebug"); } catch { /* no URL: off */ }
  // The address decides first, so a storage that refuses (Safari private mode) cannot turn it off.
  try {
    if (q === "1") window.sessionStorage.setItem(FLAG_KEY, "1");
    if (q === "0") { window.sessionStorage.removeItem(FLAG_KEY); window.sessionStorage.removeItem(LOG_KEY); }
  } catch { /* the flag lasts this page only */ }
  if (q === "1") return true;
  if (q === "0") return false;
  try { return window.sessionStorage.getItem(FLAG_KEY) === "1"; } catch { return false; }
}

/** Whether the tap log is on for this tab (read once). */
export function tapDebugOn(): boolean {
  if (on === null) {
    on = readFlag();
    if (on) start();
  }
  return on;
}

/** Notes one line, when the log is on. `detail` is the app's own words and ids, nothing the user typed. */
export function tapNote(kind: string, detail = ""): void {
  if (!on) return;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  // A new array each time: the panel reads it as a snapshot (useSyncExternalStore).
  entries = [...entries, { t: Math.round(now - t0), kind, detail }].slice(-TAP_LOG_MAX);
  try { window.sessionStorage.setItem(LOG_KEY, JSON.stringify(entries)); } catch { /* full or blocked: the screen still has it */ }
  listeners.forEach((f) => f());
}

export function tapLog(): readonly TapEntry[] { return entries; }

export function clearTapLog(): void {
  entries = [];
  t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  try { window.sessionStorage.removeItem(LOG_KEY); } catch { /* ignore */ }
  listeners.forEach((f) => f());
}

export function subscribeTapLog(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** The log as plain text, one line per entry: what «Nusxa» copies. */
export function tapLogText(): string {
  return entries.map((e) => `${String(e.t).padStart(6)} ${e.kind}${e.detail ? ` ${e.detail}` : ""}`).join("\n");
}

/** What was under the finger, in the app's own terms: never the element's text. */
export function describeTarget(target: EventTarget | null): string {
  if (!(target instanceof Element)) return "?";
  if (target.tagName === "CANVAS") return "canvas";
  const parts: string[] = [target.tagName.toLowerCase()];
  const labelled = target.closest("[aria-label],[data-testid]");
  const label = labelled?.getAttribute("data-testid") ?? labelled?.getAttribute("aria-label");
  if (label) parts.push(`"${label.slice(0, 24)}"`);
  if (target.closest('[data-tapdebug-zone="pipe-card"]')) parts.push("@pipe-card");
  else if (target.closest('[role="dialog"]')) parts.push("@dialog");
  if (target.closest("[data-tapdebug-panel]")) parts.push("@tapdebug");
  return parts.join(" ");
}

const EVENTS = ["pointerdown", "pointerup", "pointercancel", "click", "touchstart", "touchend", "touchcancel"] as const;

function start(): void {
  t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(LOG_KEY) ?? "[]");
    if (Array.isArray(saved)) entries = saved.slice(-TAP_LOG_MAX);
  } catch { entries = []; }
  if (entries.length > 0) entries = [...entries, { t: 0, kind: "--", detail: "page (re)loaded; times start again" }];
  for (const type of EVENTS) {
    window.addEventListener(type, (e) => {
      const p = e as PointerEvent;
      const touch = (e as TouchEvent).changedTouches?.[0];
      const x = Math.round(p.clientX ?? touch?.clientX ?? 0);
      const y = Math.round(p.clientY ?? touch?.clientY ?? 0);
      const id = "pointerId" in p ? ` #${p.pointerId}${p.pointerType ? `/${p.pointerType}` : ""}` : "";
      tapNote(type, `${describeTarget(e.target)}${id} @${x},${y}`);
    }, { capture: true, passive: true });
  }
}

/** Tests only: forget the flag and the log. */
export function resetTapDebugForTests(): void {
  on = null;
  entries = [];
  listeners.clear();
}
