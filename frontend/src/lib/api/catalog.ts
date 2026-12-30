import { apiClient } from "./client";

// ---------- Furniture (public catalog — do'kon-managed 3D models) ----------

/** A shop-managed 3D model as the public catalog serves it — mirrors
 * `FurnitureOut` in `backend/app/schemas/catalog.py`. This is what the
 * Studio's "3D Modellar" panel merges in alongside the built-in and
 * user-imported models. */
export interface CatalogFurniture {
  id: string;
  store_id: string | null;
  store_name: string | null;
  category: string;
  room_type: string | null;
  placement: "pol" | "devor" | "shift";
  name_uz: string;
  price_estimated?: boolean;
  studio_fixture?: boolean;
  price_uzs: number | null;
  glb_url: string | null;
  thumbnail_url: string | null;
  footprint_w: number | null;
  footprint_d: number | null;
  /** Centimetres; null for models uploaded before it was measured. */
  height_cm?: number | null;
  exact_size?: boolean;
  /** Styles the model suits; empty = every style. Absent in older cached responses. */
  styles?: string[];
  /** Degrees (0/90/180/270) to turn the GLB about +Y so its back is on -Z (see lib/modelYaw).
   * footprint_w/footprint_d are already the turned size. Absent in older cached responses. */
  model_yaw?: number;
}

export interface PaginatedCatalogFurniture {
  items: CatalogFurniture[];
  total: number;
  page: number;
  per_page: number;
}

export interface CatalogFurnitureParams {
  category?: string;
  room_type?: string;
  /** Name search, done on the server so it covers every page. */
  q?: string;
  /** Only this shop's models. */
  store?: string;
  /** Only pieces with a 3-D model — what the studio can place. */
  has_model?: boolean;
  page?: number;
  per_page?: number;
}

export async function listCatalogFurniture(
  params: CatalogFurnitureParams = {}
): Promise<PaginatedCatalogFurniture> {
  const query = new URLSearchParams(
    Object.fromEntries(
      Object.entries(params)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, String(v)])
    )
  ).toString();
  return apiClient<PaginatedCatalogFurniture>(`/furniture${query ? `?${query}` : ""}`);
}

/** The server's largest page (`per_page` is `le=100` in `backend/app/routers/catalog.py`). */
const ALL_PAGE_SIZE = 100;
/** A ceiling on pages read, so a server that keeps saying "more" can't loop us: 2000 models. */
const ALL_MAX_PAGES = 20;

/**
 * Every catalog row matching `params`, read page by page until `total` is reached (or a page
 * comes back empty, or ALL_MAX_PAGES). The Studio needs the whole list: with one page of 100,
 * the 101st model in prod (the toilet, QA #453) never reached the floor ring's «Santexnika».
 * A row seen twice (the list shifted between two requests) is kept once.
 *
 * `fetchPage` is the page reader, `listCatalogFurniture` unless a caller passes its own.
 */
export async function listAllCatalogFurniture(
  params: Omit<CatalogFurnitureParams, "page" | "per_page"> = {},
  fetchPage: (p: CatalogFurnitureParams) => Promise<PaginatedCatalogFurniture> = listCatalogFurniture
): Promise<CatalogFurniture[]> {
  const seen = new Set<string>();
  const all: CatalogFurniture[] = [];
  for (let page = 1; page <= ALL_MAX_PAGES; page++) {
    const res = await fetchPage({ ...params, page, per_page: ALL_PAGE_SIZE });
    for (const item of res.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      all.push(item);
    }
    if (res.items.length === 0 || page * ALL_PAGE_SIZE >= res.total) break;
  }
  return all;
}

/** One live catalog model, e.g. the one the studio was opened to place (`?place=`). */
export async function getCatalogFurniture(id: string): Promise<CatalogFurniture> {
  return apiClient<CatalogFurniture>(`/furniture/${encodeURIComponent(id)}`);
}

// ---------- Model credits (CC BY authors, the public /mualliflar page) ----------

/** A live catalog model whose licence (CC BY 4.0) asks for credit — mirrors `ModelCreditOut`. */
export interface ModelCredit {
  id: string;
  name_uz: string;
  room_type: string | null;
  thumbnail_url: string | null;
  /** The model's own title on Sketchfab. */
  title: string;
  author: string;
  source_url: string;
  license: string;
  license_url: string;
}

export async function listModelCredits(): Promise<ModelCredit[]> {
  return apiClient<ModelCredit[]>("/model-credits");
}
