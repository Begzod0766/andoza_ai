import { useTranslation } from "react-i18next";
import { CircleAlert, Loader2, Inbox } from "lucide-react";

export function PanelState({ retry, message }: { retry?: () => void; message?: string }) {
  const { t } = useTranslation();
  const Icon = retry ? CircleAlert : message ? Inbox : Loader2;
  return (
    <div role={retry ? "alert" : "status"} className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-line bg-card p-5 text-sm text-ink">
      <Icon size={19} aria-hidden className={retry ? "text-bad" : message ? "text-ink-muted" : "animate-spin"} />
      <span>{message ?? t(retry ? "workbench.failed" : "common.yuklanmoqda")}</span>
      {retry && <button type="button" onClick={retry} className="min-h-11 rounded-xl bg-card-soft px-4 font-semibold hover:bg-ink/10">{t("common.qayta_urinish")}</button>}
    </div>
  );
}
