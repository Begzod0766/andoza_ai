import { DEFAULTS, normalizeProject } from "@/features/mebel/engine";
import type { CabinetSpec, ConstructionDefaults, FurnitureProject } from "@/features/mebel/engine";

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && !Array.isArray(v);

/** `saved` over `base`, setting by setting: one that is missing, null or of another type takes the
 *  base's. A base of null (a material not chosen) takes any text. */
function fill<T>(base: T, saved: unknown): T {
  if (isDict(base)) {
    const from = isDict(saved) ? saved : {};
    const out: Dict = { ...from };
    for (const k of Object.keys(base)) out[k] = fill(base[k], from[k]);
    return out as T;
  }
  if (base === null) return (typeof saved === "string" ? saved : null) as T;
  // NaN: a field the person emptied, in an edit kept on this device. It stays empty, and wrong. What
  // the server stored never holds one (JSON has none).
  return (typeof saved === typeof base ? saved : base) as T;
}

/** A cabinet's own settings without the ones that hold nothing usable: the project's apply there. */
function usable(base: Dict, own: unknown): Dict | undefined {
  if (!isDict(own)) return undefined;
  return Object.fromEntries(Object.entries(own).flatMap(([k, v]) => {
    const b = base[k];
    if (v === null && b !== null) return [];
    if (isDict(b)) {
      const inner = usable(b, v);
      return inner ? [[k, inner]] : [];
    }
    return b === undefined || b === null || typeof v === typeof b ? [[k, v]] : [];
  }));
}

function openCabinet(c: CabinetSpec, defaults: ConstructionDefaults): CabinetSpec {
  const { overrides, ...rest } = c;
  const position = fill({ x: 0, z: 0 }, c.position);
  const own = usable(defaults as unknown as Dict, overrides) as CabinetSpec["overrides"];
  // the engine merges every section of a cabinet's settings with the project's but this one
  if (own?.facade) own.facade = fill(defaults.facade, own.facade);
  return { ...rest, position, ...(own ? { overrides: own } : {}) };
}

/**
 * A stored project as the editor shows it. The server used to take any settings, so a project can
 * hold some that stop the page (`sheet: null`, a NaN stored as null, an edge without its bands):
 * those get their defaults here, as do the settings added since it was saved. Sizes are left as
 * they are, for the person to correct. `name` is the project's own column, which the data repeats.
 */
export function openProject(name: string, data: FurnitureProject): FurnitureProject {
  const defaults = fill(DEFAULTS, data.defaults);
  return normalizeProject({
    ...data,
    name,
    defaults,
    cabinets: (Array.isArray(data.cabinets) ? data.cabinets : []).filter(isDict)
      .map((c) => openCabinet(c as unknown as CabinetSpec, defaults)),
    freeParts: (Array.isArray(data.freeParts) ? data.freeParts : []).filter(isDict) as unknown as FurnitureProject["freeParts"],
  });
}

/** The name as it is saved: the server refuses an empty one. */
export const savedName = (name: string): string => name.trim() || "—";

/** Key order and empty values aside: storing a project changes both. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (!isDict(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] != null).map((k) => [k, canonical(v[k])]));
}

interface Copy { name: string; data: FurnitureProject }

/** The settings that came after pages began to keep fingerprints on the device (projectDraft), left out
 *  while they are at their default: or a draft made before them would take its own saves for a stranger's. */
function withoutNewer({ slide, drawerGrain, back: { grooveWidth, ...back }, ...rest }: ConstructionDefaults) {
  const usual = slide.type === DEFAULTS.slide.type && slide.narrower === DEFAULTS.slide.narrower;
  return {
    ...rest,
    back: grooveWidth ? { ...back, grooveWidth } : back,
    ...(usual ? {} : { slide }),
    ...(drawerGrain === DEFAULTS.drawerGrain ? {} : { drawerGrain }),
  };
}

/** Equal for two copies that hold the same project. */
function textOf(p: Copy): string {
  const project = openProject(savedName(p.name), p.data);
  return JSON.stringify(canonical(JSON.parse(JSON.stringify({ ...project, defaults: withoutNewer(project.defaults) }))));
}

/** Whether two copies hold the same project: what one device sent and what the server gives back. */
export function sameProject(a: Copy, b: Copy): boolean {
  try {
    return textOf(a) === textOf(b);
  } catch {
    return false;
  }
}

/**
 * Whether the server's `copy`, newer than the page's, is still the page's own work. `known`: the
 * fingerprints of the copy the page went by, then of the edits it had sent without an answer. One of
 * those edits is; the copy it went by too, its version moved with nothing changed ("Kesildi") — but not
 * with an edit unanswered, which may have landed before somebody put the former copy back.
 */
export function isOwnWork(copy: Copy, [before, ...sent]: string[]): boolean {
  const mark = fingerprint(copy);
  return mark !== "" && (sent.length > 0 ? sent.includes(mark) : mark === before);
}

/** A project's content in 16 characters, to know a copy again without keeping it (two 32-bit FNV-1a
 *  hashes; not for secrets). "" when it cannot be read: equal to no copy. */
export function fingerprint(p: Copy): string {
  let text: string;
  try { text = textOf(p); } catch { return ""; }
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c ^ (b >>> 15), 0x85ebca6b);
  }
  return [a, b].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}

/** Whether stamp `a` is later than `b`. Read as dates first: the server leaves out a zero fraction. */
export function isNewer(a: string | null | undefined, b: string | null): boolean {
  if (!a) return false;
  if (!b) return true;
  const by = Date.parse(a) - Date.parse(b);
  return by > 0 || (by === 0 && a > b);
}
