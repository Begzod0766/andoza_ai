import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { RequestLogTab } from "./RequestLog";

/**
 * «So'rovlar jurnali» as its own admin page (/admin/sorovlar), opened from the sidebar rail
 * (desktop) or the Profil menu (phone). The route guard (RequireAdmin) keeps others out; the API
 * answers 403 to them too.
 */
export default function RequestLogPage() {
  const { t } = useTranslation();
  return (
    <div className="max-w-5xl mx-auto p-4 space-y-4">
      <Link to="/admin" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-4 text-sm font-semibold text-ink hover:bg-card-soft">
        <ArrowLeft size={16} aria-hidden />{t("workbench.title")}
      </Link>
      <h1 className="text-2xl font-extrabold text-on-app">{t("dokon.admin.requests.heading")}</h1>
      <RequestLogTab />
    </div>
  );
}
