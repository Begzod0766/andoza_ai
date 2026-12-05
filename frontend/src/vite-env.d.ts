/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  /** PostHog project key; analytics stays off without it. */
  readonly VITE_POSTHOG_KEY?: string;
  /** PostHog ingest host; default https://eu.i.posthog.com. */
  readonly VITE_POSTHOG_HOST?: string;
  /** Yandex Metrika counter id; the tag is not loaded without it. */
  readonly VITE_YM_ID?: string;
  readonly VITE_GOOGLE_SITE_VERIFICATION?: string;
  readonly VITE_YANDEX_VERIFICATION?: string;
}
