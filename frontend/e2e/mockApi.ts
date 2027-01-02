/**
 * An in-memory stand-in for the backend's `/api/v1` (tahlil 25). It keeps just enough state for the
 * main flows: who is signed in, the projects and rooms (saved state included), the catalog, an
 * estimate, the shop and its orders. Shapes follow the current API (backend/app/routers); fields the
 * app does not need are left out, and additive fields from pending PRs are tolerated by the tests.
 */
import type { Route } from "@playwright/test";

type Json = Record<string, unknown>;
type Handler = (ctx: { route: Route; body: Json; params: Record<string, string>; query: URLSearchParams }) => unknown | Promise<unknown>;

export class MockApi {
  /** Requests the mocks had no answer for (answered 404), "METHOD /path". */
  unhandled: string[] = [];
  /** Every request seen, "METHOD /path", in order. */
  calls: string[] = [];
  private routes: Array<{ method: string; pattern: RegExp; keys: string[]; handler: Handler }> = [];

  /** The account the mocks sign in; `signedIn` is the session cookie. */
  user = { id: "u-1", phone: null, username: "sinov", name: "Sinov", created_at: "2026-01-01T00:00:00Z", language: "uz", is_guest: false };
  signedIn = false;
  apartments: Json[] = [{ id: "apt-1", name: "Mening uyim", address: null, developer: null, created_at: "2026-12-01T10:00:00Z" }];
  rooms: Json[] = [room("room-1", "apt-1", "Mehmonxona")];
  /** Every room PATCH body that was written, in order: what the app saved. */
  roomSaves: Json[] = [];
  /** Room PATCHes refused with 409 because the room had changed since the app read it. */
  roomConflicts: Json[] = [];

  constructor() {
    this.on("GET", "/auth/me", () => (this.signedIn ? this.user : this.reply(401, { detail: "Not authenticated" })));
    this.on("POST", "/auth/refresh", () => this.reply(this.signedIn ? 200 : 401, {}));
    this.on("POST", "/auth/logout", () => { this.signedIn = false; });
    this.on("POST", "/auth/login", ({ body }) => {
      if (body.username !== "sinov" || body.password !== "sinov-parol") return this.reply(401, { detail: "Login yoki parol noto'g'ri" });
      this.signedIn = true;
      return { user: this.user };
    });
    this.on("PATCH", "/auth/me", ({ body }) => ({ ...this.user, ...body }));
    this.on("POST", "/events", () => undefined);

    this.on("GET", "/apartments", () => this.apartments.map((a) => ({
      ...a,
      rooms: this.rooms.filter((r) => r.apartment_id === a.id).map((r) => ({ id: r.id, name: r.name, floor_area: r.floor_area, thumbnail_url: null })),
    })));
    this.on("GET", "/apartments/:id/rooms", ({ params }) => this.rooms.filter((r) => r.apartment_id === params.id));
    this.on("GET", "/rooms/:id", ({ params }) => this.rooms.find((r) => r.id === params.id) ?? this.reply(404, { detail: "Xona topilmadi" }));
    this.on("PATCH", "/rooms/:id", ({ params, body }) => {
      const r = this.rooms.find((x) => x.id === params.id);
      if (!r) return this.reply(404, { detail: "Xona topilmadi" });
      if (body.expected_updated_at && body.expected_updated_at !== r.updated_at) {
        this.roomConflicts.push(body);
        return this.reply(409, { detail: "Xona boshqa joyda o'zgargan" });
      }
      this.roomSaves.push(body);
      const { expected_updated_at: _, ...rest } = body;
      Object.assign(r, rest, { updated_at: new Date(Date.parse(String(r.updated_at)) + 1000 * this.roomSaves.length).toISOString() });
      return r;
    });
    this.catalog();
    this.money();
  }

  /** The shop's products (GET /materials): two paints and a laminate. */
  materials: Json[] = [
    material("m-paint-1", "boyoq", "Oq emulsiya bo'yoq", "litr", 45_000, "#f4f1ea"),
    material("m-paint-2", "boyoq", "Zaytun yashil bo'yoq", "litr", 52_000, "#7d8b5a"),
    material("m-lam-1", "laminat", "Dub laminat 32-sinf", "m2", 95_000, "#b08a5b"),
  ];

  /** The user's own models (GET /user-models), see `userModel`. */
  userModels: Json[] = [];

  private catalog(): void {
    this.on("GET", "/materials", ({ query }) => {
      const cat = query.get("category"), q = query.get("q")?.toLowerCase();
      const items = this.materials.filter((m) => (!cat || m.category === cat) && (!q || String(m.name_uz).toLowerCase().includes(q)));
      return { items, total: items.length, page: 1, per_page: Number(query.get("per_page") ?? 50) };
    });
    this.on("GET", "/materials/:id", ({ params }) => this.materials.find((m) => m.id === params.id) ?? this.reply(404, {}));
    this.on("GET", "/furniture", () => ({ items: [], total: 0, page: 1, per_page: 50 }));
    this.on("GET", "/wallpapers", () => []);
    this.on("GET", "/wallpapers/all", () => []);
    this.on("GET", "/user-models", () => this.userModels);
    this.on("GET", "/renders", () => []);
    this.on("GET", "/stores", () => [STORE]);
  }

  /** Saved estimates (POST /rooms/:id/estimate) and placed orders (POST /orders), newest last. */
  estimates: Json[] = [];
  orders: Json[] = [];
  /** Every POST /orders body as the app sent it, refused ones included. */
  orderRequests: Json[] = [];

  private money(): void {
    this.on("POST", "/rooms/:id/estimate/preview", ({ params }) => estimate(params.id, "calc-1"));
    this.on("POST", "/rooms/:id/estimate", ({ params }) => {
      const e = { ...estimate(params.id, null), id: `est-${this.estimates.length + 1}` };
      this.estimates.push(e);
      return e;
    });
    this.on("GET", "/rooms/:id/estimates", () => this.estimates);
    // What a cart line costs now (POST /orders/quote, PR #612): unknown to an older server, harmless here.
    this.on("POST", "/orders/quote", ({ body }) => ({
      lines: (body.lines as Json[]).map((l) => {
        const m = this.materials.find((x) => x.id === l.material_id);
        return m
          ? { material_id: m.id, furniture_id: null, available: true, reason: null, product_name: m.name_uz, unit: m.unit, unit_price_uzs: m.price_uzs, store_id: m.store_id }
          : { material_id: l.material_id ?? null, furniture_id: l.furniture_id ?? null, available: false, reason: "not_found" };
      }),
    }));
    this.on("POST", "/orders", ({ body }) => {
      this.orderRequests.push(body);
      // A retry with the same idempotency key gets the order already made (PR #612).
      const again = body.idempotency_key && this.orders.find((o) => o.idempotency_key === body.idempotency_key);
      if (again) return again;
      // The server prices catalog lines itself and works out the total (routers/orders.py); a line
      // whose price the buyer saw differs from the catalog's is refused (409 price_changed, PR #612).
      const changed = (body.lines as Json[]).flatMap((l) => {
        const m = this.materials.find((x) => x.id === l.material_id);
        return m && l.expected_unit_price_uzs != null && l.expected_unit_price_uzs !== m.price_uzs
          ? [{ material_id: m.id, furniture_id: null, product_name: m.name_uz, expected_unit_price_uzs: l.expected_unit_price_uzs, unit_price_uzs: m.price_uzs }]
          : [];
      });
      if (changed.length) {
        return this.reply(409, { detail: { code: "price_changed", message: "Ba'zi mahsulotlar narxi o'zgardi. Yangi narxlarni ko'rib, buyurtmani qayta tasdiqlang.", lines: changed } });
      }
      const lines = (body.lines as Json[]).map((l, i) => {
        const m = this.materials.find((x) => x.id === l.material_id);
        return { id: `ol-${i + 1}`, ...l, product_name: m ? m.name_uz : l.product_name, unit: m ? m.unit : l.unit, unit_price_uzs: m ? m.price_uzs : l.unit_price_uzs } as Json;
      });
      const order = {
        id: `ord-${this.orders.length + 1}`, user_id: this.user.id, dealer_name: body.dealer_name, status: "accepted",
        total_uzs: lines.reduce((s, l) => s + Number(l.unit_price_uzs) * Number(l.quantity), 0),
        delivery_address: body.delivery_address ?? null, phone: body.phone ?? null, payment_method: body.payment_method ?? null,
        payment_status: "unpaid", idempotency_key: body.idempotency_key ?? null,
        cancelled_by: null, cancel_reason: null, created_at: new Date().toISOString(), lines,
      };
      this.orders.push(order);
      return this.reply(201, order);
    });
    this.on("GET", "/orders", () => [...this.orders].reverse());
    this.on("GET", "/orders/:id", ({ params }) => this.orders.find((o) => o.id === params.id) ?? this.reply(404, {}));
  }

  /** Start the test already signed in (the session cookie is set). */
  signIn(): this {
    this.signedIn = true;
    return this;
  }

  /** Answer `method path` (`:name` matches one path segment); a later handler wins over an earlier one. */
  on(method: string, path: string, handler: Handler): this {
    const keys: string[] = [];
    const pattern = new RegExp("^" + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "/?$");
    this.routes.unshift({ method, pattern, keys, handler });
    return this;
  }

  /** A non-200 answer from a handler. */
  reply(status: number, body: unknown): Reply {
    return new Reply(status, body);
  }

  async handle(route: Route): Promise<void> {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/api\/v1/, "");
    const method = req.method();
    this.calls.push(`${method} ${path}`);
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = r.pattern.exec(path);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      let body: Json = {};
      try { body = req.postDataJSON() ?? {}; } catch { body = {}; }
      const out = await r.handler({ route, body, params, query: url.searchParams });
      const reply = out instanceof Reply ? out : new Reply(out === undefined ? 204 : 200, out);
      return route.fulfill({
        status: reply.status,
        contentType: "application/json",
        body: reply.status === 204 ? "" : JSON.stringify(reply.body),
      });
    }
    this.unhandled.push(`${method} ${path}`);
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Not mocked" }) });
  }
}

/** A 4 x 3.5 m room with a door and a window, as the API stores it (RoomOut). */
export function room(id: string, apartmentId: string, name: string): Json {
  // The API speaks metres, and an opening's position is the fraction of its wall at its centre.
  const walls = [
    { id: "A", length: 4, elements: [{ type: "eshik", width: 0.9, height: 2.1, sill_height: 0, position: 0.25 }] },
    { id: "B", length: 3.5, elements: [] },
    { id: "C", length: 4, elements: [{ type: "deraza", width: 1.4, height: 1.4, sill_height: 0.9, position: 0.5 }] },
    { id: "D", length: 3.5, elements: [] },
  ];
  return {
    id, apartment_id: apartmentId, name, room_type: "mehmonxona",
    area: 14, ceiling_height: 2.7, width: 4, length: 3.5, num_doors: 1, num_windows: 1, has_balcony: false,
    renovation_level: "standard", design_state: {}, created_at: "2026-12-01T10:00:00Z",
    ceiling_h: 2.7, geometry: { walls, vertices: [[0, 0], [4, 0], [4, 3.5], [0, 3.5]] }, surfaces: {}, furniture_layout: [],
    state: {}, floor_area: 14, net_wall_area: 37, perimeter: 15, openings_count: 2,
    updated_at: "2026-12-01T10:00:00.000Z", thumbnail_url: null, room_scan: null,
  };
}

/** An own model of the user's as the API answers it (UserModelOut); a made piece with `mebel_part` in `over`. */
export function userModel(id: string, name: string, over: Json = {}): Json {
  return {
    id, name, category: "boshqa", placement: "pol", price_uzs: 1_000_000, scale: 1, size_w_m: 1, size_d_m: 1, size_h_m: 1,
    has_textures: false, url: `/media/user-models/${id}.glb`, thumbnail_url: null, content_type: "model/gltf-binary",
    size_bytes: 1000, created_at: "2026-12-01T10:00:00Z",
    mebel_project_id: null, mebel_part: null, version: 1, is_empty: false, price_incomplete: false, has_base: false, ...over,
  };
}

/** One of the two rows of a project made on /mebel, `mm` its width, height and depth; its file is at `url`, see `boxGlb`. */
export function madePiece(id: string, name: string, part: "floor" | "wall", mm: [w: number, h: number, d: number], over: Json = {}): Json {
  const version = Number(over.version ?? 1);
  return userModel(id, name, {
    category: "shkaf", placement: part === "floor" ? "pol" : "devor", price_uzs: 4_250_000, mebel_project_id: "mp-1", mebel_part: part, has_base: part === "floor",
    size_w_m: mm[0] / 1000, size_h_m: mm[1] / 1000, size_d_m: mm[2] / 1000, url: `/media/user-models/${id}-v${version}.glb`, ...over,
  });
}

/** A model file with one box in it, standing on the floor in the middle: metres. */
export function boxGlb(w: number, h: number, d: number): Buffer {
  const faces = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]].map(([axis, side]) => {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    const corner = (a: number, b: number) => { const p = [0, 0, 0]; p[axis] = side; p[u] = a * side; p[v] = b; return p; };
    const normal = [0, 0, 0]; normal[axis] = side;
    return { points: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], normal };
  });
  const at = faces.flatMap((f) => f.points.flatMap(([x, y, z]) => [(x * w) / 2, ((y + 1) * h) / 2, (z * d) / 2]));
  const normals = faces.flatMap((f) => f.points.flatMap(() => f.normal));
  const order = faces.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
  const bin = Buffer.concat([Buffer.from(new Float32Array([...at, ...normals]).buffer), Buffer.from(new Uint16Array(order).buffer)]);
  const gltf = {
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: "korpus" }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ name: "fasad", pbrMetallicRoughness: { baseColorFactor: [0.55, 0.38, 0.22, 1], metallicFactor: 0, roughnessFactor: 0.7 } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: "VEC3", min: [-w / 2, 0, -d / 2], max: [w / 2, h, d / 2] },
      { bufferView: 1, componentType: 5126, count: 24, type: "VEC3" },
      { bufferView: 2, componentType: 5123, count: 36, type: "SCALAR" },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 288 }, { buffer: 0, byteOffset: 288, byteLength: 288 }, { buffer: 0, byteOffset: 576, byteLength: 72 }],
    buffers: [{ byteLength: bin.length }],
  };
  const text = Buffer.from(JSON.stringify(gltf)), json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
  const u32 = (...n: number[]) => Buffer.from(new Uint32Array(n).buffer);
  return Buffer.concat([u32(0x46546c67, 2, 28 + json.length + bin.length), u32(json.length, 0x4e4f534a), json, u32(bin.length, 0x004e4942), bin]);
}

/** An estimate for a room as the API answers it (EstimateResponse): three lines, one approximate. */
export function estimate(roomId: string, calculationId: string | null): Json {
  const lines = [
    { label: "Devor bo'yog'i", formula: "37 m² × 0.25 l", quantity: 9.25, unit: "litr", unit_price: 45_000, total_uzs: 416_250,
      is_approximate: false, store_id: "store-1", store_name: "Sinov Do'kon", category: "boyoq" },
    { label: "Laminat", formula: "14 m² × 1.05", quantity: 14.7, unit: "m2", unit_price: 95_000, total_uzs: 1_396_500,
      is_approximate: false, store_id: "store-1", store_name: "Sinov Do'kon", category: "pol" },
    { label: "Elektr montaj", formula: "taxminiy", quantity: 1, unit: "ish", unit_price: 600_000, total_uzs: 600_000,
      is_approximate: true, store_id: null, warning: "Taxminiy narx", category: "elektr" },
  ];
  const exact = 416_250 + 1_396_500;
  return {
    id: calculationId ? "preview" : "est", room_id: roomId, lines, total_uzs: exact + 600_000, total_exact_uzs: exact, total_approx_uzs: 600_000,
    total_min: exact + 500_000, total_max: exact + 700_000, created_at: "2026-12-20T09:00:00Z", has_electrical: true,
    electrical_confirmed: false, usd_rate: 12_850, total_usd: Math.round((exact + 600_000) / 12_850), market_prices_available: false,
    stores: [{ id: "store-1", name: "Sinov Do'kon", district: "Chilonzor", address: "Toshkent", lat: null, lng: null, phone: "+998901234567", telegram: null }],
    calculation_id: calculationId, price_mode: "catalog", priced_at: "2026-12-20T09:00:00Z",
    usd_rate_source: "cbu", usd_rate_is_fallback: false, usd_rate_is_stale: false,
  };
}

export const STORE = {
  id: "store-1", name: "Sinov Do'kon", district: "Chilonzor", phone: "+998901234567", telegram: null, address: "Toshkent",
  lat: null, lng: null, logo_color: "#2F55D4", partner_tier: "standard",
};

export function material(id: string, category: string, name: string, unit: string, price: number, color: string | null): Json {
  return {
    id, store_id: STORE.id, store_name: STORE.name, category, name_uz: name, unit, price_uzs: price, color_hex: color,
    texture_key: null, pbr_roughness: 0.8, image_url: null, texture_url: null, in_stock: true,
  };
}

class Reply {
  constructor(readonly status: number, readonly body: unknown) {}
}
