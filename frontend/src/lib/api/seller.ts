import { apiClient } from "./client";
import type { FurnitureStyle } from "../furnitureStyles";
import type { ModelYaw } from "../modelYaw";
import type { AdminFurnitureCategory, AdminPlacement, AdminRoomType } from "./admin";
import type { OrderLine, OrderStatus } from "./orders";
import type { Wallpaper } from "./wallpapers";

/** Where a shop or a model stands with the admins. Anything but "approved" is
 *  hidden from the public catalog. */
export type ModerationStatus = "pending" | "approved" | "rejected";

export interface SellerStore {
  id: string;
  name: string;
  district: string | null;
  phone: string | null;
  telegram: string | null;
  /** Street address and map point (null until the shop sets them). */
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  logo_color: string | null;
  partner_tier: string;
  status: ModerationStatus;
  moderation_note: string | null;
  is_active: boolean;
  created_at: string;
}

export interface SellerModel {
  id: string;
  category: AdminFurnitureCategory;
  room_type: AdminRoomType | null;
  placement: AdminPlacement;
  name_uz: string;
  price_uzs: number | null;
  glb_url: string | null;
  thumbnail_url: string | null;
  footprint_w: number | null;
  footprint_d: number | null;
  /** Centimetres; measured from the model on upload, null for older models. */
  height_cm?: number | null;
  /** Styles the model suits; empty = every style. */
  styles?: string[];
  /** Who set the styles: null = nobody yet. */
  styles_source?: string | null;
  is_active: boolean;
  status: ModerationStatus;
  moderation_note: string | null;
  created_at: string;
}

export interface SellerModelPage {
  items: SellerModel[];
  total: number;
  page: number;
  per_page: number;
}

export interface StoreApplication {
  name: string;
  district?: string | null;
  phone?: string | null;
  telegram?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  logo_color?: string | null;
}

/** The caller's shop, or null when they have not applied yet. */
export async function getMyStore(): Promise<SellerStore | null> {
  return apiClient<SellerStore | null>("/seller/store");
}

export async function applyForStore(input: StoreApplication): Promise<SellerStore> {
  return apiClient<SellerStore>("/seller/store", { method: "POST", body: JSON.stringify(input) });
}

export async function updateMyStore(patch: Partial<StoreApplication>): Promise<SellerStore> {
  return apiClient<SellerStore>("/seller/store", { method: "PATCH", body: JSON.stringify(patch) });
}

export async function resubmitMyStore(): Promise<SellerStore> {
  return apiClient<SellerStore>("/seller/store/resubmit", { method: "POST" });
}

export async function listMyModels(page = 1): Promise<SellerModelPage> {
  return apiClient<SellerModelPage>(`/seller/furniture?page=${page}&per_page=100`);
}

export interface UploadModelInput {
  file: File;
  thumbnail?: File | null;
  name_uz: string;
  category: AdminFurnitureCategory;
  room_type?: AdminRoomType | null;
  placement?: AdminPlacement;
  price_uzs?: number | null;
  /** The model's real size in centimetres, measured from the file. */
  footprint_w?: number | null;
  footprint_d?: number | null;
  height_cm?: number | null;
  /** Which way the model faces: degrees about +Y that turn its back to -Z. Omitted = 0. */
  model_yaw?: ModelYaw;
  /** Styles the model suits; empty or omitted = every style. */
  styles?: FurnitureStyle[];
}

/** Upload a .glb into the caller's shop. It waits for an admin before it shows. */
export async function uploadMyModel(input: UploadModelInput): Promise<SellerModel> {
  const form = new FormData();
  form.append("file", input.file);
  if (input.thumbnail) form.append("thumbnail", input.thumbnail);
  form.append("name_uz", input.name_uz);
  form.append("category", input.category);
  if (input.room_type) form.append("room_type", input.room_type);
  if (input.placement) form.append("placement", input.placement);
  if (input.price_uzs != null) form.append("price_uzs", String(input.price_uzs));
  if (input.footprint_w != null) form.append("footprint_w", String(input.footprint_w));
  if (input.footprint_d != null) form.append("footprint_d", String(input.footprint_d));
  if (input.height_cm != null) form.append("height_cm", String(input.height_cm));
  if (input.model_yaw != null) form.append("model_yaw", String(input.model_yaw));
  if (input.styles?.length) form.append("styles", input.styles.join(","));
  return apiClient<SellerModel>("/seller/furniture", { method: "POST", body: form });
}

export async function updateMyModel(
  id: string,
  patch: Partial<{ name_uz: string; price_uzs: number | null; is_active: boolean; styles: FurnitureStyle[];
    footprint_w: number; footprint_d: number; height_cm: number }>,
): Promise<SellerModel> {
  return apiClient<SellerModel>(`/seller/furniture/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export async function deleteMyModel(id: string): Promise<void> {
  return apiClient<void>(`/seller/furniture/${id}`, { method: "DELETE" });
}

export interface UploadMyWallpaperInput {
  file: File;
  name: string;
  priceUzs: number;
  widthCm: number;
  totalLengthM: number;
  /** The pattern's repeat height, cm; null/absent: none given (0 clears it on an edit). */
  rapportCm?: number | null;
  /** «Fotoni tekislash»: even out the photo's own light. Absent: left as it is. */
  flattened?: boolean;
  /** Brightness 0.6–1.8 applied on the server (1 = as is). Absent: the server's suggestion with a
   *  new photo, unchanged on an edit without one. */
  brightness?: number;
  /** The slider's mode, said outright (backend `brightness_mode`, review 2026-12-21): "auto" = the
   *  server's suggestion (never with `brightness`; on an edit «Avtoga qaytarish»), "manual" = the
   *  shop's own value (with `brightness`; on an edit alone it keeps the value the oboy has now),
   *  even when it equals the suggestion. */
  brightnessMode?: "auto" | "manual";
}

/** The server's suggested brightness for a photo the form holds (stores nothing). `flattened` as
 *  the upload will send it: true evens it out first, absent lets the automatic pass decide. */
export async function suggestWallpaperBrightness(file: File, flattened?: boolean, wallpaperId?: string): Promise<number> {
  const form = new FormData();
  form.append("image", file);
  if (flattened !== undefined) form.append("flattened", String(flattened));
  // An edit's new photo: the server decides with that oboy's pattern, as its background pass will.
  if (wallpaperId) form.append("wallpaper_id", wallpaperId);
  const out = await apiClient<{ brightness: number }>("/seller/wallpapers/auto-brightness", { method: "POST", body: form });
  return out.brightness;
}

export async function listMyWallpapers(): Promise<Wallpaper[]> {
  return apiClient<Wallpaper[]>("/seller/wallpapers");
}

/** Add an oboy to the caller's shop. It waits for an admin before it shows. */
export async function uploadMyWallpaper(input: UploadMyWallpaperInput): Promise<Wallpaper> {
  const form = new FormData();
  form.append("file", input.file);
  form.append("name", input.name);
  form.append("price_uzs", String(input.priceUzs));
  form.append("width_cm", String(input.widthCm));
  form.append("total_length_m", String(input.totalLengthM));
  if (input.rapportCm) form.append("rapport_cm", String(input.rapportCm));
  if (input.flattened) form.append("flattened", "true");
  if (input.brightness !== undefined) form.append("brightness", String(input.brightness));
  if (input.brightnessMode) form.append("brightness_mode", input.brightnessMode);
  return apiClient<Wallpaper>("/seller/wallpapers", { method: "POST", body: form });
}

/** Only the fields given are sent. Replacing the image is refused once approved. */
export async function updateMyWallpaper(
  id: string,
  patch: Partial<UploadMyWallpaperInput>,
): Promise<Wallpaper> {
  const form = new FormData();
  if (patch.file) form.append("file", patch.file);
  if (patch.name !== undefined) form.append("name", patch.name);
  if (patch.priceUzs !== undefined) form.append("price_uzs", String(patch.priceUzs));
  if (patch.widthCm !== undefined) form.append("width_cm", String(patch.widthCm));
  if (patch.totalLengthM !== undefined) form.append("total_length_m", String(patch.totalLengthM));
  if (patch.rapportCm !== undefined) form.append("rapport_cm", String(patch.rapportCm ?? 0));
  if (patch.flattened !== undefined) form.append("flattened", String(patch.flattened));
  if (patch.brightness !== undefined) form.append("brightness", String(patch.brightness));
  if (patch.brightnessMode) form.append("brightness_mode", patch.brightnessMode);
  return apiClient<Wallpaper>(`/seller/wallpapers/${encodeURIComponent(id)}`, { method: "PATCH", body: form });
}

export async function deleteMyWallpaper(id: string): Promise<void> {
  return apiClient<void>(`/seller/wallpapers/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// ---------- Shop tile / boards / paint / doors / windows (/seller/materials) ----------

/** The kinds a shop adds as a `materials` row (backend app.services.seller_kinds.SELLER_KINDS). */
export type SellerMaterialCategory =
  | "plitka" | "parket" | "laminat" | "boyoq" | "eshik" | "deraza"
  | "natyajnoy" | "gipsokarton" | "profil" | "led_lenta" | "galtel"
  | "rozetka" | "vyklyuchatel" | "kabel" | "shchit" | "chiroq"
  | "smesitel" | "sifon" | "sochiq_quritgich" | "boyler" | "installyatsiya" | "santex_qism"
  | "plintus" | "radiator"
  // Building materials (step 7): each named as the estimate key it prices.
  | "suvoq" | "shpatlyovka" | "grunt" | "plitka_yelimi" | "zatirka" | "gidro_mastika" | "gidro_lenta" | "skinali" | "styajka" | "silikon";

/** One of the shop's own material rows (tile, board, paint, door, window), any status. */
export interface SellerMaterial {
  id: string;
  category: SellerMaterialCategory | string;
  name: string;
  price_uzs: number;
  image_url: string | null;
  status: ModerationStatus;
  moderation_note: string | null;
  /** Tile only. */
  finish: "glossy" | "matte" | null;
  tile_w_mm: number | null;
  tile_h_mm: number | null;
  surface: "pol" | "devor" | "both" | null;
  /** Board only, optional. */
  thickness_mm: number | null;
  /** Board only: the real floor area its photo shows, mm (across the image, down it). */
  face_w_mm?: number | null;
  face_h_mm?: number | null;
  /** What `price_uzs` is for: m2 (tile, boards) or dona (a can of paint, a door, a window). */
  unit?: string | null;
  /** Paint (required), door / window (optional): #RRGGBB. */
  color_hex?: string | null;
  /** Paint: the can's size, in litr or kg, and m² one litre / kg covers (one coat).
   *  Profile, LED strip, cornice: one piece's length in m. Gypsum board: the sheet's m². */
  pack_qty?: number | null;
  pack_unit?: "litr" | "kg" | "m" | "m2" | null;
  coverage_m2?: number | null;
  /** A building material (2026-12-14): how much of its pack unit one m² takes (plaster: a 10 mm layer). */
  consumption_m2?: number | null;
  /** Paint, door, window: optional. */
  brand?: string | null;
  /** Door / window / gypsum board sheet: the product's size, mm. */
  width_mm?: number | null;
  height_mm?: number | null;
  door_kind?: "hinged" | "double_hinged" | "sliding" | "double_sliding" | null;
  door_use?: "ichki" | "kirish" | null;
  window_opening?: "fixed" | "casement" | "tilt_turn" | "sliding" | null;
  frame_material?: "pvc" | "aluminum" | "wood" | null;
  glazing?: number | null;
  /** Electrical (2026-12-14): the estimate line it prices (a socket's, switch's or light's variant,
   *  e.g. "rozetka_2", "light:pendant"; a cable's follows its section), a cable's section in mm²,
   *  a panel's module count. */
  smeta_key?: string | null;
  cable_mm2?: number | null;
  panel_modules?: number | null;
  /** Plumbing (2026-12-14): a water heater's tank, litres. */
  volume_l?: number | null;
  /** Skirting / radiator (2026-12-14): its body (mdf, pvc, wood, aluminum, polyurethane / aluminum,
   *  bimetal, steel), a sectional radiator's sections as sold, its heat output in W. A plinth keeps
   *  its height × thickness in height_mm × width_mm and a piece's length in pack_qty (m). */
  body_material?: string | null;
  sections?: number | null;
  heat_w?: number | null;
  created_at: string;
}

/** The kind-specific fields the server takes (each field type of a kind fills some). An
 *  optional text field sent empty ("") clears it on an edit (brand, coverage_m2, color_hex). */
export interface SellerMaterialFields {
  finish?: string;
  tile_w_mm?: number;
  tile_h_mm?: number;
  surface?: string;
  thickness_mm?: number;
  face_w_mm?: number;
  face_h_mm?: number;
  color_hex?: string;
  pack_qty?: number;
  pack_unit?: string;
  coverage_m2?: number | "";
  consumption_m2?: number | "";
  brand?: string;
  width_mm?: number | "";
  height_mm?: number | "";
  door_kind?: string;
  door_use?: string;
  window_opening?: string;
  frame_material?: string;
  glazing?: number;
  cable_mm2?: number;
  panel_modules?: number;
  smeta_key?: string;
  volume_l?: number;
  body_material?: string;
  sections?: number | "";
  heat_w?: number | "";
}

/** Every kind field, in the order they go in the form data. */
const MATERIAL_FIELD_KEYS = [
  "finish", "tile_w_mm", "tile_h_mm", "surface", "thickness_mm", "face_w_mm", "face_h_mm",
  "color_hex", "pack_qty", "pack_unit", "coverage_m2", "consumption_m2", "brand",
  "width_mm", "height_mm", "door_kind", "door_use", "window_opening", "frame_material", "glazing",
  "cable_mm2", "panel_modules", "smeta_key", "volume_l", "body_material", "sections", "heat_w",
] as const satisfies readonly (keyof SellerMaterialFields)[];

export interface SellerMaterialInput extends SellerMaterialFields {
  category: SellerMaterialCategory;
  name: string;
  priceUzs: number;
}

function materialForm(fields: Partial<SellerMaterialInput>, file?: File | null): FormData {
  const form = new FormData();
  if (file) form.append("file", file);
  if (fields.category !== undefined) form.append("category", fields.category);
  if (fields.name !== undefined) form.append("name", fields.name);
  if (fields.priceUzs !== undefined) form.append("price_uzs", String(fields.priceUzs));
  for (const key of MATERIAL_FIELD_KEYS) {
    const v = fields[key];
    if (v !== undefined && v !== null) form.append(key, String(v));
  }
  return form;
}

export async function listMyMaterials(): Promise<SellerMaterial[]> {
  return apiClient<SellerMaterial[]>("/seller/materials");
}

/** Add a material to the caller's shop; it waits for an admin. Only paint may come without a photo. */
export async function addMyMaterial(file: File | null, input: SellerMaterialInput): Promise<SellerMaterial> {
  return apiClient<SellerMaterial>("/seller/materials", { method: "POST", body: materialForm(input, file) });
}

/** Only the fields given are sent. A new photo is refused once approved; a price or property
 *  change on an approved row sends it back to review. */
export async function updateMyMaterial(
  id: string,
  patch: Partial<SellerMaterialInput>,
  file?: File | null,
): Promise<SellerMaterial> {
  return apiClient<SellerMaterial>(`/seller/materials/${encodeURIComponent(id)}`, {
    method: "PATCH", body: materialForm(patch, file),
  });
}

/** A pending/rejected row is deleted; an approved one is taken out of the shop. */
export async function deleteMyMaterial(id: string): Promise<void> {
  return apiClient<void>(`/seller/materials/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// ---------- Admin moderation ----------

export interface PendingStore extends SellerStore {
  owner_user_id: string | null;
}

export interface PendingModel extends SellerModel {
  store_id: string | null;
  store_name: string | null;
}

/** A craftsman's application (`ustalar` row), as the moderator sees it. */
export interface PendingUsta {
  id: string;
  name: string;
  category: string;
  district: string | null;
  phone: string;
  telegram: string | null;
  price_min: number | null;
  price_max: number | null;
  status: ModerationStatus;
  moderation_note: string | null;
  owner_user_id: string | null;
  created_at: string;
}

export interface PendingQueue {
  stores: PendingStore[];
  furniture: PendingModel[];
  /** Absent on a server that predates self-service ustalar. */
  ustalar?: PendingUsta[];
  /** Absent on a server that predates seller wallpapers. */
  wallpapers?: Wallpaper[];
  /** Shops' tile and parquet/laminate (2026-12-12); absent on an older server. */
  materials?: PendingMaterial[];
}

/** A shop's own tile or parquet/laminate waiting for review. */
export interface PendingMaterial {
  id: string;
  category: "plitka" | "parket" | "laminat" | string;
  name: string;
  price_uzs: number;
  image_url: string | null;
  status: ModerationStatus;
  moderation_note: string | null;
  /** Tile: glossy | matte. Paint: matte | satin | glossy. */
  finish: "glossy" | "matte" | "satin" | null;
  tile_w_mm: number | null;
  tile_h_mm: number | null;
  surface: "pol" | "devor" | "both" | null;
  /** Parquet / laminate only, optional. */
  thickness_mm: number | null;
  /** Parquet / laminate only: the floor area its photo shows, mm. */
  face_w_mm?: number | null;
  face_h_mm?: number | null;
  /** Paint (2026-12-14): sold by the can, `price_uzs` is the can's price; finish matte|satin|glossy. */
  unit?: string | null;
  color_hex?: string | null;
  pack_qty?: number | null;
  pack_unit?: "litr" | "kg" | string | null;
  coverage_m2?: number | null;
  consumption_m2?: number | null;
  brand?: string | null;
  /** Door / window (2026-12-14), sold by the piece: size in mm, a door's kind and use, a
   *  window's opening scheme, frame material and panes. */
  width_mm?: number | null;
  height_mm?: number | null;
  door_kind?: string | null;
  door_use?: string | null;
  window_opening?: string | null;
  frame_material?: string | null;
  glazing?: number | null;
  smeta_key?: string | null;
  cable_mm2?: number | null;
  panel_modules?: number | null;
  volume_l?: number | null;
  body_material?: string | null;
  sections?: number | null;
  heat_w?: number | null;
  created_at: string;
  store_id: string;
  store_name: string | null;
}

export async function getPendingQueue(): Promise<PendingQueue> {
  return apiClient<PendingQueue>("/admin/moderation/pending");
}

export type ModerationTarget = "stores" | "furniture" | "ustalar" | "wallpapers" | "materials";

export async function approvePending(target: ModerationTarget, id: string): Promise<void> {
  return apiClient<void>(`/admin/moderation/${target}/${id}/approve`, { method: "POST" });
}

export async function rejectPending(target: ModerationTarget, id: string, note: string): Promise<void> {
  return apiClient<void>(`/admin/moderation/${target}/${id}/reject`, {
    method: "POST",
    body: JSON.stringify({ note }),
  });
}

/** An order as the shop that must fulfil it sees it. */
export interface SellerOrder {
  id: string;
  dealer_name: string;
  total_uzs: number;
  status: OrderStatus | string;
  delivery_address: string | null;
  phone: string | null;
  payment_method: string | null;
  /** "unpaid" | "paid_on_delivery"; missing from an older server. */
  payment_status?: string;
  cancelled_by: string | null;
  cancel_reason: string | null;
  created_at: string;
  lines: OrderLine[];
}

/** Record that the courier took the money on delivery (or undo a wrong tap). Allowed once it has left. */
export async function setMyOrderPayment(id: string, paymentStatus: "unpaid" | "paid_on_delivery"): Promise<SellerOrder> {
  return apiClient<SellerOrder>(`/seller/orders/${encodeURIComponent(id)}/payment`, {
    method: "PATCH",
    body: JSON.stringify({ payment_status: paymentStatus }),
  });
}

export async function listMyOrders(page = 1, perPage = 50): Promise<SellerOrder[]> {
  return apiClient<SellerOrder[]>(`/seller/orders?page=${page}&per_page=${perPage}`);
}

/** Move an order to its next stage; the server refuses anything but the next one. */
export async function advanceMyOrder(id: string, status: OrderStatus): Promise<SellerOrder> {
  return apiClient<SellerOrder>(`/seller/orders/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

/** Cancel an order the shop cannot fill; the reason is shown to the buyer. Allowed until it has left. */
export async function cancelMyOrder(id: string, reason: string): Promise<SellerOrder> {
  return apiClient<SellerOrder>(`/seller/orders/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status: "cancelled", reason }),
  });
}
