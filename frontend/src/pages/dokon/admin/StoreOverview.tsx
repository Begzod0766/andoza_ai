import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, CircleAlert, CircleCheck, Clock3, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { intlLocale } from "@/i18n";
import { apiClient } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { downloadsApi, subtotal, type StoreReport, type StoreSync } from "./landingStats";

const stamp = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function Timestamp({ date }: { date?: string | null }) {
  if (!date) return <>—</>;
  const utc = /Z|[+-]\d\d:\d\d$/i.test(date) ? date : date + "Z";
  if (!Number.isFinite(Date.parse(utc))) return <>—</>;
  return <time className="tabular-nums" dateTime={utc}>{stamp.format(new Date(utc)).replaceAll("/", ".")}</time>;
}

async function requestSync(previous: StoreSync[]) {
  try {
    const result = await apiClient<{ queued: boolean }>(downloadsApi + "/sync", { method: "POST" });
    if (!result.queued) throw new Error();
    return { previous, busy: false };
  } catch (error) {
    if ((error as { status?: number })?.status !== 429) throw error;
    return { previous, busy: true };
  }
}

// The stores may finish independently. A queue acknowledgement does not mean data arrived.
function checked(previous: StoreSync[], latest: StoreSync[]) {
  const connected = previous.filter(s => s.status !== "unconfigured");
  const changed = (s: StoreSync) => !!s.checked_at &&
    s.checked_at !== previous.find(old => old.platform === s.platform)?.checked_at;
  return connected.length
    ? connected.every(old => latest.some(s => old.platform === s.platform && changed(s)))
    : latest.some(changed);
}

function UpdateStores({ sync }: { sync: StoreSync[] }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [slow, setSlow] = useState(false);
  const request = useMutation({ mutationFn: requestSync, retry: false });
  const done = request.data && checked(request.data.previous, sync);
  const polling = request.isSuccess && !done && !slow;
  const waiting = request.isPending || polling;

  useEffect(() => {
    if (!polling) return;
    const timer = window.setInterval(() => {
      void client.invalidateQueries({ queryKey: ["admin", "downloads"] }, { cancelRefetch: false });
    }, 3000);
    const limit = window.setTimeout(() => setSlow(true), 30_000);
    return () => { window.clearInterval(timer); window.clearTimeout(limit); };
  }, [client, polling]);

  const message = request.isError ? "failed" : done ? "checked" : slow ? "delayed"
    : request.data?.busy ? "busy" : request.isSuccess ? "queued" : null;
  return (
    <div className="flex min-w-0 flex-col gap-1 md:max-w-[45%] md:shrink-0 md:items-end md:text-right">
      <button type="button" disabled={waiting} onClick={() => { setSlow(false); request.mutate(sync); }}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#3156ce] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2847ac] disabled:opacity-75">
        <RefreshCw aria-hidden size={16} className={cn("shrink-0", waiting && "motion-safe:animate-spin")} />
        {t(waiting ? "conversion.sync.refreshing" : "conversion.sync.refresh")}
      </button>
      {message && <p role={request.isError ? "alert" : "status"}
        className={cn("text-xs md:max-w-xs", request.isError ? "text-bad" : "text-ink-muted")}>
        {t(`conversion.sync.${message}`)}
      </p>}
    </div>
  );
}

function Badge({ store }: { store?: StoreSync }) {
  const { t } = useTranslation();
  const status = store?.status ?? "unknown";
  const Icon = status === "ok" ? CircleCheck : status === "pending" ? Clock3 : CircleAlert;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold",
      status === "ok" ? "bg-ok/10 text-ok" : status === "error" ? "bg-bad/10 text-bad"
        : status === "partial" ? "bg-warn/10 text-warn" : "bg-ink/5 text-ink-muted")}>
      <Icon aria-hidden className="shrink-0" size={14} />
      {t(`conversion.sync.state.${status}`)}
    </span>
  );
}

export function StoreOverview({ report }: { report: StoreReport }) {
  const { t } = useTranslation();
  const fmt = new Intl.NumberFormat(intlLocale());
  const dates = [...new Set(report.overall?.map(row => row.date))].sort().reverse();
  return (
    <section aria-labelledby="all-stores" className="space-y-3 rounded-2xl border border-line bg-card p-4 sm:p-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h3 id="all-stores" className="text-base font-bold">{t("conversion.sync.overall")}</h3>
          <p className="mt-1 text-sm text-ink-muted">{t("conversion.sync.scope")}</p>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-muted">
            <Clock3 size={14} aria-hidden className="shrink-0" />
            {t("conversion.sync.schedule")} · {t("conversion.zone")}
          </p>
        </div>
        <UpdateStores sync={report.sync ?? []} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {(["ios", "android"] as const).map(platform => {
          const store = report.sync?.find(s => s.platform === platform);
          const rows = report.overall?.filter(r => r.platform === platform) ?? [];
          const total = subtotal(rows);
          return (
            <article key={platform} aria-labelledby={`overall-${platform}`} className="min-w-0 rounded-xl border border-line p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold" id={`overall-${platform}`}>{t(platform === "ios" ? "landing.page.appStore" : "landing.page.googlePlay")}</h4>
                <Badge store={store} />
              </div>
              <div className="mt-3 flex flex-wrap items-baseline gap-x-2">
                <strong className="text-2xl font-extrabold tabular-nums">{total === undefined ? "—" : fmt.format(total)}</strong>
                <span className="text-sm">{t(`conversion.sync.${platform}`)}</span>
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                {rows.length ? t("conversion.coverage", { n: rows.length, days: report.days }) : t("conversion.sync.noData")}
              </p>
              {rows.some(row => row.from_console) && (
                <p className="mt-2 text-xs leading-relaxed text-ink">{t("conversion.sync.console")}</p>
              )}
              <div className="mt-3 space-y-1 border-t border-line pt-3 text-xs text-ink-muted">
                <p className="flex flex-wrap justify-between gap-x-2"><span>{t("conversion.sync.lastCheck")}</span><Timestamp date={store?.checked_at} /></p>
                <p className="flex flex-wrap justify-between gap-x-2"><span>{t("conversion.sync.lastUpdate")}</span><Timestamp date={store?.synced_at} /></p>
                {store?.reason && <p className="pt-1 leading-relaxed text-ink">{t(`conversion.sync.reason.${store.reason}`)}</p>}
              </div>
            </article>
          );
        })}
      </div>
      {dates.length > 0 && report.days > 1 && (
        <details className="group border-t border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold">
            {t("conversion.sync.daily")}
            <ChevronDown aria-hidden size={16} className="shrink-0 group-open:rotate-180" />
          </summary>
          <div className="max-h-72 overflow-auto rounded-xl">
            <table aria-label={t("conversion.sync.daily")} className="w-full table-fixed text-right text-xs tabular-nums sm:text-sm">
              <thead className="sticky top-0 bg-card-soft text-ink-muted">
                <tr>
                  <th scope="col" className="px-1 py-3 text-left sm:px-4">{t("conversion.date")}</th>
                  <th scope="col" className="px-1 py-3 sm:px-4">{t("landing.page.appStore")}</th>
                  <th scope="col" className="px-1 py-3 sm:px-4">{t("landing.page.googlePlay")}</th>
                </tr>
              </thead>
              <tbody>
                {dates.map(date => (
                  <tr key={date} className="border-t border-line">
                    <th scope="row" className="px-1 py-2 text-left font-medium sm:px-4">
                      <time dateTime={date}>{date.split("-").reverse().join(".")}</time>
                    </th>
                    {(["ios", "android"] as const).map(platform => {
                      const value = report.overall.find(r => r.date === date && r.platform === platform)?.downloads;
                      return <td key={platform} className="px-1 sm:px-4">{value === undefined ? "—" : fmt.format(value)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
