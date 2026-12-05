import { Link } from "react-router-dom";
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
  if (embedded || (choice !== null && !settingsOpen)) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="cookie-consent-title"
      className="fixed inset-x-4 z-[1100] mx-auto max-w-xl rounded-2xl border border-line bg-card p-4 text-ink shadow-[var(--card-shadow)] bottom-[calc(env(safe-area-inset-bottom)+1rem)] sm:p-5"
    >
      <p id="cookie-consent-title" className="text-sm font-semibold">
        {t("consent.title")}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-ink-muted">
        {t("consent.text")}{" "}
        <Link to="/privacy" className="font-semibold text-accent underline-offset-2 hover:underline">
          {t("consent.more")}
        </Link>
      </p>
      <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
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
