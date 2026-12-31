import { apiClient } from "./client";

// ---------- Material types ----------

export interface Material {
  id: string;
  store_id: string;
  category: string;
  name_uz: string;
  unit: string;
  price_uzs: number;
  color_hex: string | null;
  texture_key: string | null;
  pbr_roughness: number;
  /** oboy only: this product's real roll size, when known. Unset falls back
   * to the smeta engine's generic default (1.06 x 10.05 m). */
  roll_width_cm?: number | null;
  /** What one selling unit holds (30 kg in a qop, 2.5 m in a plintus dona) and which estimate line the product prices. */
  pack_qty?: number | null;
  pack_unit?: string | null;
  smeta_key?: string | null;
  roll_length_m?: number | null;
  /** A product photo, when the shop has one. */
  image_url?: string | null;
  /** The tile/board's own face photo, which the 3D lays on the surface: a shop's upload, or a
   * face cut from a catalogue row's picture (materials/faces/). Null for a row whose image_url is
   * only a picture of the product (lib/shopSurfaceTexture). */
  texture_url?: string | null;
  /** Board: the real floor area, mm, its face photo shows (width across the image, height
   * down it). Unset for a tile, whose face is one tile (tile_w_mm/tile_h_mm). */
  face_w_mm?: number | null;
  face_h_mm?: number | null;
  /** Tile only: glossy | matte, size in mm (short side first), pol | devor | both. */
  finish?: string | null;
  tile_w_mm?: number | null;
  tile_h_mm?: number | null;
  surface?: string | null;
  /** Parket / laminat only. */
  thickness_mm?: number | null;
  /** A shop's own paint (2026-12-14): the maker, and the m² one litre/kg covers in one coat. */
  brand?: string | null;
  coverage_m2?: number | null;
  /** A shop door or window (2026-12-14): its size in mm, a door's kind (hinged | double_hinged |
   * sliding | double_sliding) and use (ichki | kirish), a window's opening scheme, frame and panes. */
  width_mm?: number | null;
  height_mm?: number | null;
  door_kind?: string | null;
  door_use?: string | null;
  window_opening?: string | null;
  frame_material?: string | null;
  glazing?: number | null;
  /** A shop's electrical product (2026-12-14): a cable's core section (mm², 3-core), a panel's modules. */
  cable_mm2?: number | null;
  panel_modules?: number | null;
  /** A shop's water heater (2026-12-14): its tank, litres. */
  volume_l?: number | null;
  /** A shop's skirting board or radiator (2026-12-14): its body, a sectional radiator's sections as
   *  sold, its heat output, W. */
  body_material?: string | null;
  sections?: number | null;
  heat_w?: number | null;
  /** A shop's building material (2026-12-14): how much of its pack unit one m² takes. */
  consumption_m2?: number | null;
  /** The shop's name, from the public list (GET /materials). */
  store_name?: string | null;
}

export interface MaterialsPage {
  items: Material[];
  total: number;
  page: number;
  per_page: number;
}

export interface MaterialParams {
  studio?: boolean;
  category?: string;
  store?: string;
  /** Case-insensitive substring match against the product's name_uz. */
  q?: string;
  /** Only the products that price this estimate line (e.g. "gipsokarton"). */
  smeta_key?: string;
  /** Tiles for this surface (plus 'both' and tiles that name none). */
  surface?: 'pol' | 'devor';
  page?: number;
  per_page?: number;
}

// ---------- Materials ----------

export async function getMaterials(params: MaterialParams = {}, signal?: AbortSignal): Promise<Material[]> {
  const query = new URLSearchParams(
    Object.fromEntries(
      Object.entries({ studio: true, ...params })
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, String(v)])
    )
  ).toString();
  const page = await apiClient<MaterialsPage>(`/materials${query ? `?${query}` : ""}`, signal ? { signal } : {});
  return page.items;
}
