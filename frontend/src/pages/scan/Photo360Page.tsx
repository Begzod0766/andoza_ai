import { CameraOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Panel } from "@/components/ui/Panel";

// Older links can still open this page. Never credit a photo that wasn't taken.
export default function Photo360Page() {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-screen items-center justify-center bg-paper p-4">
      <Panel className="w-full max-w-md space-y-4 p-6 text-ink">
        <CameraOff size={32} aria-hidden="true" className="text-ink-muted" />
        <h1 className="text-xl font-extrabold">{t("scan.photo360.unavailable")}</h1>
        <p className="text-sm text-ink-muted">{t("scan.photo360.alternative")}</p>
        <Link className="block rounded-full bg-brand px-5 py-3 text-center font-semibold text-white" to="/scan/draw" replace>
          {t("scan.photo360.draw")}
        </Link>
        <Link className="block rounded-full bg-card-soft px-5 py-3 text-center font-semibold" to="/projects" replace>
          {t("projects.mening_loyihalarim")}
        </Link>
      </Panel>
    </main>
  );
}
