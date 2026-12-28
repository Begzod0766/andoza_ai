/**
 * The visitor's cookie choice: "accepted" (analytics may run) or "essential" (only what the site
 * needs to work: the sign-in cookie, the language, this choice). Until a choice is made analytics
 * stays off and the banner shows (components/CookieConsentBanner).
 *
 * Kept in localStorage with CONSENT_VERSION: raise the version when the policy changes what is
 * collected, and every visitor is asked again. Inside the native app's WebView (?app=1) there is no
 * banner and no web analytics: the app has its own (Firebase, privacy policy section 10).
 */
import { useSyncExternalStore } from "react";
import { disableAnalytics, initAnalytics } from "@/lib/analytics";
import { isEmbeddedApp } from "@/lib/embedded";
import { forgetLandingEvents } from "@/lib/landingStorage";

export type ConsentChoice = "accepted" | "essential";

export const CONSENT_STORAGE_KEY = "andoza.consent";
export const CONSENT_VERSION = 2;

interface Stored {
  v: number;
  choice: ConsentChoice;
  at: string;
}

interface Snapshot {
  choice: ConsentChoice | null;
  /** The banner was reopened from «Cookie sozlamalari». */
  settingsOpen: boolean;
}

function read(): ConsentChoice | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<Stored>;
    // Existing opt-outs stand. Ask before adding landing attribution to a past opt-in.
    if (stored.v === 1 && stored.choice === "essential") return "essential";
    if (stored.v !== CONSENT_VERSION) return null;
    return stored.choice === "accepted" || stored.choice === "essential" ? stored.choice : null;
  } catch {
    return null;
  }
}

let snapshot: Snapshot = { choice: read(), settingsOpen: false };
const listeners = new Set<() => void>();

function publish(next: Snapshot) {
  snapshot = next;
  listeners.forEach((l) => l());
}

export function readConsent(): ConsentChoice | null {
  return snapshot.choice;
}

/** Saves the choice and starts or stops analytics to match. */
export function setConsent(choice: ConsentChoice): void {
  try {
    const stored: Stored = { v: CONSENT_VERSION, choice, at: new Date().toISOString() };
    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage blocked: the choice holds for this page; the banner asks again next visit.
  }
  if (choice === "accepted") initAnalytics();
  else {
    forgetLandingEvents();
    disableAnalytics();
  }
  publish({ choice, settingsOpen: false });
}

// A withdrawal in another tab invalidates this tab's consent and its own sessionStorage too.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== CONSENT_STORAGE_KEY && event.key !== null) return;
    const choice = read();
    if (choice === "accepted") return;
    forgetLandingEvents();
    if (snapshot.choice === "accepted") {
      disableAnalytics();
      publish({ ...snapshot, choice });
    }
  });
}

/** «Cookie sozlamalari»: shows the banner again so the choice can be changed. */
export function openConsentSettings(): void {
  publish({ ...snapshot, settingsOpen: true });
}

/** At page load: analytics only for a visitor who already accepted, and never in the app. */
export function startAnalyticsIfConsented(): void {
  if (snapshot.choice !== "accepted") forgetLandingEvents();
  else if (!isEmbeddedApp()) initAnalytics();
}

export function useConsent(): Snapshot {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
  );
}

/** Tests only: re-read storage and close the settings. */
export function _reloadConsentForTests(): void {
  snapshot = { choice: read(), settingsOpen: false };
  listeners.forEach((l) => l());
}
