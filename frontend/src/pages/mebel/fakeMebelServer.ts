import type { FurnitureProject, NestResult } from "@/features/mebel/engine";

interface Row { id: string; name: string; data: FurnitureProject; updated_at: string; cut_at: string | null; cut_rules: number | null; cut_layout: NestResult[] | null }
type Body = { name: string; data: FurnitureProject; expected_updated_at?: string; rules?: number; layout?: NestResult[]; used?: string[]; produced?: object[] };
type Answer = Response | undefined | void;

/** JSONB: the keys come back in another order. */
const turn = (v: unknown): unknown => Array.isArray(v) ? v.map(turn)
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turn(x)])) : v;
const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/**
 * A small /mebel server behind `fetch`, for tests of saving: it keeps the projects, stamps each save
 * and refuses one made on an older copy (409), as the API does. `offline` fails every request;
 * `intercept` answers a request in the server's place.
 */
export class FakeMebelServer {
  rows = new Map<string, Row>();
  offcuts: { id: string }[] = [];
  /** Past the server's limit: the job is marked cut without its layout. */
  layoutTooLarge = false;
  priceBook: Record<string, unknown> = {};
  /** "METHOD /path", in order. */
  calls: string[] = [];
  /** Every PUT that reached the server, with how it was answered. */
  puts: { id: string; body: Body; status: number; keepalive: boolean }[] = [];
  offline = false;
  /** How long a save takes to land. */
  saveTakes = 0;
  /** How long its answer is on its way back. */
  saveAnswers = 0;
  /** How long the answer to a project's read is on its way: it is the project as it was before that. */
  readTakes = 0;
  /** Labels' QR codes: the projects with a workshop link. */
  links = new Set<string>();
  /** Told of every save as it lands. */
  onLanded: (row: Row) => void = () => {};
  intercept: (method: string, path: string, body: Body, signal?: AbortSignal | null) => Answer | Promise<Answer> = () => undefined;
  private clock = Date.parse("2026-12-31T08:00:00Z");

  private stamp() { this.clock += 1000; return new Date(this.clock).toISOString(); }

  add(id: string, data: FurnitureProject) {
    this.rows.set(id, { id, name: data.name, data: this.stored(data), updated_at: this.stamp(), cut_at: null, cut_rules: null, cut_layout: null });
  }

  /** "Kesildi" as the server takes it. A page from before the rules had numbers names none, and what it
   *  did not know of is dropped (routers/mebel.py, _cut_by). */
  cut(id: string, rules?: number, layout?: NestResult[]) {
    const row = this.rows.get(id)!;
    row.updated_at = row.cut_at = this.stamp();
    row.cut_rules = rules ?? null;
    row.cut_layout = layout && !this.layoutTooLarge ? turn(layout) as NestResult[] : null;
    if (rules !== undefined) return;
    delete (row.data.defaults as Partial<FurnitureProject["defaults"]>).drawerGrain;
    for (const c of row.data.cabinets) delete c.hinge;
  }

  /** What a label's QR opens. */
  publicProject(id: string) {
    const { name, data, cut_at, cut_rules } = structuredClone(this.rows.get(id)!);
    return { name, data, cut: cut_at !== null, cut_rules };
  }

  /** A save made on another device. */
  editElsewhere(id: string, change: (p: FurnitureProject) => void) {
    const row = this.rows.get(id)!;
    const data = structuredClone(row.data);
    change(data);
    Object.assign(row, { data, name: data.name, updated_at: this.stamp() });
  }

  width(id: string) { return this.rows.get(id)!.data.cabinets[0].width; }
  okPuts() { return this.puts.filter((p) => p.status === 200); }

  /** As JSONB, and free parts are always there. */
  private stored(data: FurnitureProject): FurnitureProject {
    return turn({ ...(JSON.parse(JSON.stringify(data)) as FurnitureProject), freeParts: data.freeParts ?? [] }) as FurnitureProject;
  }

  private out(r: Row) { return { ...structuredClone(r), has_workshop_link: this.links.has(r.id) }; }

  private answer(method: string, path: string, body: Body, keepalive: boolean): Response {
    if (path === "/mebel/projects" && method === "GET") {
      return json(200, [...this.rows.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((r) => ({ id: r.id, name: r.name, updated_at: r.updated_at, cabinets: r.data.cabinets.length, free_parts: r.data.freeParts?.length ?? 0, cut_at: r.cut_at })));
    }
    const one = /^\/mebel\/projects\/([^/]+)(\/cut|\/workshop-link)?$/.exec(path);
    if (one) {
      const row = this.rows.get(one[1]);
      if (!row) return json(404, { detail: "Loyiha topilmadi" });
      if (one[2] === "/workshop-link") { this.links.add(row.id); return json(200, { token: "tok" }); }
      const stale = body.expected_updated_at !== undefined && body.expected_updated_at !== row.updated_at;
      if (one[2] && (row.cut_at || stale)) return json(409, { detail: row.cut_at ? "Loyiha allaqachon kesilgan" : "Loyiha boshqa joyda o'zgartirilgan." });
      if (one[2]) {
        this.cut(row.id, body.rules, body.layout);
        const { used = [], produced = [] } = body;
        this.offcuts = [...this.offcuts.filter((o) => !used.includes(o.id)), ...produced.map((o, i) => ({ ...o, id: `${row.id}-${i}` }))];
        return json(200, this.out(row));
      }
      if (method === "GET") return json(200, this.out(row));
      if (method === "DELETE") { this.rows.delete(row.id); return json(204, null); }
      this.puts.push({ id: row.id, body, status: stale ? 409 : 200, keepalive });
      if (stale) return json(409, { detail: "Loyiha boshqa joyda o'zgartirilgan." });
      Object.assign(row, { name: body.name, data: this.stored(body.data), updated_at: this.stamp() });
      this.onLanded(row);
      return json(200, this.out(row));
    }
    const label = /^\/public\/mebel\/(.+)$/.exec(path);
    if (label) return this.rows.has(label[1]) ? json(200, this.publicProject(label[1])) : json(404, { detail: "Havola topilmadi" });
    if (path === "/mebel/price-book") return json(200, this.priceBook);
    if (path === "/mebel/offcuts") return json(200, this.offcuts);
    if (path === "/materials") return json(200, []);
    return json(404, { detail: "Not mocked" });
  }

  fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const path = new URL(String(input), "http://x").pathname.replace(/^.*\/api\/v1/, "");
    const method = init.method ?? "GET";
    const body = (init.body ? JSON.parse(String(init.body)) : {}) as Body;
    init.signal?.throwIfAborted(); // as a real fetch: a request given up beforehand is never sent
    this.calls.push(`${method} ${path}`);
    if (this.offline) throw new TypeError("Failed to fetch");
    if (method === "PUT" && this.saveTakes) await new Promise((r) => { setTimeout(r, this.saveTakes); });
    const answer = (await this.intercept(method, path, body, init.signal)) ?? this.answer(method, path, body, init.keepalive === true);
    if (method === "PUT" && this.saveAnswers) await new Promise((r) => { setTimeout(r, this.saveAnswers); });
    if (this.readTakes && method === "GET" && path.startsWith("/mebel/projects/")) await new Promise((r) => { setTimeout(r, this.readTakes); });
    return answer;
  };
}
