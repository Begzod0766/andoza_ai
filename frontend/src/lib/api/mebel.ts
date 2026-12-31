import { ApiError, apiClient } from "./client";
import { getMaterials, type Material } from "./materials";
import { KEEPALIVE_MAX_BODY } from "./rooms";
import { EMPTY_PRICE_BOOK } from "@/features/mebel/engine";
import type { FurnitureProject, PriceBook } from "@/features/mebel/engine";

/** The /mebel mini-app's storage: projects and the workshop's price book. */
export interface MebelProjectSummary {
  id: string;
  name: string;
  updated_at: string;
  /** Counted from the stored project, so two of one name can be told apart. */
  cabinets?: number;
  free_parts?: number;
  cut_at?: string | null;
}

export interface MebelProject {
  id: string;
  name: string;
  data: FurnitureProject;
  /** Moves with every save; the next one names it (saveMebelProject). */
  updated_at?: string;
  /** "Kesildi": when the job was cut and its offcuts moved through the store. */
  cut_at?: string | null;
  /** The workshop rules it was cut by (engine/rules/workshop.ts); none on a job cut before they had numbers. */
  cut_rules?: number | null;
  /** A workshop link exists: printed labels' QR codes open the project without an account. */
  has_workshop_link?: boolean;
}

/** An offcut entered by hand or left by a job's layout. */
export interface OffcutIn {
  material: "board" | "back" | "facade";
  materialId: string | null;
  thickness: number;
  length: number;
  width: number;
}

export interface MebelOffcut extends OffcutIn {
  id: string;
  source_project_id: string | null;
  created_at: string;
}

const CATALOG_PAGE = 100; // the server's largest page
const CATALOG_MAX_PAGES = 5;

/** Every shop product of one category, page by page (up to 500), for the
 *  material pickers and their prices. */
export async function getCatalogMaterials(category: string): Promise<Material[]> {
  const all: Material[] = [];
  for (let page = 1; page <= CATALOG_MAX_PAGES; page++) {
    const items = await getMaterials({ category, per_page: CATALOG_PAGE, page });
    all.push(...items);
    if (items.length < CATALOG_PAGE) break;
  }
  return all;
}

export function listMebelProjects(): Promise<MebelProjectSummary[]> {
  return apiClient<MebelProjectSummary[]>("/mebel/projects");
}

export function getMebelProject(id: string, { signal }: { signal?: AbortSignal } = {}): Promise<MebelProject> {
  return apiClient<MebelProject>(`/mebel/projects/${encodeURIComponent(id)}`, signal ? { signal } : {});
}

export function createMebelProject(name: string, data: FurnitureProject): Promise<MebelProject> {
  return apiClient<MebelProject>("/mebel/projects", { method: "POST", body: JSON.stringify({ name, data }) });
}

/** The project was saved on another device or in another tab since this one read it (HTTP 409). */
export class MebelChangedError extends Error {
  constructor() {
    super("The project changed since it was read");
    this.name = "MebelChangedError";
  }
}

export interface SaveMebelOptions {
  /** The `updated_at` of the copy the edits were made on: a project saved elsewhere since is refused
   *  (MebelChangedError), not overwritten. */
  expectedUpdatedAt?: string | null;
  /** Sent as the page closes (pagehide), so the request outlives it. */
  keepalive?: boolean;
  signal?: AbortSignal;
}

export async function saveMebelProject(
  id: string, name: string, data: FurnitureProject,
  { expectedUpdatedAt, keepalive = false, signal }: SaveMebelOptions = {},
): Promise<MebelProject> {
  const body = JSON.stringify({ name, data, ...(expectedUpdatedAt ? { expected_updated_at: expectedUpdatedAt } : {}) });
  const small = keepalive && new Blob([body]).size <= KEEPALIVE_MAX_BODY;
  try {
    return await apiClient<MebelProject>(`/mebel/projects/${encodeURIComponent(id)}`, {
      method: "PUT",
      body,
      ...(small ? { keepalive: true } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) throw new MebelChangedError();
    throw e;
  }
}

export async function deleteMebelProject(id: string): Promise<void> {
  await apiClient<void>(`/mebel/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** The saved price book over the empty one, so a field added later has a value. */
export async function getPriceBook(): Promise<PriceBook> {
  const saved = await apiClient<Partial<PriceBook>>("/mebel/price-book");
  return {
    ...EMPTY_PRICE_BOOK,
    ...saved,
    bandingPerMeter: { ...EMPTY_PRICE_BOOK.bandingPerMeter, ...saved.bandingPerMeter },
    hardware: { ...EMPTY_PRICE_BOOK.hardware, ...saved.hardware },
  };
}

export function savePriceBook(pb: PriceBook): Promise<PriceBook> {
  return apiClient<PriceBook>("/mebel/price-book", { method: "PUT", body: JSON.stringify({ data: pb }) });
}

/** A cabinet the AI proposes; sizes already checked by the server. */
export interface MebelSuggestedCabinet {
  type: "base" | "wall" | "tall";
  width: number;
  height: number;
  depth: number;
  shelves: number;
  doors: 0 | 1 | 2 | null;
  drawers: number;
}

export interface MebelSuggestion {
  cabinets: MebelSuggestedCabinet[];
  facade: "ldsp" | "mdf" | "none" | null;
  questions: string[];
  /** Proposed cabinets the server left out, with why. */
  dropped: string[];
  /** Rows whose widths miss the length the user gave. */
  warnings?: string[];
}

export function suggestMebelCabinets(text: string): Promise<MebelSuggestion> {
  return apiClient<MebelSuggestion>("/mebel/ai/suggest", { method: "POST", body: JSON.stringify({ text }) });
}

export function listOffcuts(): Promise<MebelOffcut[]> {
  return apiClient<MebelOffcut[]>("/mebel/offcuts");
}

export function addOffcut(body: OffcutIn): Promise<MebelOffcut> {
  return apiClient<MebelOffcut>("/mebel/offcuts", { method: "POST", body: JSON.stringify(body) });
}

export async function deleteOffcut(id: string): Promise<void> {
  await apiClient<void>(`/mebel/offcuts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** "Kesildi": the store offcuts the layout used leave, the offcuts it leaves arrive, and the project
 *  keeps to the `rules` it was drawn by. Refused (409) when it is no longer the version the layout was
 *  made from. */
export function cutMebelProject(
  id: string, { expectedUpdatedAt, ...moved }: { used: string[]; produced: OffcutIn[]; rules: number; expectedUpdatedAt?: string | null },
): Promise<MebelProject> {
  const body = JSON.stringify({ ...moved, ...(expectedUpdatedAt ? { expected_updated_at: expectedUpdatedAt } : {}) });
  return apiClient<MebelProject>(`/mebel/projects/${encodeURIComponent(id)}/cut`, { method: "POST", body });
}

/** The project's workshop token for label QR codes; created on the first call, then the same. */
export function createWorkshopLink(projectId: string): Promise<{ token: string }> {
  return apiClient<{ token: string }>(`/mebel/projects/${encodeURIComponent(projectId)}/workshop-link`, { method: "POST" });
}

/** Revokes the workshop token: printed labels stop opening the project. */
export async function revokeWorkshopLink(projectId: string): Promise<void> {
  await apiClient<void>(`/mebel/projects/${encodeURIComponent(projectId)}/workshop-link`, { method: "DELETE" });
}

/** What a label's QR opens: the name, the construction data, and whether and by which rules it was cut. */
export type PublicMebelProject = Pick<MebelProject, "name" | "data" | "cut_rules"> & { cut?: boolean };

/** A project read by its workshop token, no account. */
export function getPublicMebelProject(token: string): Promise<PublicMebelProject> {
  return apiClient<PublicMebelProject>(`/public/mebel/${encodeURIComponent(token)}`);
}
