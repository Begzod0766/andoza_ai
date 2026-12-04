import { apiClient } from "./client";
import type { Variant } from "../waitlist";

// ---------- «Korobka smetasi» waitlist (public) and its numbers (admin) ----------

export type WaitlistLanguage = "uz" | "ru" | "en";

export interface WaitlistVisitIn {
  visitor_id: string;
  variant: Variant;
  utm_source: string | null;
  language: WaitlistLanguage;
}

export interface WaitlistSignupIn extends WaitlistVisitIn {
  contact_kind: "phone" | "telegram";
  contact: string;
  apartment_state?: "korobka" | "secondary" | null;
  from_abroad?: boolean | null;
  /** Honeypot: always empty for a person. */
  website?: string;
}

export function postWaitlistVisit(body: WaitlistVisitIn): Promise<void> {
  return apiClient<void>("/waitlist/visit", { method: "POST", body: JSON.stringify(body) });
}

export function postWaitlistSignup(body: WaitlistSignupIn): Promise<{ ok: boolean }> {
  return apiClient<{ ok: boolean }>("/waitlist/signup", { method: "POST", body: JSON.stringify(body) });
}

export interface WaitlistRow {
  visits: number;
  signups: number;
  rate: number;
}

export interface WaitlistStats {
  variants: Array<WaitlistRow & { variant: Variant; price_uzs: number }>;
  sources: Array<WaitlistRow & { utm_source: string | null; variant: Variant }>;
  total: WaitlistRow;
}

export function getWaitlistStats(): Promise<WaitlistStats> {
  return apiClient<WaitlistStats>("/admin/waitlist/stats");
}
