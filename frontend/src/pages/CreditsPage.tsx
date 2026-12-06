import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { listModelCredits, type ModelCredit } from "@/lib/api";

/**
 * «3D modellar mualliflari»: the credit CC BY 4.0 asks for, one entry per live catalog model that
 * carries it (furniture.attribution, GET /model-credits). Public, linked from the landing footer.
 */
/** The site a model came from, by its link: «Sketchfab», «Poly Pizza». */
function sourceSite(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host === "poly.pizza" ? "Poly Pizza" : host === "sketchfab.com" ? "Sketchfab" : host;
  } catch {
    return "";
  }
}

export default function CreditsPage() {
  const { t } = useTranslation();
  const [credits, setCredits] = useState<ModelCredit[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    listModelCredits()
      .then((rows) => live && setCredits(rows))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-b from-white to-[#eef0f4] text-neutral-900">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
        <Link to="/" className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="andoza.ai" className="h-8 w-8" />
          <span className="text-base font-bold tracking-tight">andoza.ai</span>
        </Link>
        <LanguageSwitcher />
      </header>

      <main className="mx-auto max-w-3xl px-6 pb-16">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{t("landing.credits.title")}</h1>
        <p className="mt-6 leading-relaxed text-neutral-700">{t("landing.credits.intro")}</p>
        <p className="mt-3 leading-relaxed text-neutral-700">{t("landing.credits.changes")}</p>

        {failed && <p className="mt-8 text-neutral-500">{t("landing.credits.error")}</p>}
        {!failed && credits === null && <p className="mt-8 text-neutral-500">{t("landing.credits.loading")}</p>}
        {credits !== null && credits.length === 0 && <p className="mt-8 text-neutral-500">{t("landing.credits.empty")}</p>}

        {credits !== null && credits.length > 0 && (
          <ul className="mt-8 space-y-3">
            {credits.map((c) => (
              <li key={c.id} className="flex items-center gap-4 rounded-2xl border border-black/5 bg-white p-3">
                {c.thumbnail_url ? (
                  <img src={c.thumbnail_url} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-xl bg-neutral-100 object-cover" />
                ) : (
                  <div className="h-16 w-16 shrink-0 rounded-xl bg-neutral-100" />
                )}
                <div className="min-w-0 text-sm leading-relaxed">
                  <p className="font-semibold text-neutral-900">{c.name_uz}</p>
                  <p className="text-neutral-700">
                    «<a href={c.source_url} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">{c.title}</a>»
                    {", "}
                    {t("landing.credits.by", { author: c.author, site: sourceSite(c.source_url) })}
                  </p>
                  <p className="text-neutral-500">
                    {t("landing.credits.license")}:{" "}
                    <a href={c.license_url} target="_blank" rel="noopener noreferrer" className="hover:underline">{c.license}</a>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-10">
          <Link to="/" className="text-sm font-semibold text-brand hover:underline">
            ← {t("landing.credits.back")}
          </Link>
        </div>
      </main>
    </div>
  );
}
