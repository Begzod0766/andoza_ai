import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import HeroRoom from "./hero-room/HeroRoom";
import { CREATE_ROOM_HREF, DEMO_HREF, onDemoClick } from "./demoLink";

// ─── Hero ────────────────────────────────────────────────────────────────────
// The promise on the left, the product doing it on the right: a room that
// builds itself from plan to estimate (stacked under the text on phones).

export default function Hero() {
  const { t } = useTranslation();

  return (
    <main className="relative z-10 mx-auto grid max-w-6xl items-center gap-10 px-5 pb-20 pt-6 sm:px-6 sm:pt-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-14 lg:pb-24 lg:pt-16">
      <div className="text-left">
        <span className="animate-rise-in mb-6 inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white/70 px-4 py-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-500 backdrop-blur">
          <span className="h-1.5 w-1.5 rounded-full bg-[#3b7fff]" />
          {t("landing.hero.eyebrow")}
        </span>

        <h1 className="animate-rise-in text-[36px] font-extrabold leading-[1.04] tracking-tight sm:text-6xl lg:text-[64px]">
          {t("landing.hero.title1")}
          <br />
          {/* the second line stays blue end to end: the old fade into grey fell under 3:1 on white */}
          <span className="bg-gradient-to-r from-[#1d4ed8] to-[#2563eb] bg-clip-text text-transparent">
            {t("landing.hero.title2")}
          </span>
        </h1>

        <p
          className="animate-rise-in mt-5 max-w-lg text-base text-neutral-600 sm:text-lg"
          style={{ animationDelay: "0.08s" }}
        >
          {t("landing.hero.subtitle")}
        </p>

        <div
          className="animate-rise-in mt-8 flex flex-wrap items-center gap-3"
          style={{ animationDelay: "0.16s" }}
        >
          {/* the sample room is the story below: no account, nothing saved */}
          <a
            href={DEMO_HREF}
            onClick={onDemoClick}
            className="inline-flex items-center gap-2 rounded-full bg-[#2563eb] px-7 py-3.5 text-sm font-bold text-white shadow-[0_16px_35px_-12px_rgba(37,99,235,0.7)] transition-transform hover:-translate-y-0.5 hover:bg-[#1d4ed8] active:translate-y-0"
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <path d="M8 5v14l11-7z" />
            </svg>
            {t("landing.hero.primary")}
          </a>
          <Link
            to={CREATE_ROOM_HREF}
            className="inline-flex items-center rounded-full bg-white px-6 py-3.5 text-sm font-bold text-[#1d4ed8] shadow ring-1 ring-[#2563eb]/25 transition-colors hover:bg-[#eff4ff]"
          >
            {t("landing.hero.secondary")}
          </Link>
        </div>

        <p className="animate-rise-in mt-4 max-w-lg text-[13px] leading-snug text-neutral-600" style={{ animationDelay: "0.22s" }}>
          {t("landing.hero.note")}
        </p>
        <p className="animate-rise-in mt-2 flex max-w-lg items-start gap-2 text-[13px] leading-snug text-neutral-600" style={{ animationDelay: "0.26s" }}>
          <svg className="mt-0.5 flex-shrink-0 text-[#2563eb]" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
          {t("landing.hero.noLidar")}
        </p>
      </div>

      <div className="mx-auto w-full max-w-[560px]">
        <HeroRoom />
      </div>
    </main>
  );
}
