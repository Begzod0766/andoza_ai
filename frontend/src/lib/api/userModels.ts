import { apiClient } from "./client";
import { queryClient } from "@/lib/queryClient";
import { USER_MODELS_KEY } from "@/lib/userShelf";

// ---------- User-imported 3D models ----------
//
// The durable copy of a studio import. The browser keeps its IndexedDB copy
// for instant loads; this is what brings a model back after cleared site
// data or on another device. Personal, not shared: every route acts on the
// current user's own models only.

export interface UserModelOut {
  id: string;
  name: string;
  category: string | null;
  placement: string | null;
  price_uzs: number | null;
  scale: number;
  size_w_m: number;
  size_d_m: number;
  size_h_m: number;
  has_textures: boolean;
  /** Absolute URL — fetched straight into the GLB loader. */
  url: string;
  thumbnail_url: string | null;
  content_type: string;
  size_bytes: number;
  created_at: string;
  // A piece made in a /mebel project (PR #711). Optional, so the answer of an older server still reads.
  /** Its project; null once that is deleted. */
  mebel_project_id?: string | null;
  /** Which half of it. Set = a made piece, whether or not the project is still there. */
  mebel_part?: "floor" | "wall" | null;
  /** Goes up whenever the file is replaced or the piece emptied. */
  version?: number;
  /** No file (`url` is ""): to be shown nowhere. */
  is_empty?: boolean;
  price_incomplete?: boolean;
  /** Has floor cabinets, so a kitchen sink may stand in it. */
  has_base?: boolean;
}

/** Models deleted from this page. The list may have been read just before and answered just after,
 *  or be one kept from earlier: neither may put the model back on the shelf. A made piece is another
 *  matter: deleting one only empties its row, which stays in the list and may be filled again. */
const deleted = new Set<string>();
const standing = (rows: UserModelOut[]) => rows.filter((m) => m.mebel_part || !deleted.has(m.id));

/** The models edited from this page, as the server answered, and when by `turn`. A list asked for before that
 *  may say what they were before the edit, and would undo it on the shelf. */
const edited = new Map<string, { row: UserModelOut; turn: number }>();
let turn = 0;

export async function listUserModels(): Promise<UserModelOut[]> {
  const asked = ++turn;
  const rows = standing(await apiClient<UserModelOut[]>("/user-models"));
  return rows.map((m) => { const e = edited.get(m.id); return e && e.turn > asked ? e.row : m; });
}

/** Upload a converted GLB (with its rendered JPEG preview when there is one).
 * Re-uploading the same bytes returns the existing entry, metadata refreshed. */
export async function uploadUserModel(
  file: Blob,
  meta: {
    name: string;
    scale: number;
    size_w_m: number;
    size_d_m: number;
    size_h_m: number;
    has_textures: boolean;
    category?: string;
    placement?: string;
    price_uzs?: number;
  },
  thumbnail?: Blob,
): Promise<UserModelOut> {
  const form = new FormData();
  form.append("file", file, "model.glb");
  form.append("name", meta.name);
  form.append("scale", String(meta.scale));
  form.append("size_w_m", String(meta.size_w_m));
  form.append("size_d_m", String(meta.size_d_m));
  form.append("size_h_m", String(meta.size_h_m));
  form.append("has_textures", String(meta.has_textures));
  if (meta.category) form.append("category", meta.category);
  if (meta.placement) form.append("placement", meta.placement);
  if (meta.price_uzs != null) form.append("price_uzs", String(meta.price_uzs));
  if (thumbnail) form.append("thumbnail", thumbnail, "thumb.jpg");
  return apiClient<UserModelOut>("/user-models", { method: "POST", body: form });
}

export async function updateUserModel(
  id: string,
  patch: Partial<{ name: string; category: string; placement: string; price_uzs: number }>,
  signal?: AbortSignal,
): Promise<UserModelOut> {
  const row = await apiClient<UserModelOut>(`/user-models/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
    signal,
  });
  edited.set(id, { row, turn: ++turn });
  queryClient.setQueriesData<UserModelOut[]>({ queryKey: USER_MODELS_KEY }, (rows) => rows?.map((m) => (m.id === id ? row : m)));
  return row;
}

export async function deleteUserModel(id: string): Promise<void> {
  deleted.add(id);
  queryClient.setQueriesData<UserModelOut[]>({ queryKey: USER_MODELS_KEY }, (rows) => rows && standing(rows));
  await apiClient<void>(`/user-models/${id}`, { method: "DELETE" });
}

/** Takes a made piece off the Studio. The same request, but its row stays in the list, emptied: the copy of the
 *  list kept from before, and an answer on its way since, would put the piece back on the shelf. */
export async function emptyMadeModel(id: string, version?: number): Promise<void> {
  await apiClient<void>(`/user-models/${id}`, { method: "DELETE" });
  queryClient.setQueriesData<UserModelOut[]>({ queryKey: USER_MODELS_KEY }, (rows) =>
    rows?.map((m) => {
      if (m.id !== id || m.is_empty || (version != null && (m.version ?? 1) > version + 1)) return m;
      return { ...m, url: "", is_empty: true, version: (version ?? m.version ?? 1) + 1 };
    }));
  void queryClient.invalidateQueries({ queryKey: USER_MODELS_KEY });
}
