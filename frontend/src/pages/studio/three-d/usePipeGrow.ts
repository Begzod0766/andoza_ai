import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRoomStore } from "@/store/roomStore";

type Pt = [number, number, number];

/** How long a new point's pipe takes to grow from the riser, ms. */
export const POINT_GROW_MS = 700;
/** The whole scheme's one-time reveal, ms. */
export const WHOLE_GROW_MS = 1200;
/** A re-grow asked for by the pipe card, ms. */
export const REGROW_MS = 500;

/** The ids in `next` that were not in `prev`. */
export function newPointIds(prev: readonly string[], next: readonly string[]): string[] {
  const had = new Set(prev);
  return next.filter((id) => !had.has(id));
}

/** Ease-out cubic of elapsed/duration, clamped to 0…1. */
export function growProgress(elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0) return 1;
  const t = Math.min(1, Math.max(0, elapsedMs / durationMs));
  return 1 - Math.pow(1 - t, 3);
}

/** Each run's segment lengths, metres: worked out once per set of runs, not per frame. */
export function runLengths(runs: readonly (readonly Pt[])[]): number[][] {
  return runs.map((r) => r.slice(1).map((p, k) => Math.hypot(p[0] - r[k][0], p[1] - r[k][1], p[2] - r[k][2])));
}

/**
 * Writes the first `t` (0…1) of several runs, measured over their lengths together, into each run's
 * preallocated segment array (LineGeometry's layout: 6 floats a segment, start xyz then end xyz; the
 * array is the run's full length and is never reallocated). Returns how many segments of each run to
 * draw: a run wholly inside is all of them, the one the cut falls in ends at the cut, later ones 0.
 */
export function writeCut(runs: readonly (readonly Pt[])[], lengths: readonly (readonly number[])[], t: number, out: readonly Float32Array[]): number[] {
  let total = 0;
  for (const ls of lengths) for (const l of ls) total += l;
  let left = t <= 0 || total <= 0 ? 0 : Math.min(1, t) * total;
  const counts: number[] = [];
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i], ls = lengths[i], a = out[i];
    let n = 0;
    for (let k = 0; k < ls.length && left > 1e-12; k++) {
      const s = r[k], e = r[k + 1], o = k * 6;
      const f = left >= ls[k] ? 1 : ls[k] > 0 ? left / ls[k] : 0;
      a[o] = s[0]; a[o + 1] = s[1]; a[o + 2] = s[2];
      a[o + 3] = s[0] + (e[0] - s[0]) * f; a[o + 4] = s[1] + (e[1] - s[1]) * f; a[o + 5] = s[2] + (e[2] - s[2]) * f;
      left = f === 1 ? left - ls[k] : 0;
      n++;
    }
    counts.push(n);
  }
  return counts;
}

// ─── Module state: once per session, re-grow requests, undo/redo ─────────────

let wholeRan = false;
/** For tests: a new session. */
export function resetPipeGrowSession(): void { wholeRan = false; }

const regrowListeners = new Set<(ids: string[], ms: number) => void>();
/** Grows these points' pipes again (the pipe card, after a pick). No-op while the hook is suppressed. */
export function regrowPoints(ids: string[]): void {
  regrowListeners.forEach((l) => l(ids, REGROW_MS));
}

/**
 * One-shot: the next point change the hook sees is an undo/redo's (the buttons, the keys), so what it brings
 * or takes does not grow, however late React commits it. Cleared by the hook's detection, and by any edit of
 * the points made outside a history jump (an undo that left the points alone must not swallow the next add).
 */
let historyJumpPending = false;
let inHistoryJump = false;
let historyGuarded = false;
/** Wraps the store's undo/redo to set the flag. Installed once. */
function guardHistory(): void {
  if (historyGuarded) return;
  historyGuarded = true;
  const t = useRoomStore.temporal;
  for (const name of ["undo", "redo"] as const) {
    const orig = t.getState()[name] as (steps?: number) => void;
    t.setState({ [name]: (steps?: number) => {
      inHistoryJump = true;
      try { orig(steps); } finally { inHistoryJump = false; }
      historyJumpPending = true;
    } } as never);
  }
  useRoomStore.subscribe((s, p) => {
    if (!inHistoryJump && (s.plumbing !== p.plumbing || s.towelRails !== p.towelRails || s.washers !== p.washers)) historyJumpPending = false;
  });
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export type PipeGrow = { growing: ReadonlyMap<string, number>; readonly wholeScheme: number | null; active: boolean };

/**
 * Which points' pipes are growing from the riser (spec 2026-11-24 § A). `growing` and `wholeScheme` are
 * LIVE: a map and a getter the hook's own animation loop updates in place, read per frame by the 3D
 * (no React state per frame; the component re-renders once at the start and once at the end, `active`
 * being the state that does it). A finished point is dropped from `growing`; `wholeScheme` is null
 * when it is not running.
 *
 * Nothing grows while `suppress` (a drag) or `enabled` is off, nor under reduced motion. Nor do a room's
 * points that arrive from a load (`roomKey` changing, or the store not dirty), nor what an undo/redo brings
 * back. The whole scheme grows once per session, the first time the pipes are shown with points.
 */
export function usePipeGrow(opts: { pointIds: readonly string[]; enabled: boolean; suppress: boolean; roomKey?: string | null }): PipeGrow {
  const [active, setActive] = useState(false);
  const [, setStarts] = useState(0);   // bumped at every start: a second point added mid-growth must re-render too
  const live = useRef({ growing: new Map<string, number>(), whole: null as number | null });
  const starts = useRef(new Map<string, { at: number; ms: number }>());
  const wholeAt = useRef<number | null>(null);
  const raf = useRef(0);
  const prev = useRef<readonly string[] | null>(null);
  const prevKey = useRef<string | null | undefined>(undefined);
  const latest = useRef(opts);
  latest.current = opts;
  const api = useRef<PipeGrow | null>(null);
  if (!api.current) {
    api.current = { growing: live.current.growing, get wholeScheme() { return live.current.whole; }, active: false };
  }
  api.current.active = active;

  const ensureLoop = () => {
    if (raf.current) return;
    const tick = () => {
      raf.current = 0;
      const now = performance.now();
      let ended = false;
      for (const [id, s] of starts.current) {
        const p = growProgress(now - s.at, s.ms);
        if (p >= 1 && now - s.at >= s.ms) { starts.current.delete(id); live.current.growing.delete(id); ended = true; } else live.current.growing.set(id, p);
      }
      if (wholeAt.current !== null) {
        const p = growProgress(now - wholeAt.current, WHOLE_GROW_MS);
        if (now - wholeAt.current >= WHOLE_GROW_MS) { wholeAt.current = null; live.current.whole = null; ended = true; } else live.current.whole = p;
      }
      if (starts.current.size > 0 || wholeAt.current !== null) raf.current = requestAnimationFrame(tick);
      else if (ended) setActive(false);
    };
    raf.current = requestAnimationFrame(tick);
  };
  const ensureLoopRef = useRef(ensureLoop);
  ensureLoopRef.current = ensureLoop;

  const stopAll = () => {
    const was = starts.current.size > 0 || wholeAt.current !== null;
    starts.current.clear(); live.current.growing.clear(); wholeAt.current = null; live.current.whole = null;
    if (raf.current) { cancelAnimationFrame(raf.current); raf.current = 0; }
    if (was) setActive(false);
  };
  const begin = (ids: string[], ms: number) => {
    if (ids.length === 0) return;
    const now = performance.now();
    for (const id of ids) { starts.current.set(id, { at: now, ms }); live.current.growing.set(id, 0); }
    setActive(true);
    setStarts((n) => n + 1);
    ensureLoopRef.current();
  };
  const beginRef = useRef(begin);
  beginRef.current = begin;

  useEffect(() => {
    guardHistory();
    // StrictMode's simulated remount: the loop was cancelled by the cleanup, a grow may still be on.
    if (starts.current.size > 0 || wholeAt.current !== null) ensureLoopRef.current();
  }, []);

  useLayoutEffect(() => {
    const { pointIds, enabled, suppress, roomKey } = opts;
    const first = prev.current === null;
    const before = prev.current ?? [];
    const loaded = !first && prevKey.current !== roomKey;
    const added = newPointIds(before, pointIds);
    prev.current = pointIds.slice();
    prevKey.current = roomKey;
    const jumped = historyJumpPending;
    historyJumpPending = false;
    if (!enabled || suppress) { stopAll(); return; }
    if (reducedMotion()) return;
    if (!wholeRan && pointIds.length > 0) {
      wholeRan = true;
      wholeAt.current = performance.now();
      live.current.whole = 0;
      setActive(true);
      setStarts((n) => n + 1);
      ensureLoopRef.current();
      return;
    }
    // A load leaves the store clean; an edit, a design applied included, makes it dirty.
    const fromLoad = !useRoomStore.getState().isDirty;
    if (first || loaded || jumped || fromLoad) return;
    begin(added, POINT_GROW_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.pointIds.join("|"), opts.enabled, opts.suppress, opts.roomKey]);

  useEffect(() => {
    const on = (ids: string[], ms: number) => {
      const o = latest.current;
      if (!o.enabled || o.suppress || reducedMotion()) return;
      beginRef.current(ids, ms);
    };
    regrowListeners.add(on);
    return () => { regrowListeners.delete(on); };
  }, []);

  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); raf.current = 0; }, []);

  return api.current;
}
