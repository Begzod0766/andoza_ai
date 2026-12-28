import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getWaitlistStats, type WaitlistRow } from "@/lib/api/waitlist";
import { PanelState } from "./PanelState";
import { formatUZS } from "@/lib/utils";

const cell = "px-3 py-2 text-right tabular-nums";
const head = "px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-ink-muted";

function Numbers({ row }: { row: WaitlistRow }) {
  return (
    <>
      <td className={cell}>{row.visits}</td>
      <td className={cell}>{row.signups}</td>
      <td className={`${cell} font-semibold`}>{`${row.rate}%`}</td>
    </>
  );
}

/**
 * «Korobka smetasi» waitlist numbers (spec 2026-12-04-smeta-navbat-design): unique visits,
 * signups and the signup rate for each price, then per link source. Contacts are not shown.
 */
export function WaitlistTab() {
  const { t } = useTranslation();
  const stats = useQuery({ queryKey: ["admin", "waitlist"], queryFn: getWaitlistStats, refetchInterval: 60_000 });

  if (stats.isError) return <PanelState retry={() => void stats.refetch()} message={t("dokon.admin.waitlist.loadFailed")} />;
  if (!stats.data) return <PanelState />;
  const { variants, sources, total } = stats.data;

  return (
    <div className="space-y-4 text-ink">
      <dl className="grid grid-cols-3 gap-2 sm:gap-4">
        {(["visits", "signups", "rate"] as const).map(key => (
          <div key={key} className="min-w-0 rounded-2xl border border-line bg-card p-3 [overflow-wrap:anywhere] sm:p-5">
            <dt className="text-xs font-medium text-ink-muted">{t(`dokon.admin.waitlist.${key}`)}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums sm:text-2xl">{total[key]}{key === "rate" && "%"}</dd>
          </div>
        ))}
      </dl>
      <div className="rounded-2xl border border-line bg-card p-4">
        <h2 className="text-base font-bold">{t("dokon.admin.waitlist.heading")}</h2>
        <p className="mt-1 text-sm text-ink-muted">{t("dokon.admin.waitlist.goal")}</p>
        {total.visits === 0 && <p className="mt-3 text-sm">{t("dokon.admin.waitlist.empty")}</p>}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs max-sm:[&_td]:px-1 max-sm:[&_th]:px-1 max-sm:[&_th]:text-[10px] max-sm:[&_th]:normal-case max-sm:[&_th]:tracking-normal sm:text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className={`${head} text-left`}>{t("dokon.admin.waitlist.variant")}</th>
                <th className={head}>{t("dokon.admin.waitlist.price")}</th>
                <th className={head}>{t("dokon.admin.waitlist.visits")}</th>
                <th className={head}>{t("dokon.admin.waitlist.signups")}</th>
                <th className={head}>{t("dokon.admin.waitlist.rate")}</th>
              </tr>
            </thead>
            <tbody>
              {variants.map((v) => (
                <tr key={v.variant} className="border-b border-line/60">
                  <td className="px-3 py-2 font-semibold">{v.variant.toUpperCase()}</td>
                  <td className={cell}>{formatUZS(v.price_uzs)}</td>
                  <Numbers row={v} />
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-3 py-2" colSpan={2}>{t("dokon.admin.waitlist.total")}</td>
                <Numbers row={total} />
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {sources.length > 0 && (
        <div className="rounded-2xl border border-line bg-card p-4">
          <h3 className="text-sm font-bold">{t("dokon.admin.waitlist.bySource")}</h3>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs max-sm:[&_td]:px-1 max-sm:[&_th]:px-1 max-sm:[&_th]:text-[10px] max-sm:[&_th]:normal-case max-sm:[&_th]:tracking-normal sm:text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={`${head} text-left`}>{t("dokon.admin.waitlist.source")}</th>
                  <th className={head}>{t("dokon.admin.waitlist.variant")}</th>
                  <th className={head}>{t("dokon.admin.waitlist.visits")}</th>
                  <th className={head}>{t("dokon.admin.waitlist.signups")}</th>
                  <th className={head}>{t("dokon.admin.waitlist.rate")}</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((s) => (
                  <tr key={`${s.utm_source ?? ""}:${s.variant}`} className="border-b border-line/60">
                    <td className="px-3 py-2 [overflow-wrap:anywhere]">{s.utm_source ?? t("dokon.admin.waitlist.noSource")}</td>
                    <td className={cell}>{s.variant.toUpperCase()}</td>
                    <Numbers row={s} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
