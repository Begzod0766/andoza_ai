import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";

export default function Nav() {
  const { t } = useTranslation();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-30 transition-colors duration-300 ${
        scrolled
          ? "border-b border-black/5 bg-white/75 backdrop-blur-md shadow-[0_10px_30px_-20px_rgba(30,41,59,0.5)]"
          : "border-b border-transparent bg-transparent"
      }`}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-4 sm:px-6">
        <a href="#top" className="flex min-w-0 items-center gap-2.5">
          <img src="/icon.svg" alt="andoza.ai" className="h-9 w-9 flex-shrink-0" />
          {/* on phones the icon alone carries the brand; the word shows once there is room
              for it and can never slide under the language switch (wider Safari fonts) */}
          <span className="hidden truncate text-lg font-bold tracking-tight min-[480px]:inline">andoza.ai</span>
        </a>
        <div className="flex flex-shrink-0 items-center gap-2 sm:gap-3">
          <LanguageSwitcher />
          {/* «Kirish» is for people who already have an account, on phones too */}
          <Link
            to="/login"
            className="inline-flex whitespace-nowrap rounded-full px-2.5 py-2 text-sm font-semibold text-neutral-700 transition-colors hover:bg-white/70 hover:text-neutral-900 sm:px-4"
          >
            {t("landing.nav.login")}
          </Link>
          {/* the landing's sample room: its studio demo opens on the wallpaper step for #story */}
          <Link
            to={{ pathname: "/", hash: "#story" }}
            className="hidden whitespace-nowrap rounded-full bg-neutral-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-neutral-800 min-[400px]:inline-flex"
          >
            {t("landing.nav.start")}
          </Link>
        </div>
      </div>
    </header>
  );
}
