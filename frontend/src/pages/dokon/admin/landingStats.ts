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
  rows: StoreRow[];
}

// No report, including a suppressed day, is different from a reported zero.
export function subtotal(rows: StoreRow[]): number | undefined {
  if (rows.length) return rows.reduce((sum, row) => sum + row.downloads, 0);
}
