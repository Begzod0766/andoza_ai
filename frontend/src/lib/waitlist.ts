// «Korobka smetasi» waitlist: which price a visitor sees (spec 2026-12-04-smeta-navbat-design).
// Each browser gets one random variant and an anonymous id, kept in localStorage so the
// price never changes on a later visit. No personal data lives here.

export type Variant = "a" | "b";

/** The two prices under test (pricing.md §6). Nobody is charged. */
export const PRICES: Record<Variant, number> = { a: 39000, b: 59000 };

export const VISITOR_KEY = "andoza.smeta.visitor";

export interface Visitor {
  id: string;
  variant: Variant;
  /** The first link's utm_source tag, kept for later visits. */
  source: string | null;
}

const SOURCE = /^[a-z0-9_-]{1,40}$/;

/** `utm_source` (or marketing.md's `src`) from a query string, when it is a plain tag. */
export function sourceFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  const tag = (params.get("utm_source") ?? params.get("src") ?? "").trim().toLowerCase();
  return SOURCE.test(tag) ? tag : null;
}

function uuid4(random: () => number): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isVisitor(v: unknown): v is Visitor {
  const o = v as Visitor | null;
  return !!o && typeof o.id === "string" && /^[0-9a-f-]{36}$/.test(o.id) && (o.variant === "a" || o.variant === "b")
    && (o.source === null || (typeof o.source === "string" && SOURCE.test(o.source)));
}

// When storage is blocked the visitor still keeps one variant for this page's life.
let inMemory: Visitor | null = null;

function read(): Visitor | null {
  try {
    const raw = localStorage.getItem(VISITOR_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isVisitor(parsed) ? parsed : null;
  } catch {
    return inMemory;
  }
}

function write(v: Visitor): void {
  inMemory = v;
  try { localStorage.setItem(VISITOR_KEY, JSON.stringify(v)); } catch { /* private mode: memory only */ }
}

/** This browser's visitor; made (random variant) on the first visit. */
export function getVisitor(search: string, random: () => number = Math.random): Visitor {
  const tag = sourceFromSearch(search);
  const known = read();
  if (known) {
    if (!known.source && tag) {
      const updated = { ...known, source: tag };
      write(updated);
      return updated;
    }
    return known;
  }
  const fresh: Visitor = { id: uuid4(random), variant: random() < 0.5 ? "a" : "b", source: tag };
  write(fresh);
  return fresh;
}
