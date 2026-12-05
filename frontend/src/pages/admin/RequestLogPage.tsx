import { useTranslation } from "react-i18next";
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
      <h1 className="text-lg font-semibold text-on-app">{t("dokon.admin.requests.heading")}</h1>
      <RequestLogTab />
    </div>
  );
}
