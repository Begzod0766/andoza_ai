import { useEffect, useMemo, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Nav from "../landing/Nav";
import Footer from "../landing/Footer";
import { Icon } from "../landing/icons";
import WaitlistForm from "./WaitlistForm";
import { currentLanguage } from "@/i18n";
import { postWaitlistVisit } from "@/lib/api";
import { formatUZS } from "@/lib/utils";
import { PRICES, getVisitor } from "@/lib/waitlist";

interface Faq {
  q: string;
  a: string;
}

/**
 * /smeta — the «Korobka smetasi» waitlist (spec 2026-12-04-smeta-navbat-design). Each browser
 * sees one of two prices for good; nobody is charged. The copy stays honest: prices are
 * approximate, no "exact estimate" or shop-count claims, no fake old price, timer or reviews.
 */
export default function SmetaWaitlistPage() {
  const { t } = useTranslation();
  const { search } = useLocation();
  const visitor = useMemo(() => getVisitor(search), [search]);
  const price = formatUZS(PRICES[visitor.variant]);
  const counted = useRef(false);

  useEffect(() => {
    document.title = t("waitlist.metaTitle");
  }, [t]);

  useEffect(() => {
    if (counted.current) return;
    counted.current = true;
    postWaitlistVisit({
      visitor_id: visitor.id,
      variant: visitor.variant,
      utm_source: visitor.source,
      language: currentLanguage(),
    }).catch(() => { /* a lost count must never break the page */ });
  }, [visitor]);

  const toForm = () => document.getElementById("navbat")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const includes = t("waitlist.includes.items", { returnObjects: true }) as string[];
  const honesty = t("waitlist.honesty.items", { returnObjects: true }) as string[];
  const faq = t("waitlist.faq.items", { returnObjects: true }) as Faq[];

  return (
    <div id="top" className="relative min-h-screen overflow-x-clip bg-gradient-to-b from-white to-[#eef0f4] text-neutral-900">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.55]"
        style={{ backgroundImage: "radial-gradient(circle, #cdd2dc 1px, transparent 1.4px)", backgroundSize: "22px 22px" }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[8%] h-[420px] w-[420px] -translate-x-1/2 rounded-full blur-3xl"
        style={{ background: "radial-gradient(circle, rgba(59,127,255,0.18), transparent 70%)" }}
      />

      <Nav />

      <main className="relative z-10">
        {/* ── Hero + price ── */}
        <section className="mx-auto grid max-w-6xl gap-8 px-4 pb-12 pt-6 sm:px-6 sm:pt-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center">
          <div>
            <p className="inline-flex rounded-full bg-[#2563eb]/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#2563eb]">
              {t("waitlist.eyebrow")}
            </p>
            <h1 className="mt-4 text-[2rem] font-extrabold leading-[1.08] tracking-tight sm:text-5xl">{t("waitlist.title")}</h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-neutral-600 sm:text-lg">{t("waitlist.subtitle")}</p>
          </div>

          <div className="relative overflow-hidden rounded-3xl bg-neutral-900 p-6 text-white shadow-[0_30px_60px_-24px_rgba(30,41,59,0.6)] sm:p-7">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full blur-3xl"
              style={{ background: "radial-gradient(circle, rgba(59,127,255,0.5), transparent 70%)" }}
            />
            <p className="relative text-sm font-bold uppercase tracking-wider text-[#7aa5ff]">{t("waitlist.priceLabel")}</p>
            <p className="relative mt-2 text-4xl font-extrabold tracking-tight sm:text-5xl" data-testid="waitlist-price">{price}</p>
            <p className="relative mt-2 text-sm text-neutral-300">{t("waitlist.priceNote")}</p>
            <button
              type="button"
              onClick={toForm}
              className="relative mt-6 w-full rounded-full bg-[#2563eb] px-5 py-3.5 text-sm font-bold text-white shadow-[0_16px_35px_-12px_rgba(37,99,235,0.7)] transition-colors hover:bg-[#1d4ed8]"
            >
              {t("waitlist.cta")}
            </button>
          </div>
        </section>

        {/* ── What you get ── */}
        <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <div className="rounded-3xl bg-white/85 p-6 ring-1 ring-black/5 backdrop-blur shadow-[0_22px_50px_-24px_rgba(30,41,59,0.35)] sm:p-8">
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t("waitlist.includes.heading")}</h2>
            <ul className="mt-5 space-y-3">
              {includes.map((item) => (
                <li key={item} className="flex gap-3 text-[15px] leading-snug text-neutral-700">
                  <span className="mt-0.5 grid h-5 w-5 flex-shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-500">
                    <Icon name="check" className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ── Free sample, refund, bonus ── */}
        <section className="mx-auto grid max-w-6xl gap-4 px-4 py-4 sm:grid-cols-3 sm:px-6">
          {(["free", "guarantee", "bonus"] as const).map((key) => (
            <div key={key} className="rounded-2xl bg-white/85 p-5 ring-1 ring-black/5 backdrop-blur">
              <h3 className="text-base font-bold text-neutral-900">{t(`waitlist.${key}.heading`)}</h3>
              <p className="mt-2 text-sm leading-relaxed text-neutral-600">{t(`waitlist.${key}.text`)}</p>
            </div>
          ))}
        </section>

        {/* ── Plainly said ── */}
        <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5 sm:p-6">
            <h2 className="text-lg font-bold text-amber-900">{t("waitlist.honesty.heading")}</h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-amber-900/90">
              {honesty.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </div>
        </section>

        {/* ── Questions ── */}
        <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t("waitlist.faq.heading")}</h2>
          <div className="mt-5 space-y-2">
            {faq.map((item) => (
              <details key={item.q} className="group rounded-2xl bg-white/85 p-4 ring-1 ring-black/5 open:shadow-sm">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold">
                  {item.q}
                  <span aria-hidden className="text-neutral-400 transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-neutral-600">{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ── Form ── */}
        <section id="navbat" className="mx-auto max-w-2xl scroll-mt-20 px-4 pb-16 pt-8 sm:px-6">
          <WaitlistForm visitor={visitor} price={price} />
        </section>
      </main>

      <Footer />
    </div>
  );
}
