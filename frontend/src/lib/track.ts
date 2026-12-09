/**
 * Studio user events (spec 2026-12-09-studio-user-events-design): a handful of named, PII-free
 * actions («studio_opened», «item_placed»...) sent to POST /events, so the team can see what
 * people do in the Studio. First-party: no third-party script, no cookie, no device id; the session
 * id is random, lives in this tab's sessionStorage and is gone when the tab closes.
 *
 * Props are only numbers, booleans and short slugs under a fixed set of keys, never what the user
 * typed (names, notes, prompts, phone, email, links): the server enforces the same whitelist.
 *
 * Nothing is sent when the browser says Do Not Track / Global Privacy Control, or the visitor chose
 * "essential cookies only" in the banner. Every step is fail-open: a failed send is dropped, never
 * retried, and never throws into the Studio.
 */
import { readConsent } from "@/lib/consent";
import { BASE_URL } from "@/lib/api/client";

export type TrackName =
  | "studio_opened"
  | "room_edit_saved"
  | "item_placed"
  | "item_removed"
  | "estimate_opened"
  | "render_started"
  | "ai_build_started";

export type TrackProps = Partial<Record<"kind" | "source" | "room_type" | "mode" | "count" | "items" | "walls" | "openings", string | number | boolean>>;

const FLUSH_AFTER_MS = 5000;
const MAX_BATCH = 20;
const MAX_QUEUE = 100;
const MAX_INT = 100_000;
const SLUG = /^[a-z0-9_.-]{1,40}$/;
const SESSION_KEY = "andoza.sid";
const PROP_KEYS = new Set(["kind", "source", "room_type", "mode", "count", "items", "walls", "openings"]);

interface QueuedEvent { name: TrackName; props?: Record<string, string | number | boolean> }

let queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let memorySession: string | null = null;
let hooked = false;
const lastSent = new Map<string, number>();
// Tests never send unless a test switches it on.
let enabledOverride: boolean | null = null;

function enabledByBuild(): boolean {
  if (enabledOverride !== null) return enabledOverride;
  return import.meta.env.MODE !== "test" && import.meta.env.VITE_USER_EVENTS !== "off";
}

function doNotTrack(): boolean {
  try {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    const dnt = nav.doNotTrack ?? (window as unknown as { doNotTrack?: string }).doNotTrack;
    return dnt === "1" || dnt === "yes" || nav.globalPrivacyControl === true;
  } catch {
    return false;
  }
}

function allowed(): boolean {
  try {
    return enabledByBuild() && !doNotTrack() && readConsent() !== "essential";
  } catch {
    return false;
  }
}

function randomId(): string {
  try {
    if (crypto.randomUUID) return crypto.randomUUID();
  } catch { /* fall through */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function sessionId(): string {
  try {
    const kept = sessionStorage.getItem(SESSION_KEY);
    if (kept) return kept;
    const fresh = randomId();
    sessionStorage.setItem(SESSION_KEY, fresh);
    return fresh;
  } catch {
    return (memorySession ??= randomId());
  }
}

function cleanProps(props: TrackProps | undefined): QueuedEvent["props"] {
  if (!props) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(props)) {
    if (!PROP_KEYS.has(key)) continue;
    if (typeof value === "boolean") out[key] = value;
    else if (typeof value === "number") {
      if (Number.isInteger(value) && value >= 0 && value <= MAX_INT) out[key] = value;
    } else if (typeof value === "string" && SLUG.test(value) && !/\d{6,}/.test(value)) out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

function hook() {
  if (hooked || typeof document === "undefined") return;
  hooked = true;
  // The tab going to the background or closing: send what is waiting (keepalive survives unload).
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flushTrack();
  });
  window.addEventListener("pagehide", () => void flushTrack());
}

/** Note one event. Never throws, never blocks. */
export function track(name: TrackName, props?: TrackProps, opts?: { throttleMs?: number }): void {
  try {
    if (!allowed()) return;
    if (opts?.throttleMs) {
      const now = Date.now();
      const last = lastSent.get(name);
      if (last !== undefined && now - last < opts.throttleMs) return;
      lastSent.set(name, now);
    }
    hook();
    const event: QueuedEvent = { name };
    const clean = cleanProps(props);
    if (clean) event.props = clean;
    queue.push(event);
    if (queue.length > MAX_QUEUE) queue.shift();
    if (queue.length >= MAX_BATCH) void flushTrack();
    else if (timer === null) timer = setTimeout(() => void flushTrack(), FLUSH_AFTER_MS);
  } catch {
    /* tracking must never break the Studio */
  }
}

/** Send what is queued now. A failed send is dropped. */
export async function flushTrack(): Promise<void> {
  if (timer !== null) { clearTimeout(timer); timer = null; }
  while (queue.length) {
    const events = queue.splice(0, MAX_BATCH);
    try {
      if (!allowed()) { queue = []; return; }
      const body = JSON.stringify({ session_id: sessionId(), events });
      await fetch(`${BASE_URL}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
        credentials: "include",
      });
    } catch {
      /* dropped */
    }
  }
}

/** Tests only. */
export function _resetTrackForTests(opts: { enabled?: boolean } = {}): void {
  queue = [];
  if (timer !== null) { clearTimeout(timer); timer = null; }
  lastSent.clear();
  memorySession = null;
  enabledOverride = opts.enabled ?? null;
}
