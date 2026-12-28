import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Download, MousePointerClick, PencilRuler, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { intlLocale } from "@/i18n";
import { apiClient } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { PanelState } from "./PanelState";
import { StoreReports } from "./StoreReports";
import { StoreOverview } from "./StoreOverview";
import { downloadsApi, landingApi, subtotal, type LandingStats, type StoreReport } from "./landingStats";

const cards = [
  { id: "visitors", icon: Users, color: "bg-blue-600 text-white" },
  { id: "draw_start", icon: PencilRuler, color: "bg-teal-700 text-white" },
  { id: "store", icon: MousePointerClick, color: "bg-violet-600 text-white" },
  { id: "downloads", icon: Download, color: "bg-amber-700 text-white" },
] as const;

export function ConversionTab({ test }: { test: boolean }) {
  const { t } = useTranslation();
  const [days, setDays] = useState(7);
  const stats = useQuery({
    queryKey: ["admin", "landing", days, test],
    queryFn: () => apiClient<LandingStats>(landingApi + "?days=" + days + (test ? "&test=true" : "")),
    refetchInterval: 30_000,
  });
  const reports = useQuery({
    queryKey: ["admin", "downloads", days],
    queryFn: () => apiClient<StoreReport>(downloadsApi + "?days=" + days),
    enabled: !test,
    refetchInterval: 60_000,
  });
  const data = stats.data;
  const report = !test && reports.data?.until === data?.until ? reports.data : undefined;
  const locale = intlLocale();
  const fmt = new Intl.NumberFormat(locale);
  // Some mobile browsers lack Uzbek month names and return placeholders like M12.
  const date = (v: string) => v.split("-").reverse().join(".");
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const reported = subtotal(report?.rows ?? []);
  const display = (n: number | undefined) => n === undefined ? "—" : fmt.format(n);

  return (
    <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div>
          <h2 className="text-lg font-bold text-on-app">{t("conversion.title")}</h2>
          {data && <div className="text-xs text-on-app opacity-80">
            {date(data.since)}{days > 1 && " – " + date(data.until)} · {t("conversion.zone")}
          </div>}
        </div>
        <div role="group" aria-label={t("conversion.period")} className="grid w-full grid-cols-4 rounded-xl border border-line bg-card p-1 sm:w-auto">
          {[1, 7, 30, 90].map(n => (
            <button type="button" key={n} aria-pressed={days === n} onClick={() => setDays(n)}
              className={cn("min-h-10 rounded-lg px-1 text-xs font-bold sm:px-4 sm:text-sm", days === n ? "bg-[#3156ce] text-white" : "text-ink-muted hover:bg-card-soft")}>
              {n === 1 ? t("conversion.today") : t("conversion.days", { n })}
            </button>
          ))}
        </div>
      </div>
      {test && <div className="flex flex-wrap justify-between gap-2 rounded-xl border border-warn bg-card p-3 text-sm font-bold">
        <span>{t("conversion.test")}</span><Link to="?tab=conversion" className="underline">{t("conversion.real")}</Link>
      </div>}
      {stats.isError && <PanelState retry={() => void stats.refetch()} />}
      {stats.isPending && <PanelState />}
      {data && <>
        {!data.enabled && <p role="alert" className="rounded-xl border border-warn bg-card p-3 text-sm">{t("conversion.off")}</p>}
        <dl className={cn("grid grid-cols-2 gap-2 sm:gap-3", test ? "md:grid-cols-3" : "lg:grid-cols-4")}>
          {cards.map(({ id, icon: Icon, color }) => {
            if (test && id === "downloads") return null;
            const count = id === "downloads" ? reported : data[id];
            const hint = id === "visitors" ? t("conversion.unique")
              : id === "downloads" ? (!report ? "—" : reported === undefined ? t("conversion.missing")
                : report.rows.length === days * 2 ? t("conversion.full") : t("conversion.partial"))
              : data.visitors ? t("conversion.share", { rate: percent.format(data[id] / data.visitors) })
              : t("conversion.noVisitors");
            return (
              <div key={id} className="flex min-w-0 flex-col rounded-2xl border border-line bg-card p-3 sm:p-4">
                <dt className="flex flex-col items-start gap-2 text-xs font-semibold sm:flex-row sm:items-center sm:text-sm">
                  <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-xl", color)}><Icon aria-hidden size={17} /></span>
                  {t(`conversion.${id}`)}
                </dt>
                <dd className="mt-auto pt-2 text-2xl font-extrabold tabular-nums sm:text-3xl">{display(count)}</dd>
                <dd className="mt-1 text-xs text-ink-muted">{hint}</dd>
              </div>
            );
          })}
        </dl>
        <section className="space-y-3 rounded-2xl border border-line bg-card p-4 sm:p-5">
          <h3 className="text-base font-bold">{t("conversion.path")}</h3>
          {(["draw_open", "draw_start", "store"] as const).map(id => (
            <div key={id} className="space-y-1.5">
              <div className="flex justify-between gap-2 text-xs sm:text-sm">
                <span>{t(`conversion.${id}`)}</span>
                <span className="shrink-0 tabular-nums"><b>{display(data[id])}</b>
                  {data.visitors > 0 && " · " + percent.format(data[id] / data.visitors)}
                </span>
              </div>
              <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-ink/10">
                <div className={cn("h-full rounded-full", id === "store" ? "bg-violet-500" : id === "draw_start" ? "bg-teal-500" : "bg-blue-500")}
                  style={{ width: (data.visitors ? 100 * data[id] / data.visitors : 0) + "%" }} />
              </div>
            </div>
          ))}
          <p className="text-xs leading-relaxed text-ink-muted">{t("conversion.method")}</p>
        </section>
        {!test && reports.isError && <PanelState message={t("conversion.loadError")} retry={() => void reports.refetch()} />}
        {!test && reports.isPending && <PanelState />}
        <section aria-labelledby="campaign-stores" className="space-y-3 rounded-2xl border border-line bg-card p-4 sm:p-5">
          <h3 id="campaign-stores" className="text-base font-bold">{t("conversion.stores")}</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(["ios", "android"] as const).map(platform => {
              const rows = report?.rows.filter(r => r.platform === platform) ?? [];
              return (
                <div key={platform} className="rounded-xl bg-card-soft p-3">
                  <h4 className="mb-1 text-sm font-bold">{t(platform === "ios" ? "landing.page.appStore" : "landing.page.googlePlay")}</h4>
                  <p className="flex justify-between gap-2 text-sm">{t("conversion.clicks")} <b>{display(data[platform])}</b></p>
                  {!test && <p className="flex justify-between gap-2 text-sm">{t("conversion.downloads")} <b>{display(subtotal(rows))}</b></p>}
                  {!test && report && <p className="mt-1 text-xs text-ink-muted">
                    {rows.length ? t("conversion.coverage", { n: rows.length, days }) : t("conversion.missing")}
                  </p>}
                </div>
              );
            })}
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">{t("conversion.storeNote")}</p>
          {report && !reports.isError && <StoreReports key={report.since + report.until} report={report} />}
        </section>
        {report && <StoreOverview report={report} />}
        <section className="rounded-2xl border border-line bg-card">
          <h3 className="p-4 text-base font-bold">{t("conversion.daily")}</h3>
          <div className="max-h-96 overflow-auto rounded-b-2xl">
            <table aria-label={t("conversion.daily")} className="w-full table-fixed text-right text-xs tabular-nums sm:text-sm">
              <thead className="sticky top-0 bg-card-soft text-ink-muted">
                <tr>
                  {(["date", "visitors", "open", "draw", "clicks"] as const).map(id => (
                    <th key={id} scope="col" className={cn("px-1 py-3 text-[10px] font-semibold first:text-left sm:px-4 sm:text-xs", id === "open" && "hidden sm:table-cell")}>{t(`conversion.${id}`)}</th>
                  ))}
                  {!test && <th scope="col" className="px-1 py-3 text-[10px] font-semibold sm:px-4 sm:text-xs">{t("conversion.installs")}</th>}
                </tr>
              </thead>
              <tbody>
                {[...data.daily].reverse().map(row => (
                  <tr key={row.date} className="border-t border-line hover:bg-card-soft">
                    <th scope="row" className="px-1 py-3 text-left font-medium sm:px-4"><time dateTime={row.date}>{date(row.date).slice(0, 5)}</time></th>
                    {(["visitors", "draw_open", "draw_start", "store"] as const).map(id => <td className={cn("px-1 sm:px-4", id === "draw_open" && "hidden sm:table-cell")} key={id}>{display(row[id])}</td>)}
                    {!test && <td className="px-1 sm:px-4">{display(subtotal(report?.rows.filter(r => r.date === row.date) ?? []))}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </>}
    </div>
  );
}
