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
  if (typeof base === "number") return (typeof saved === "number" && Number.isFinite(saved) ? saved : base) as T;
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

/** Whether two copies hold the same project: what one device sent and what the server gives back. */
export function sameProject(a: { name: string; data: FurnitureProject }, b: { name: string; data: FurnitureProject }): boolean {
  const text = (p: { name: string; data: FurnitureProject }) => {
    const name = savedName(p.name);
    return JSON.stringify(canonical(JSON.parse(JSON.stringify(openProject(name, p.data)))));
  };
  try {
    return text(a) === text(b);
  } catch {
    return false;
  }
}
