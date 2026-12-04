import { apiClient, BASE_URL, handleUnauthorized, languageHeaders } from "./client";

// ---------- Estimate types ----------

export interface EstimateLine {
  label: string;
  formula: string;
  quantity: number;
  unit: string;
  unit_price: number;
  total_uzs: number;
  is_approximate: boolean;
  store_id: string | null;
  category?: string;
  /** Why this line is approximate/incomplete, e.g. "Material tanlanmagan —
   * taxminiy narx ishlatildi" or an AI-estimated price's builder note.
   * Previously computed but never sent past the PDF export. */
  warning?: string | null;
  /** "market" when the price was read off a real shop page (see source_url). */
  price_source?: string | null;
  source_url?: string | null;
  store_name?: string | null;
  /** ISO date the market price was read. */
  price_checked_at?: string | null;
  /** The shop product's photo (absolute URL); absent on a line with no product, and on
   *  estimates saved before photos existed. */
  image_url?: string | null;
}

/** A shop the estimate buys from, listed once (EstimateResponse.stores). */
export interface EstimateStore {
  id: string;
  name: string;
  district: string | null;
  address: string | null;
  /** Null until the shop sets its map point. */
  lat: number | null;
  lng: number | null;
  phone: string | null;
  telegram: string | null;
}

export interface EstimateResponse {
  id: string;
  room_id: string;
  lines: EstimateLine[];
  /** Full expected spend: total_exact_uzs + total_approx_uzs combined. */
  total_uzs: number;
  /** Sum of lines NOT flagged is_approximate — backed by a real catalog price. */
  total_exact_uzs: number;
  /** Sum of lines flagged is_approximate (fallback pricing, missing norm, ...). */
  total_approx_uzs: number;
  total_min: number;
  total_max: number;
  created_at: string;
  /** Whether the estimate has an electrical line at all: none until a point is placed (K11). */
  has_electrical: boolean;
  /** Whether has_electrical is backed by real placed point counts rather
   *  than the fallback default guess. */
  electrical_confirmed: boolean;
  /** so'm-per-1-USD this estimate was converted at (live CBU rate, cached ~1h). */
  usd_rate: number;
  total_usd: number;
  /** Whether this server can look up real shop prices at all (off until a billing-enabled key is set). */
  market_prices_available?: boolean;
  /** On a response that asked for market prices: lines looked up / repriced. */
  market_checked?: number;
  market_updated?: number;
  /** A guest's estimate skipped the AI gap-fill and market prices; the page says so. */
  prices_approximate_for_guest?: boolean;
  /** Every shop a line's store_id points to; absent from older servers. */
  stores?: EstimateStore[];
}

// ---------- Estimate ----------

export async function createEstimate(
  roomId: string
): Promise<EstimateResponse> {
  return apiClient<EstimateResponse>(`/rooms/${roomId}/estimate`, {
    method: "POST",
  });
}

export async function previewEstimate(
  roomId: string,
  opts?: { market?: boolean }
): Promise<EstimateResponse> {
  const query = opts?.market ? "?market=true" : "";
  return apiClient<EstimateResponse>(`/rooms/${roomId}/estimate/preview${query}`, { method: "POST" });
}

export async function getEstimatePDF(roomId: string, opts?: { market?: boolean }): Promise<Blob> {
  const query = opts?.market ? "?market=true" : "";
  const response = await fetch(`${BASE_URL}/rooms/${roomId}/estimate/pdf${query}`, {
    credentials: "include",
    headers: { Accept: "application/pdf", ...languageHeaders() },
  });

  if (response.status === 401) {
    handleUnauthorized();
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return response.blob();
}
