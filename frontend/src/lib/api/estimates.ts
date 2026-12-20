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
  /** What the market lookup made of this line, when one ran. "service_error": the search failed
   *  (try again later), not the same as "not_found"; "limit": past the per-request cap. */
  market_status?: MarketStatus | null;
}

export type MarketStatus = "found" | "not_found" | "service_error" | "limit";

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
  /** A preview's id: save or print exactly this calculation with it. Null on a saved estimate. */
  calculation_id?: string | null;
  /** Whether the prices are the catalog's or were repriced from the market, and when. */
  price_mode?: "catalog" | "market";
  priced_at?: string | null;
  /** Where usd_rate came from; a fallback rate is a fixed stand-in (no real rate: hide dollars),
   *  a stale one is the last good rate after a failed refresh. */
  usd_rate_source?: string | null;
  usd_rate_fetched_at?: string | null;
  usd_rate_is_fallback?: boolean;
  usd_rate_is_stale?: boolean;
  /** Lines per market status, e.g. { found: 3, service_error: 1 }. */
  market_summary?: Partial<Record<MarketStatus, number>>;
}

// ---------- Estimate ----------

/** Query string for the estimate routes: only the options that are set. */
function estimateQuery(params: Record<string, string | boolean | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === true) q.set(key, "true");
    else if (typeof value === "string" && value) q.set(key, value);
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Save the estimate on screen. `calculationId` (the preview's) saves exactly what was shown;
 *  `market` makes a re-pricing (that preview expired) use the market prices already found. */
export async function createEstimate(
  roomId: string,
  opts?: { calculationId?: string | null; market?: boolean }
): Promise<EstimateResponse> {
  const query = estimateQuery({ calculation_id: opts?.calculationId, market: opts?.market });
  return apiClient<EstimateResponse>(`/rooms/${roomId}/estimate${query}`, {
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

/** The PDF of a saved estimate (`estimateId`), of the preview on screen (`calculationId`), or of a
 *  fresh calculation. It never searches market prices again (`market` uses the ones found). */
export async function getEstimatePDF(
  roomId: string,
  opts?: { market?: boolean; estimateId?: string | null; calculationId?: string | null }
): Promise<Blob> {
  const query = estimateQuery({
    estimate_id: opts?.estimateId,
    calculation_id: opts?.calculationId,
    market: opts?.market,
  });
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
