import { apiClient, BASE_URL, handleUnauthorized, languageHeaders } from "./client";
import type { CeilingDesignId, CeilingSettings } from "@/lib/ceilingDesigns";
import type { TrimState } from "@/lib/trimProfiles";
import type { FurnitureRole } from "@/lib/furnitureRole";
import type { Material } from "./materials";

// ---------- AI types ----------

export type AiBuildEventType = "thinking" | "tool_call" | "tool_result" | "done" | "error";

export interface AiBuildEvent {
  type: AiBuildEventType;
  text?: string;
  name?: string;
  args?: Record<string, unknown>;
  ok?: boolean;
  result?: string;
  summary?: string;
  patch?: AiRoomPatch;
  message?: string;
}

export interface AiRoomPatch {
  ceiling_h?: number;
  wall_lengths?: Record<string, number>;
  surfaces?: Record<string, string>;
  material_colors?: Record<string, string>;
  furniture?: Array<{
    id: string;
    furniture_id: string;
    x: number;
    y: number;
    rotation: number;
  }>;
}

/** One piece of an AI design's plan: the model chose WHAT, and a zone for roughly WHERE. */
export interface DesignTrim {
  ceiling: { design: CeilingDesignId; settings?: Partial<CeilingSettings> };
  skirting: TrimState;
  cornice: TrimState | null;
}

/** A seller's wallpaper the AI design chose (spec 2026-12-18): put on like the ring's shop wallpaper pick. */
export interface AiShopWallpaper {
  type: "shop_oboy";
  id: string;
  name: string;
  store_name: string | null;
  price_uzs: number | null;
  url: string;
  width_cm: number | null;
  rapport_cm: number | null;
  colors: string[];
  ai_pattern: string | null;
}

/** A shop floor the AI design chose: laid like a hand pick (applyShopFloorProduct). */
export interface AiShopFloor {
  type: "shop_floor";
  id: string;
  name: string;
  store_name: string | null;
  price_uzs: number | null;
  unit: string | null;
  category: string;
  /** The studio's floor type for it: laminate, parquet or tile. */
  floor_type: "laminate" | "parquet" | "tile";
  image_url: string | null;
  colors: string[];
  ai_pattern: string | null;
  material: Material;
  pattern: null;
  tint: null;
}

/** Paint; the server ties it to a shop paint (material_id and the product's name and price) when the shop has one. */
export interface AiPaint {
  type: "paint";
  color: string;
  material_id?: string;
  name?: string;
  store_name?: string | null;
  price_uzs?: number | null;
  unit?: string | null;
  image_url?: string | null;
}

export type AiPlanFloor = { type: string; pattern: string | null; tint: string | null };

export function isShopFloor(floor: AiPlanFloor | AiShopFloor | null | undefined): floor is AiShopFloor {
  return floor?.type === "shop_floor";
}

export interface AiDesignPlan {
  title: string;
  summary: string;
  walls: {
    main?:
      | AiPaint
      | { type: "oboy"; pattern: string; base_color: string; accent_color: string }
      | AiShopWallpaper;
    accent?: { wall: string; color: string };
  };
  floor: AiPlanFloor | AiShopFloor | null;
  /** Where a shop product was put in as the closest to what was asked, in plain Uzbek. */
  shop_notes?: string[];
  lights: Array<{ type: string; zone: string; colorK?: number }>;
  furniture: Array<{ id: string; name: string; role?: FurnitureRole; zone?: string }>;
  /** The ceiling profile, the skirting and the cornice (a null cornice takes it off). A ready-made
   *  style sends all three; the AI designer sends only the ones it chose (a missing part stays as
   *  it is), or null when it chose none. */
  trim?: Partial<DesignTrim> | null;
  /** What the server dropped from the model's answer (an invented id, a bad colour). */
  warnings: string[];
  /** Image designs only: what the picture had and what the catalog lacked. */
  image_notes?: string;
  /** Pin designs only: the pin's picture the design was made from. */
  pin_image_url?: string;
  /** The ready-made style (a preset id) the plan started from; null when it started from none
   *  (an image design). Missing on a plan from an older server. */
  style?: string | null;
}

export interface SmetaAskResponse {
  answer_uz: string;
  related_line_ids: string[];
}

// ---------- AI endpoints ----------

export async function* aiBuildStream(
  roomId: string,
  prompt: string
): AsyncGenerator<AiBuildEvent> {
  const response = await fetch(`${BASE_URL}/rooms/${roomId}/ai-build`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", ...languageHeaders() },
    body: JSON.stringify({ prompt }),
  });

  if (response.status === 401) handleUnauthorized();
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `HTTP ${response.status}`);
  }

  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      if (part.startsWith("data: ")) {
        try {
          yield JSON.parse(part.slice(6)) as AiBuildEvent;
        } catch {
          // skip malformed line
        }
      }
    }
  }
}

/** A whole-room design from one sentence. The plan is only a proposal: nothing is changed until the studio applies it. */
/** A design the user has already seen for a request: «Boshqa variant» sends these back, so the next
 *  design differs from them (prod 2026-12-18: three identical designs in a row). Shop ids, never labels. */
export interface AiDesignAvoid {
  wall_color: string | null;
  paint_id: string | null;
  wallpaper_id: string | null;
  accent_wall: string | null;
  accent_color: string | null;
  floor_id: string | null;
  floor_type: string | null;
  lights: string[];
}

export async function aiDesign(
  roomId: string, prompt: string, roomType?: string, avoid?: AiDesignAvoid[],
): Promise<AiDesignPlan> {
  return apiClient<AiDesignPlan>(`/rooms/${roomId}/ai-design`, {
    method: "POST",
    body: JSON.stringify({ prompt, room_type: roomType ?? null, ...(avoid?.length ? { avoid } : {}) }),
  });
}

/** The same plan as aiDesign, styled after an inspiration image (a Pinterest screenshot,
 *  a photo of a room). The prompt is optional and refines it ("faqat ranglarini ol"). */
export async function aiDesignFromImage(
  roomId: string, image: File, prompt?: string, roomType?: string,
): Promise<AiDesignPlan> {
  const form = new FormData();
  form.append("image", image);
  if (prompt?.trim()) form.append("prompt", prompt.trim());
  if (roomType) form.append("room_type", roomType);
  return apiClient<AiDesignPlan>(`/rooms/${roomId}/ai-design/image`, { method: "POST", body: form });
}

/** A quick check before sending: https and a Pinterest host (pin.it, *.pinterest.*).
 *  The server checks properly; this only spares a request for an obvious mistake. */
export function looksLikePinUrl(text: string): boolean {
  try {
    const url = new URL(text.trim());
    const host = url.hostname.replace(/\.$/, "").toLowerCase();
    return url.protocol === "https:" && (host === "pin.it" || /(^|\.)pinterest\.[a-z.]+$/.test(host));
  } catch {
    return false;
  }
}

/** The pin link inside a pasted text, e.g. Pinterest's share text
 *  "Check out this Pin! https://pin.it/AbCd12", or null when there is none. */
export function findPinUrl(text: string): string | null {
  return text.match(/https:\/\/\S+/g)?.find(looksLikePinUrl) ?? null;
}

/** The pin link handed to the studio as `?ai_pin=…`, or null. The mobile app opens
 *  the studio this way after a pin is shared to it from the Pinterest app; the value
 *  may be the whole share text ("Check out this Pin! https://pin.it/…"). */
export function pinParam(search: string): string | null {
  const raw = new URLSearchParams(search).get("ai_pin");
  return raw ? findPinUrl(raw) : null;
}

/** The same plan as aiDesign, styled after a Pinterest pin. The server fetches the
 *  pin's picture; the answer says which one in pin_image_url. */
export async function aiDesignFromPin(
  roomId: string, url: string, prompt?: string, roomType?: string,
): Promise<AiDesignPlan> {
  return apiClient<AiDesignPlan>(`/rooms/${roomId}/ai-design/pin`, {
    method: "POST",
    body: JSON.stringify({ url, prompt: prompt?.trim() || null, room_type: roomType ?? null }),
  });
}

export async function smetaAsk(
  roomId: string,
  question: string
): Promise<SmetaAskResponse> {
  return apiClient<SmetaAskResponse>(`/rooms/${roomId}/smeta/ask`, {
    method: "POST",
    body: JSON.stringify({ question }),
  });
}

// ---------- Three variants with the pictures the AI drew (spec 2026-12-18 «AI o'zi chizgan ilhom») ----------

export type ConceptKind = "safe" | "bold" | "unexpected";
export const CONCEPT_KINDS: readonly ConceptKind[] = ["safe", "bold", "unexpected"];

export interface AiConceptVariant {
  kind: ConceptKind;
  status: "pending" | "drawing" | "planning" | "ready" | "failed";
  name: string;
  idea: string;
  palette: string[];
  image_url: string | null;
  plan: AiDesignPlan | null;
  price_uzs: number | null;
  error: string | null;
}

export interface AiConceptSet {
  id: string;
  status: "running" | "done" | "fallback" | "failed";
  prompt: string;
  variants: AiConceptVariant[];
  /** The plain single design, when no picture could be drawn (the try was given back). */
  fallback_plan: AiDesignPlan | null;
  created_at: string | null;
}

/** Why the server would not start a set: the studio then gives the single design. */
export type ConceptRefusal = "ai_concepts_off" | "ai_concepts_limit";

export function conceptRefusal(err: unknown): ConceptRefusal | null {
  if (!(err instanceof Error)) return null;
  try {
    const code = (JSON.parse(err.message) as { detail?: { code?: unknown } })?.detail?.code;
    return code === "ai_concepts_off" || code === "ai_concepts_limit" ? code : null;
  } catch {
    return null;
  }
}

/** Starts a three-variant design (one try of the day); the set fills in the background. */
/** The ready-made style a three-variant set is asked from: the preset's id and the card's description. */
export interface ConceptStyle {
  id: string;
  note: string;
}

export async function startAiConcepts(
  roomId: string, prompt: string, roomType?: string, previousSetId?: string, style?: ConceptStyle,
): Promise<AiConceptSet> {
  return apiClient<AiConceptSet>(`/rooms/${roomId}/ai-concepts`, {
    method: "POST",
    body: JSON.stringify({
      prompt, room_type: roomType ?? null,
      ...(previousSetId ? { previous_set_id: previousSetId } : {}),
      ...(style ? { style_id: style.id, style_note: style.note.slice(0, 400) } : {}),
    }),
  });
}

export async function getAiConceptSet(setId: string): Promise<AiConceptSet> {
  return apiClient<AiConceptSet>(`/ai-concepts/${setId}`);
}

/** The room's newest set (≤ 30 days), shown again for free; null when there is none. */
export async function getLatestAiConcepts(roomId: string): Promise<AiConceptSet | null> {
  return (await apiClient<AiConceptSet | undefined>(`/rooms/${roomId}/ai-concepts/latest`)) ?? null;
}

/** One failed card again: free, twice at most. */
export async function retryAiConceptVariant(setId: string, kind: ConceptKind): Promise<AiConceptSet> {
  return apiClient<AiConceptSet>(`/ai-concepts/${setId}/variants/${kind}/retry`, { method: "POST" });
}
