import { ApiError, apiClient } from "./client";
import { saveBegan, saveSettled } from "@/features/mebel/savesUnderWay";
import { invalidateApartments } from "@/lib/queryClient";
import type { ServiceFeature } from "@/lib/serviceFeatures";
import type { RoomType } from "@/lib/roomType";
import { sameJson } from "@/lib/roomDraft";
import { noteOwnRoomWrite, roomCopy } from "@/lib/roomCopyStamp";

// ---------- Room types ----------

export interface WallElement {
  type: "eshik" | "deraza" | "balkon";
  width: number;
  height: number;
  sill_height?: number;
  position?: number;
  /** Window type id from the windowStyles catalog. */
  style_id?: string | null;
  /** Casement leaves, for windows saved without a style. */
  sashes?: number | null;
  open_angle?: number | null;
  /** Door type (lib/doorKinds). */
  door_kind?: "opening" | "hinged" | "double_hinged" | "sliding" | "double_sliding" | null;
  /** Hinge jamb: nearer `vertices[i]` (start) or `vertices[i + 1]` (end). */
  hinge?: "start" | "end" | null;
  swing?: "in" | "out" | "both" | null;
  /** A shop door or window picked for the opening (lib/shopOpenings), and its photo. */
  shop_material_id?: string | null;
  shop_photo_url?: string | null;
}

export interface RoomWall {
  id: string;
  length: number;
  elements: WallElement[];
}

export interface RoomGeometryData {
  walls: RoomWall[];
  vertices?: [number, number][];
  /** RoomPlan's floor outline (metres, the frame of `vertices`); LiDAR scans only. */
  floor_polygon?: [number, number][] | null;
}

/** One furniture/appliance object detected by the LiDAR RoomPlan scan.
 *  Coordinates are METRES on the app floor plane (x,y), origin at the room
 *  bbox min corner — the SAME convention as `room.geometry.vertices`.
 *  `rotation` is yaw in radians; `width`/`depth`/`height` are the footprint
 *  and height in metres. */
export interface RoomScanObject {
  category:
    | "table" | "chair" | "sofa" | "bed" | "storage" | "refrigerator"
    | "stove" | "sink" | "toilet" | "bathtub" | "washer" | "television"
    | "fireplace" | "stairs" | "other";
  x: number;
  y: number;
  width: number;
  depth: number;
  height: number;
  rotation: number;
  confidence: string;
  /** Per-object photogrammetry scan (Phase 6). Null/absent when this object
   *  was not individually scanned. When `glb_path` is set,
   *  GET /rooms/{id}/room-scan/objects/{index}/model.glb streams it (auth). */
  usdz_path?: string | null;
  glb_path?: string | null;
  /** RoomPlan attribute values (iOS 17+ scans only), e.g. "TableShapeType.circularElliptic". */
  attributes?: string[];
  /** The kind RoomPlan saw: "round_table", "corner_sofa", "armchair"... Absent on older scans. */
  subtype?: string;
}

/** LiDAR room-scan metadata attached to `RoomOut` for scanned (RoomPlan)
 *  rooms. Absent/null for manually-built rooms. Mirrors the backend's
 *  `room_scan` field (Phase 4). */
export interface RoomScan {
  source: "lidar";
  /** «Oddiy» (geometry only, no finish analysis) or «Real»; absent on scans before 2026-12-12 (= real). */
  mode?: "simple" | "real";
  roomplan_version: string;
  scanned_at: string;
  usdz_path: string;
  /** Object-storage key for the streamable GLB, or null until it's produced.
   *  When set, GET /rooms/{id}/room-scan/model.glb streams it (auth cookie). */
  glb_path: string | null;
  object_count: number;
  objects: RoomScanObject[];
  /** Pipe risers / wall boxes found in the scan (see `lib/serviceFeatures`). */
  features?: ServiceFeature[];
  /** The owner has answered the "import what you own?" question for this scan. */
  review_done?: boolean;
  /** The room's old wall, floor and ceiling finish read by the vision model (spec 2026-12-10). */
  finish_analysis?: FinishAnalysis | null;
  finish_status?: "pending" | "done" | "failed";
  finish_status_at?: string;
  /** The owner has answered the "use the current finish?" sheet. */
  finish_review_done?: boolean;
  /** What looked wrong in the scan (backend room_scan_checks, since 2026-12-19), for the review cards. */
  checks?: ScanCheck[];
}

/** A doubtful scan result: a window from floor to ceiling (a curtain?), tile in a dry room (wallpaper?). */
export interface ScanCheck {
  code: "window_floor_to_ceiling" | "tile_in_dry_room" | (string & {});
  status: "unconfirmed" | "answered" | (string & {});
  stage: "geometry" | "finish";
  target: { type: "opening" | "wall_finish"; wall_id: string; element_id?: string | null; kind?: string };
  values: Record<string, unknown>;
  hint?: string;
  message?: string;
  /** The owner's own scan frame of that wall, in our storage (frames analysed since 2026-12-19). */
  frame_url?: string;
  answer?: string;
}

export type ScanCheckAnswer = "window" | "curtain" | "balcony_door" | "oboy" | "tile" | "other";

/** One wall's old finish as the server sends it (room_scan.finish_analysis.walls[id]). */
export interface FinishAnalysisWall {
  kind: "paint" | "oboy" | "tile" | "panel" | "decor_plaster" | "other";
  color: string;
  accent_color?: string;
  tile_height_mm?: number;
  /** A composite wall (since 2026-12-11): strips or panels over the base `color`; diagonal
   *  stripes or a chevron band since 2026-12-12. */
  pattern?: FinishAnalysisPattern;
  /** A picture painted on the wall (since 2026-12-12). */
  mural?: FinishAnalysisMural;
  confidence: number;
}

export interface FinishAnalysisPattern {
  type: "stripes" | "panels" | "diagonal" | "chevron";
  accent_color: string;
  accent_kind: "wood" | "paint" | "stone" | "other";
  /** Stripes and diagonal. */
  accent_width_m?: number;
  /** Stripes and diagonal: centre to centre; panels: one panel's width; chevron: one arrow. */
  spacing_m: number;
  /** Stripes and panels only. */
  orientation?: "vertical" | "horizontal";
  /** Diagonal: degrees from the floor, negative falling to the right. */
  angle_deg?: number;
  /** Diagonal: a second stripe colour. */
  second_color?: string;
  /** Chevron: metres from the ceiling to the band's top, and its height. */
  band_top_m?: number;
  band_height_m?: number;
  points?: "left" | "right";
}

export interface FinishAnalysisMural {
  /** Fractions of the wall: x from its left end as seen facing it, y from the ceiling. */
  x: number;
  y: number;
  width: number;
  height: number;
  colors: string[];
  /** The crop from the scan frame, in our storage. */
  image_key?: string;
  image_url?: string;
}

export interface FinishAnalysisFloor {
  type: "laminate" | "parquet" | "tile" | "linoleum" | "concrete" | "carpet";
  color: string;
  confidence: number;
}

/** The old ceiling, read from the scan's ceiling frames (since 2026-12-11). */
export interface FinishAnalysisCeiling {
  kind: "plain" | "grid" | "panels" | "stretch" | "other";
  color: string;
  confidence: number;
  /** A two-level (plasterboard) ceiling, since 2026-12-19. */
  tiered?: boolean;
}

/** The ceiling lights the model counted on the ceiling frames (since 2026-12-19). */
export interface FinishAnalysisLights {
  chandeliers: number;
  spots: number;
}

/** "desk": a plain desk drawn under desk items RoomPlan found no table for. */
export type ScanEquipmentType = "monitor" | "pc" | "ac" | "projector" | "whiteboard" | "tv" | "radiator" | "desk";

/** A thing RoomPlan has no category for, seen by the per-wall vision call and placed by the server
 *  (backend room_scan_extras.equipment_boxes): one box per piece, in the scan frame (metres, bbox-min
 *  corner of `geometry.vertices` at 0,0), `rotation` the angle of its width axis there. */
export interface ScanEquipmentBox {
  type: ScanEquipmentType;
  label: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  height: number;
  /** Bottom edge above the floor, metres. */
  elevation: number;
  rotation: number;
  wall_id: string | null;
}

/** room_scan.finish_analysis: keyed by Studio wall id, or "ALL". */
export interface FinishAnalysis {
  source: "scan_frames" | "photos";
  analyzed_at: string;
  walls: Record<string, FinishAnalysisWall>;
  floor: FinishAnalysisFloor | null;
  /** Absent in analyses made before 2026-12-11 and for photos. */
  ceiling?: FinishAnalysisCeiling | null;
  /** Since 2026-12-12: the chairs the model saw (re-types RoomPlan's «dining» chairs). */
  chair_kind?: "office" | "visitor" | "dining" | null;
  /** Since 2026-12-12: monitors, PCs, AC, projector, whiteboard, TV — the owner's own, never priced. */
  equipment?: ScanEquipmentBox[];
  /** Since 2026-12-19: chandeliers and spots on the ceiling; null when none were counted. */
  lights?: FinishAnalysisLights | null;
}

/** A catalog piece offered for a scanned object (GET /rooms/{id}/room-scan/matches). */
export interface ScanCatalogPick {
  furniture_id: string;
  name: string;
  category: string;
  placement: "pol" | "devor" | "shift";
  footprint_w: number | null;
  footprint_d: number | null;
  height_cm: number | null;
  price_uzs: number | null;
  thumbnail_url: string | null;
}

export interface ScanMatchItem {
  index: number;
  category: string;
  kind: "furniture" | "washer" | "kitchen_sink" | "unrecognised";
  label: string;
  size_m: { width: number; depth: number; height: number };
  confidence: string;
  default_checked: boolean;
  size_differs: boolean;
  x_mm: number;
  y_mm: number;
  rotation: number;
  scale: number | null;
  wall_id: string | null;
  position_mm: number | null;
  match: ScanCatalogPick | null;
  alternatives: ScanCatalogPick[];
  /** The kind RoomPlan saw (iOS 17+ scans); null or absent otherwise. Catalog picks of that kind come first. */
  subtype?: string | null;
  /** A desk row joined from several scanned tables (since 2026-12-12): all their scan indexes. */
  merged_from?: number[] | null;
  /** No catalog model of its size and shape (since 2026-12-19): drawn as a plain box of the scanned size. */
  generic?: boolean;
}

export interface ScanMatchesResponse {
  review_done: boolean;
  items: ScanMatchItem[];
}

export interface Room {
  id: string;
  apartment_id: string;
  name: string;
  // Synthetic fields — always set by StudioPage.localRoom before being consumed
  /** The room's kind; null/absent for rooms made before types existed (guess from the name). */
  room_type?: RoomType | null;
  area: number;
  ceiling_height: number;
  width: number;
  length: number;
  num_doors: number;
  num_windows: number;
  has_balcony: boolean;
  renovation_level: string;
  design_state: Record<string, unknown>;
  created_at: string;
  // Backend API fields (RoomOut schema) — all optional/nullable
  ceiling_h?: number | null;
  geometry?: RoomGeometryData | null;
  surfaces?: Record<string, unknown> | null;
  furniture_layout?: unknown[] | null;
  state?: Record<string, unknown> | null;
  floor_area?: number | null;
  net_wall_area?: number | null;
  perimeter?: number | null;
  openings_count?: number | null;
  updated_at?: string | null;
  /** Captured 3D-viewport snapshot, shown as the project-card image. Null until first captured. */
  thumbnail_url?: string | null;
  /** LiDAR RoomPlan scan data — present only for scanned rooms (Phase 4/5). */
  room_scan?: RoomScan | null;
}

export interface CreateRoomData {
  name: string;
  room_type?: RoomType | null;
  ceiling_h: number;
  geometry: RoomGeometryData;
}

export interface UpdateRoomData {
  name?: string;
  /** Absent leaves the type as it is; null clears it. */
  room_type?: RoomType | null;
  ceiling_h?: number;
  geometry?: RoomGeometryData;
  surfaces?: Record<string, unknown>;
  furniture_layout?: unknown[];
  state?: Record<string, unknown>;
  /** @deprecated use state instead */
  design_state?: Record<string, unknown>;
  /** The `updated_at` last read: when the room has changed since, nothing is written (`RoomChangedError`). */
  expected_updated_at?: string;
}

// ---------- Rooms ----------

export async function getRooms(aptId: string): Promise<Room[]> {
  return apiClient<Room[]>(`/apartments/${aptId}/rooms`);
}

export async function createRoom(
  aptId: string,
  data: CreateRoomData
): Promise<Room> {
  const room = await apiClient<Room>(`/apartments/${aptId}/rooms`, {
    method: "POST",
    body: JSON.stringify(data),
  });
  invalidateApartments();
  return room;
}

export async function getRoom(roomId: string, signal?: AbortSignal): Promise<Room> {
  return apiClient<Room>(`/rooms/${roomId}`, { signal });
}

export async function getScanMatches(roomId: string): Promise<ScanMatchesResponse> {
  return apiClient<ScanMatchesResponse>(`/rooms/${roomId}/room-scan/matches`);
}

export async function markScanReviewed(
  roomId: string,
  imported: boolean,
): Promise<{ review_done: true; stage: string | null }> {
  return apiClient<{ review_done: true; stage: string | null }>(`/rooms/${roomId}/room-scan/review`, {
    method: "POST",
    body: JSON.stringify({ imported }),
  });
}

/**
 * The fallback photos of the room (spec 2026-12-10): 3–6 images (already downscaled), read by the vision
 * model into room_scan.finish_analysis. 429 carries the daily-limit message, 502 a model failure.
 */
export async function uploadFinishPhotos(
  roomId: string,
  files: Blob[],
): Promise<{ finish_analysis: FinishAnalysis; finish_review_done: false }> {
  const form = new FormData();
  files.forEach((f, i) => form.append("photos", f, `photo-${i + 1}.jpg`));
  return apiClient<{ finish_analysis: FinishAnalysis; finish_review_done: false }>(
    `/rooms/${roomId}/room-scan/photos`, { method: "POST", body: form },
  );
}

/** The owner's answer to a scan check; a finish answer comes back with the rewritten analysis. */
export async function answerScanCheck(
  roomId: string,
  body: { code: string; wall_id: string; element_id?: string | null; answer: ScanCheckAnswer },
): Promise<{ checks: ScanCheck[]; finish_analysis: FinishAnalysis | null }> {
  return apiClient<{ checks: ScanCheck[]; finish_analysis: FinishAnalysis | null }>(
    `/rooms/${roomId}/room-scan/checks/answer`, { method: "POST", body: JSON.stringify(body) },
  );
}

/** The owner has answered «Devor va pol» in the scan sheet. */
export async function markFinishReviewed(roomId: string): Promise<{ finish_review_done: true }> {
  return apiClient<{ finish_review_done: true }>(`/rooms/${roomId}/room-scan/finish-review`, { method: "POST" });
}

/**
 * The room was changed elsewhere after the `expected_updated_at` the PATCH sent (409), so nothing was
 * written. Told by the status: the server's message is in the app's language.
 */
export class RoomChangedError extends Error {
  constructor() {
    super("Room changed since it was read");
    this.name = "RoomChangedError";
  }
}

/**
 * Browsers refuse a keepalive request whose body is over 64 KB (all keepalive requests in flight
 * together). A bigger save goes as a plain request: it may be cut off as the page closes, and the
 * studio's local draft (lib/roomDraft) is what keeps it then.
 */
export const KEEPALIVE_MAX_BODY = 60_000;

export async function updateRoom(
  roomId: string,
  data: UpdateRoomData,
  /** `keepalive`: sent as the page closes (pagehide), so the request outlives it. `copy`: the copy in the
   *  store that this write is of, when it is sent again and another may be there by now; `false`: of none. */
  { keepalive = false, copy = roomCopy() }: { keepalive?: boolean; copy?: ReturnType<typeof roomCopy> | false } = {},
): Promise<Room> {
  const body = JSON.stringify(data);
  const small = keepalive && new Blob([body]).size <= KEEPALIVE_MAX_BODY;
  try {
    const saving = apiClient<Room>(`/rooms/${roomId}`, {
      method: "PATCH",
      body,
      ...(small ? { keepalive: true } : {}),
    });
    // A sign-out waits for it: the room's draft on this device goes then.
    saveBegan({ projectId: `room:${roomId}`, writer: "", done: saving, handOver() {} });
    const saved = await saving;
    // This tab wrote the room: the studio's copy stamp follows, or its next guarded save would be
    // refused by this tab's own write (a room-type pick).
    if (saved?.updated_at) noteOwnRoomWrite(roomId, saved.updated_at, copy);
    return saved;
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) throw new RoomChangedError();
    throw e;
  }
}

/**
 * Sets some keys of a room's `state` without touching the rest. The API
 * replaces `state` wholesale, so a partial write has to start from the
 * server's own latest copy — never from a copy held in the page, which may be
 * stale or (the studio's synthetic room) have no state at all (QA X1,
 * 2026-12-02). The write is guarded by the `updated_at` it read; a save landing
 * in between is read again and merged into, not overwritten. The studio's
 * stamp follows only from the copy read here: another device's state in it is
 * not the store's, and the next save has to ask about it (finding 710-3).
 */
export async function mergeRoomState(
  roomId: string,
  patch: Record<string, unknown>,
  attempts = 3,
  previousPosition?: { x: number; z: number } | null,
): Promise<Room> {
  for (let i = 1; ; i++) {
    const latest = await getRoom(roomId);
    const position = latest.state?.layoutPos;
    if (previousPosition !== undefined && position != null &&
        !sameJson(position, previousPosition) && !sameJson(position, patch.layoutPos)) throw new RoomChangedError();
    const state = { ...((latest.state ?? {}) as Record<string, unknown>), ...patch };
    await saveSettled(`room:${roomId}`); // what was read may be this tab's own save, its answer on the way
    const copy = roomCopy();
    try {
      return await updateRoom(roomId, {
        state,
        ...(latest.updated_at ? { expected_updated_at: latest.updated_at } : {}),
      }, { copy: copy?.at === latest.updated_at ? copy : false });
    } catch (e) {
      if (e instanceof RoomChangedError && i < attempts) continue;
      // A dropped reply can hide a committed layout. Only advance this
      // exact copy if a fresh read confirms everything that was sent.
      if (e instanceof TypeError && copy && copy.at === latest.updated_at) {
        const read = await getRoom(roomId).catch(() => null);
        if (read?.id === roomId && read.updated_at && roomCopy() === copy && copy.at === latest.updated_at &&
            sameJson({ ...read, updated_at: null }, { ...latest, state, updated_at: null })) {
          noteOwnRoomWrite(roomId, read.updated_at, copy);
          return read;
        }
      }
      throw e;
    }
  }
}

/** Upload a captured 3D-viewport snapshot (JPEG blob) as the room's project-card thumbnail. */
export async function uploadRoomThumbnail(roomId: string, blob: Blob): Promise<Room> {
  const form = new FormData();
  form.append("file", blob, "thumbnail.jpg");
  return apiClient<Room>(`/rooms/${roomId}/thumbnail`, { method: "POST", body: form });
}

export async function deleteRoom(roomId: string): Promise<void> {
  await apiClient<void>(`/rooms/${roomId}`, {
    method: "DELETE",
  });
  invalidateApartments();
}

// ---------- Room sharing (public read-only links) ----------

export interface ShareLinkData {
  share_token: string;
}

/** Owner-only. Idempotent: returns the room's existing token if it already has one. */
export async function createShareLink(roomId: string): Promise<ShareLinkData> {
  return apiClient<ShareLinkData>(`/rooms/${roomId}/share`, {
    method: "POST",
  });
}

/** Owner-only. Clears the room's share token; any outstanding link 404s afterwards. */
export async function revokeShareLink(roomId: string): Promise<void> {
  return apiClient<void>(`/rooms/${roomId}/share`, {
    method: "DELETE",
  });
}

/**
 * Read-only room shape served by GET /public/rooms/{token} — no auth.
 * Deliberately NOT the full Room type: no id, no apartment_id, no owner
 * reference, just enough to render the 3D view (see SharedRoomPage).
 */
export interface PublicRoom {
  hidden_furniture?: boolean;
  room_type?: RoomType | null;
  name: string;
  ceiling_h: number | null;
  geometry: RoomGeometryData | null;
  surfaces: Record<string, unknown> | null;
  /** Design, visible models and fixture geometry for the read-only view. */
  state: Record<string, unknown> | null;
}

export async function getPublicRoom(token: string): Promise<PublicRoom> {
  return apiClient<PublicRoom>(`/public/rooms/${encodeURIComponent(token)}`);
}
