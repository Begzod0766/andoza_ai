import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { openConsentSettings, setConsent, useConsent } from "@/lib/consent";
import { useEmbeddedApp } from "@/lib/embedded";

/**
 * The cookie notice at the bottom of the page: until the visitor picks «Qabul qilish» or «Faqat
 * zarurlari», and again when reopened from «Cookie sozlamalari» (lib/consent). Analytics starts only
 * on «Qabul qilish». Card tokens (bg-card / text-ink / border-line) follow the day / night theme.
 */
export function CookieConsentBanner() {
  const { t } = useTranslation();
  const { choice, settingsOpen } = useConsent();
  const embedded = useEmbeddedApp();
  const { pathname } = useLocation();
  const compact = !settingsOpen && ["/", "/landing", "/landing/"].includes(pathname);
  if (embedded || (choice !== null && !settingsOpen)) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="cookie-consent-title"
      className={`fixed inset-x-4 z-[1100] print:hidden mx-auto max-w-xl rounded-2xl border border-line bg-card text-ink shadow-[var(--card-shadow)] bottom-[calc(env(safe-area-inset-bottom)+1rem)] ${compact ? "p-3 sm:p-4" : "p-4 sm:p-5"}`}
    >
      <p id="cookie-consent-title" className={compact ? "sr-only" : "text-sm font-semibold"}>
        {t("consent.title")}
      </p>
      <p className={compact ? "text-[13px] leading-snug text-ink-muted sm:text-sm" : "mt-1 text-sm leading-relaxed text-ink-muted"}>
        {compact ? t("landing.page.cookieSummary") : t("consent.text")}{" "}
        <Link to="/privacy" className="font-semibold text-accent underline-offset-2 hover:underline">
          {t("consent.more")}
        </Link>
      </p>
      <div className={compact
        ? "mt-2 flex items-stretch gap-2 sm:justify-end [&>button]:min-h-11 max-sm:[&>button]:flex-auto max-sm:[&>button]:px-2 max-sm:[&>button]:text-[13px]"
        : "mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"}>
        <button
          type="button"
          onClick={() => setConsent("essential")}
          className={
            "rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-card-soft" +
            (choice === "essential" ? " ring-2 ring-accent/40" : "")
          }
        >
          {t("consent.essential")}
        </button>
        <button
          type="button"
          onClick={() => setConsent("accepted")}
          className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-light"
        >
          {t("consent.accept")}
        </button>
      </div>
    </div>
  );
}

/** «Cookie sozlamalari»: reopens the banner (footer, privacy page). */
export function CookieSettingsButton({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={openConsentSettings} className={className}>
      {t("consent.settings")}
    </button>
  );
}
