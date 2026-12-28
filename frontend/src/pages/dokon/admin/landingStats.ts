export const landingApi = "/admin/user-events/landing";
export const downloadsApi = landingApi + "/downloads";

export interface WebCounts {
  visitors: number;
  draw_open: number;
  draw_start: number;
  store: number;
  ios: number;
  android: number;
}

interface Period {
  since: string;
  until: string;
  days: number;
}

export interface LandingStats extends Period, WebCounts {
  enabled: boolean;
  daily: (WebCounts & { date: string })[];
}

export interface StoreRow {
  date: string;
  platform: "ios" | "android";
  downloads: number;
}

export interface StoreReport extends Period {
  /** Only andoza_landing belongs in the visitor and conversion panels. */
  rows: StoreRow[];
  imported: Pick<StoreRow, "date" | "platform">[];
  overall: (StoreRow & { from_console?: boolean })[];
  sync: StoreSync[];
}

export interface StoreSync {
  platform: StoreRow["platform"];
  status: "unconfigured" | "pending" | "ok" | "error" | "partial";
  reason: "access" | "pending" | "missing_credentials" | "unavailable" | "invalid_report" | null;
  checked_at: string | null;
  synced_at: string | null;
}

// No report, including a suppressed day, is different from a reported zero.
export function subtotal(rows: StoreRow[]): number | undefined {
  if (rows.length) return rows.reduce((sum, row) => sum + row.downloads, 0);
}
