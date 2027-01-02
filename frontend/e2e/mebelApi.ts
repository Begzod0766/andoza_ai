/**
 * The /mebel part of the mocked backend: projects with their version (`updated_at`), a save on an
 * older version refused (409, routers/mebel.py), offcuts and the price book.
 */
import type { MockApi } from "./mockApi";

type Json = Record<string, unknown>;
export interface MebelRow { id: string; name: string; data: { cabinets: Json[]; freeParts: Json[] } & Json; updated_at: string; cut_at: string | null; cut_rules: number | null; cut_layout: unknown; created_at: string }

const DEFAULTS = {
  board: { materialId: null, thickness: 18 },
  back: { kind: "hdf_nailed", materialId: null, thickness: 4, grooveDepth: 8, grooveOffset: 16 },
  bottomJoint: "between_sides",
  edge: { visible: { materialId: null, thickness: 2, width: 22 }, hidden: { materialId: null, thickness: 0.4, width: 19 }, premilled: false },
  sheet: { length: 2800, width: 2070 }, railDepth: 100, shelfSetback: 20, shelfGap: 1, backGap: 1, edgeAllowance: 50,
  edgeWaste: 0.1, sheetWaste: 0.15, kerf: 4, trim: 10, facade: { kind: "ldsp", materialId: null, thickness: 18, gap: 2 },
};

export class MebelMock {
  rows: MebelRow[] = [];
  priceBook: Json = {};
  offcuts: Json[] = [];
  /** Saves the server took / refused as made on an older version. */
  saves: Json[] = [];
  refused: Json[] = [];
  private clock = Date.parse("2026-12-31T08:00:00Z");

  constructor(api: MockApi) {
    const find = (id: string) => this.rows.find((r) => r.id === id);
    const gone = () => api.reply(404, { detail: "Loyiha topilmadi" });
    const out = (r: MebelRow) => ({ ...r, schema_version: 1, has_workshop_link: false });
    api.on("GET", "/mebel/projects", () => [...this.rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map((r) => ({
      id: r.id, name: r.name, updated_at: r.updated_at, cut_at: r.cut_at, cabinets: r.data.cabinets.length, free_parts: r.data.freeParts.length,
    })));
    api.on("GET", "/mebel/projects/:id/studio-model", () => ({ pieces: [] }));
    api.on("GET", "/mebel/projects/:id", ({ params }) => { const r = find(params.id); return r ? out(r) : gone(); });
    api.on("PUT", "/mebel/projects/:id", ({ params, body }) => {
      const r = find(params.id);
      if (!r) return gone();
      if (body.expected_updated_at && body.expected_updated_at !== r.updated_at) {
        this.refused.push(body);
        return api.reply(409, { detail: "Loyiha boshqa joyda o'zgartirilgan." });
      }
      this.saves.push(body);
      Object.assign(r, { name: body.name, data: { freeParts: [], ...(body.data as Json) }, updated_at: this.stamp() });
      return out(r);
    });
    api.on("POST", "/mebel/projects/:id/cut", ({ params, body }) => {
      const r = find(params.id);
      if (!r) return gone();
      if (r.cut_at || (body.expected_updated_at && body.expected_updated_at !== r.updated_at)) {
        return api.reply(409, { detail: "Loyiha boshqa joyda o'zgartirilgan." });
      }
      r.updated_at = r.cut_at = this.stamp();
      r.cut_rules = (body.rules as number | undefined) ?? null;
      r.cut_layout = body.layout ?? null;
      const used = (body.used ?? []) as string[];
      this.offcuts = [...this.offcuts.filter((o) => !used.includes(o.id as string)), ...((body.produced ?? []) as Json[]).map((o, i) => ({ ...o, id: `${r.id}-${i}` }))];
      return out(r);
    });
    api.on("POST", "/mebel/projects/:id/workshop-link", () => ({ token: "sinov-havola" }));
    api.on("GET", "/public/mebel/:token", () => {
      const { name, data, cut_at, cut_rules } = this.rows[0];
      return { name, data, cut: cut_at !== null, cut_rules };
    });
    api.on("GET", "/mebel/offcuts", () => this.offcuts);
    api.on("GET", "/mebel/price-book", () => this.priceBook);
    api.on("PUT", "/mebel/price-book", ({ body }) => (this.priceBook = body.data as Json));
  }

  private stamp() { this.clock += 1000; return new Date(this.clock).toISOString(); }

  add(id: string, name: string): MebelRow {
    const cabinet = { id: `${id}-c1`, type: "base", label: "M1", width: 600, height: 720, depth: 560, shelves: 1, position: { x: 0, z: 0 } };
    const row: MebelRow = {
      id, name, cut_at: null, cut_rules: null, cut_layout: null, created_at: "2026-12-01T10:00:00Z", updated_at: this.stamp(),
      data: { schemaVersion: 1, name, defaults: structuredClone(DEFAULTS), cabinets: [cabinet], freeParts: [] },
    };
    this.rows.push(row);
    return row;
  }

  cabinet(id: string): Json { return this.rows.find((r) => r.id === id)!.data.cabinets[0]; }

  /** A save made on another device. */
  editElsewhere(id: string, change: Json): void {
    Object.assign(this.cabinet(id), change);
    this.rows.find((r) => r.id === id)!.updated_at = this.stamp();
  }
}
