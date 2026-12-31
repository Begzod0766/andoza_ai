import { useTranslation } from "react-i18next";
import type { TKey } from "@/i18n";
import type { Warning } from "@/features/mebel/engine";
import { formatParams } from "./format";

export function WarningsList({ warnings, labelOf }: { warnings: Warning[]; labelOf(cabinetId?: string): string | null }) {
  const { t } = useTranslation();
  if (warnings.length === 0) return <p className="text-sm text-ink-muted">{t("mebel.no_warnings")}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {warnings.map((w, i) => (
        <li key={i} className="rounded-xl bg-warn/10 px-3 py-2 text-sm text-ink">
          {labelOf(w.cabinetId) ? <span className="mr-1 font-semibold">{labelOf(w.cabinetId)}:</span> : null}
          {t(`mebel.warning.${w.code}` as TKey, formatParams(w.params))}
        </li>
      ))}
    </ul>
  );
}
