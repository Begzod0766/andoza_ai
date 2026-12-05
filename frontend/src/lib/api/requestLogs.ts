import { apiClient } from "./client";

// ---------- Admin «So'rovlar jurnali» (spec 2026-12-05-sorovlar-jurnali-design) ----------

export type StatusClass = "2xx" | "3xx" | "4xx" | "5xx";
export type LogMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RequestLogRow {
  id: number;
  created_at: string;
  method: string;
  /** The route template, e.g. /api/v1/rooms/{room_id}; "<unmatched>" for an unknown path. */
  route: string;
  status: number;
  duration_ms: number;
  user_id: string | null;
  request_id: string;
  response_bytes: number | null;
  /** web / mobile / bot / other */
  platform: string;
  client: string | null;
  app_version: string | null;
  ip_hash: string | null;
  error_type: string | null;
  error_message: string | null;
  sentry_url: string | null;
}

export interface RequestLogPage {
  items: RequestLogRow[];
  page: number;
  per_page: number;
  has_more: boolean;
}

export interface RequestLogFilters {
  since?: string;
  until?: string;
  status?: number;
  status_class?: StatusClass;
  route?: string;
  method?: LogMethod;
  user_id?: string;
  errors_only?: boolean;
  min_ms?: number;
  page?: number;
  per_page?: number;
}

export interface RouteStats {
  route: string;
  method: string;
  count: number;
  errors_4xx: number;
  errors_5xx: number;
  /** % of the route's requests that ended 5xx. */
  error_rate: number;
  p50_ms: number;
  p95_ms: number;
}

export interface RequestLogSummary {
  since: string;
  total: number;
  errors_4xx: number;
  errors_5xx: number;
  p50_ms: number;
  p95_ms: number;
  routes: RouteStats[];
}

export function listRequestLogs(filters: RequestLogFilters = {}): Promise<RequestLogPage> {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    q.set(key, String(value));
  }
  const qs = q.toString();
  return apiClient<RequestLogPage>(`/admin/request-logs${qs ? `?${qs}` : ""}`);
}

export function getRequestLogSummary(hours = 24): Promise<RequestLogSummary> {
  return apiClient<RequestLogSummary>(`/admin/request-logs/summary?hours=${hours}`);
}
