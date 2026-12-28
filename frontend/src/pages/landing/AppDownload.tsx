import { useTranslation } from "react-i18next";
import { recordLandingAction } from "@/lib/landingEvents";
import { LANDING_ASSETS } from "./landingContext";

// The same static campaign is used by the QR redirect. No browser or visit ID leaves the site.
const IOS = "https://apps.apple.com/app/apple-store/id6833439406?pt=129781623&ct=andoza_landing&mt=8";
const ANDROID = "https://play.google.com/store/apps/details?id=andozaai.com&utm_source=andozaai.uz&utm_campaign=andoza_landing&referrer=utm_source%3Dandozaai.uz%26utm_medium%3Dwebsite%26utm_campaign%3Dandoza_landing";

export function AppDownload({ landingAt }: { landingAt: number | null }) {
  const { t } = useTranslation();
  return (
    <section id="app" className="app-download" aria-labelledby="app-heading">
      <div className="wrap app-inner">
        <div className="app-copy">
          <div className="eyebrow">
            <img src={LANDING_ASSETS + "brand.svg"} width="32" height="32" alt="" />
            {t("landing.page.appNav")}
          </div>
          <h2 id="app-heading">{t("landing.page.appTitle")}</h2>
          <p>{t("landing.page.appText")}</p>
          <div className="store-links">
            <a href={IOS} onClick={() => recordLandingAction("ios_click", landingAt)}>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M16.8 1c.2 2.5-2 5.1-4.5 5 0-2.5 2.1-4.8 4.5-5ZM20.3 8.4c-1.1.7-2.6 2-2.5 4.3 0 2.4 1.6 3.8 3 4.4-.5 1.6-2.6 5.9-4.8 5.9-1.3 0-2-1-3.8-1s-2.6 1-3.9 1C5.7 23 2.7 17.1 2.7 13c0-3.8 2.3-6.7 5.6-6.7 1.7 0 2.8 1.1 4 1.1 1.1 0 2.5-1.2 4.4-1.2 1.6 0 2.9.7 3.6 2.2Z" />
              </svg>
              <span><small>{t("landing.page.iosDevices")}</small>{t("landing.page.appStore")}</span>
            </a>
            <a href={ANDROID} onClick={() => recordLandingAction("android_click", landingAt)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#42baff" d="M3 2a2 2 0 0 0-.4 1.3v17.4c0 .6.1 1 .4 1.3l10-10Z" />
                <path fill="#42d284" d="M3 2c.6-.6 1.5-.6 2.3-.2l12 6.7L13 12Z" />
                <path fill="#ff5353" d="M3 22c.6.6 1.5.6 2.3.2l12-6.7L13 12Z" />
                <path fill="#ffce38" d="m13 12 4.3-3.5 4 2.2c1.2.7 1.2 1.9 0 2.6l-4 2.2Z" />
              </svg>
              <span><small>{t("landing.page.android")}</small>{t("landing.page.googlePlay")}</span>
            </a>
          </div>
        </div>
        <div className="app-phone" aria-hidden="true">
          <img src={LANDING_ASSETS + "after.webp"} alt="" loading="lazy" width="1400" height="940" />
        </div>
        <a href="/app/landing" className="app-qr">
          <img src={LANDING_ASSETS + "app-qr.svg?v=2"} width="165" height="165" alt="" loading="lazy" />
          {t("landing.page.qrHint")}
        </a>
      </div>
    </section>
  );
}
