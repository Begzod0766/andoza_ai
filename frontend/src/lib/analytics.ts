/**
 * Web analytics: PostHog and Yandex Metrika, each switched on only by its own build-time key
 * (VITE_POSTHOG_KEY, VITE_YM_ID). With no key nothing is loaded and every call here is a no-op, so
 * a build without the keys (local, CI, a fork) behaves exactly as before. Dev and test never send.
 * Nothing starts before the visitor accepts the cookie banner: lib/consent calls initAnalytics on
 * "accept" and disableAnalytics when the choice is withdrawn.
 *
 * Privacy: only the account's internal id is passed to identify (no phone, name or email), session
 * recording is off and inputs are masked, and URLs are cleaned before they leave the page: a
 * /share/<token> or /d/<token> link opens a room or a part without an account, so the token is
 * replaced, and only utm_* / lang query parameters are kept.
 */
import type { PostHog, PostHogConfig } from "posthog-js";

export interface AnalyticsEnv {
  PROD?: boolean;
  MODE?: string;
  VITE_POSTHOG_KEY?: string;
  VITE_POSTHOG_HOST?: string;
  VITE_YM_ID?: string;
}

export const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";
export const YM_SCRIPT_SRC = "https://mc.yandex.ru/metrika/tag.js";

type YmFn = ((...args: unknown[]) => void) & { a?: unknown[][]; l?: number };
declare global {
  interface Window {
    ym?: YmFn;
    [disableFlag: `disableYaCounter${number}`]: boolean | undefined;
  }
}

interface State {
  posthog: Promise<PostHog | null> | null;
  ymId: number | null;
  lastUrl: string | null;
  identified: string | null;
  /** Started and not withdrawn: page views and identify go out only while true. */
  active: boolean;
}

const state: State = { posthog: null, ymId: null, lastUrl: null, identified: null, active: false };

/** Path segments after these are secrets (share links, workshop QR labels). */
const TOKEN_PREFIXES = ["share", "d"];
const KEPT_PARAMS = /^(utm_[a-z]+|lang)$/;

/** The URL as analytics may see it: tokens replaced, query reduced to utm_* and lang, no hash. */
export function sanitizeUrl(href: string): string {
  let url: URL;
  try {
    url = new URL(href, "https://andozaai.uz");
  } catch {
    return href;
  }
  const parts = url.pathname.split("/");
  for (let i = 1; i < parts.length - 1; i++) {
    if (TOKEN_PREFIXES.includes(parts[i]) && parts[i + 1]) {
      parts[i + 1] = ":token";
      break;
    }
  }
  const kept = new URLSearchParams();
  url.searchParams.forEach((v, k) => {
    if (KEPT_PARAMS.test(k)) kept.append(k, v);
  });
  const query = kept.toString();
  return `${url.origin}${parts.join("/")}${query ? `?${query}` : ""}`;
}

function enabledIn(env: AnalyticsEnv): boolean {
  return env.PROD === true && env.MODE !== "test" && env.MODE !== "development";
}

function cleanProps<T extends Record<string, unknown> | undefined>(props: T): T {
  if (!props) return props;
  const out: Record<string, unknown> = { ...props };
  for (const key of ["$current_url", "$referrer", "$initial_current_url", "$initial_referrer"]) {
    if (typeof out[key] === "string" && /^https?:/.test(out[key] as string)) {
      out[key] = sanitizeUrl(out[key] as string);
    }
  }
  if (typeof out.$pathname === "string") {
    out.$pathname = new URL(sanitizeUrl(out.$pathname as string)).pathname;
  }
  return out as T;
}

function posthogConfig(host: string): Partial<PostHogConfig> {
  return {
    api_host: host,
    // Page views come from the router (trackPageview), with the cleaned URL.
    capture_pageview: false,
    capture_pageleave: true,
    person_profiles: "identified_only",
    disable_session_recording: true,
    session_recording: { maskAllInputs: true },
    mask_all_text: false,
    respect_dnt: true,
    before_send: (event) => {
      if (!event) return event;
      return { ...event, properties: cleanProps(event.properties) };
    },
  };
}

function loadYandexMetrika(id: number): void {
  if (!window.ym) {
    // Yandex's own loader stub: calls made before tag.js arrives are queued in ym.a.
    const ym: YmFn = (...args: unknown[]) => {
      (ym.a = ym.a || []).push(args);
    };
    ym.l = Date.now();
    window.ym = ym;
  }
  if (!document.querySelector(`script[src="${YM_SCRIPT_SRC}"]`)) {
    const script = document.createElement("script");
    script.async = true;
    script.src = YM_SCRIPT_SRC;
    document.head.appendChild(script);
  }
  window.ym(id, "init", {
    // No automatic first hit (it would carry the raw URL): the router sends every hit, cleaned.
    defer: true,
    clickmap: true,
    trackLinks: true,
    accurateTrackBounce: true,
    webvisor: false,
  });
}

/** Starts whatever the env switches on. Safe to call more than once. */
export function initAnalytics(env: AnalyticsEnv = import.meta.env as AnalyticsEnv): void {
  if (!enabledIn(env) || typeof window === "undefined") return;

  const key = env.VITE_POSTHOG_KEY?.trim();
  const ymId = Number(env.VITE_YM_ID?.trim());
  const ymOk = Number.isInteger(ymId) && ymId > 0;
  if (!key && !ymOk) return;
  const resumed = !state.active && (state.posthog !== null || state.ymId !== null);
  state.active = true;
  if (resumed) {
    // Accepted again after a withdrawal in the same page: switch the loaded tags back on.
    void state.posthog?.then((ph) => ph?.opt_in_capturing());
    if (state.ymId !== null) window[`disableYaCounter${state.ymId}`] = false;
  }

  if (key && !state.posthog) {
    const host = env.VITE_POSTHOG_HOST?.trim() || DEFAULT_POSTHOG_HOST;
    state.posthog = import("posthog-js")
      .then(({ default: posthog }) => {
        posthog.init(key, posthogConfig(host));
        return posthog;
      })
      .catch(() => null);
  }

  if (ymOk && state.ymId === null) {
    state.ymId = ymId;
    loadYandexMetrika(ymId);
  }
}

/** One SPA page view, sent to both services. */
export function trackPageview(href: string = window.location.href): void {
  if (!state.active) return;
  const url = sanitizeUrl(href);
  if (url === state.lastUrl) return;
  const referrer = state.lastUrl ?? (document.referrer ? sanitizeUrl(document.referrer) : undefined);
  state.lastUrl = url;

  void state.posthog?.then((ph) => ph?.capture("$pageview", { $current_url: url }));
  if (state.ymId !== null && window.ym) {
    window.ym(state.ymId, "hit", url, referrer ? { referer: referrer } : {});
  }
}

/** Ties the session to the account: internal id only, never phone, name or email. */
export function identifyUser(userId: string): void {
  if (!state.active || !userId || state.identified === userId) return;
  state.identified = userId;
  void state.posthog?.then((ph) => ph?.identify(userId));
  if (state.ymId !== null && window.ym) window.ym(state.ymId, "setUserID", userId);
}

/** Sign-out: a new anonymous id, so the next person on this browser is not merged into the last. */
export function resetUser(): void {
  if (state.identified === null) return;
  state.identified = null;
  void state.posthog?.then((ph) => ph?.reset());
}

/**
 * The visitor withdrew consent: PostHog stops capturing and forgets its id, Yandex Metrika's counter
 * is switched off (its documented window.disableYaCounter<ID> flag). Their cookies already set stay
 * until the browser clears them; nothing new is sent.
 */
export function disableAnalytics(): void {
  if (!state.active) return;
  state.active = false;
  state.lastUrl = null;
  state.identified = null;
  void state.posthog?.then((ph) => {
    ph?.opt_out_capturing();
    ph?.reset();
  });
  if (state.ymId !== null) window[`disableYaCounter${state.ymId}`] = true;
}

/** Tests only: forget everything started. */
export function _resetAnalyticsForTests(): void {
  state.posthog = null;
  state.ymId = null;
  state.lastUrl = null;
  state.identified = null;
  state.active = false;
  delete window.ym;
}
