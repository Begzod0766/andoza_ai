import { Fragment, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  getRequestLogSummary,
  listRequestLogs,
  type LogMethod,
  type RequestLogRow,
  type RouteStats,
  type StatusClass,
} from "@/lib/api/requestLogs";
import { cn } from "@/lib/utils";
import { FilterChip } from "@/pages/dokon/admin/FilterChip";

type Period = "1h" | "24h" | "7d";
const PERIOD_MS: Record<Period, number> = { "1h": 3_600_000, "24h": 86_400_000, "7d": 7 * 86_400_000 };
const CLASSES: StatusClass[] = ["2xx", "3xx", "4xx", "5xx"];
const METHODS: LogMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const SLOW_MS = [500, 1000, 3000];
const PER_PAGE = 50;
const REFRESH_MS = 15_000;

/** Tailwind classes for a status pill: green 2xx, blue 3xx, amber 4xx, red 5xx (theme tokens on the bare card, so the text keeps AA contrast day and night). */
export function statusTone(status: number): string {
  if (status >= 500) return "border-bad/50 text-bad";
  if (status >= 400) return "border-warn/50 text-warn";
  if (status >= 300) return "border-accent/50 text-accent";
  return "border-ok/50 text-ok";
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  return sameDay ? time : `${d.toLocaleDateString([], { day: "2-digit", month: "2-digit" })} ${time}`;
}

/** The five routes with the most 5xx (then 4xx), and the five slowest by p95 (3+ requests). */
export function topRoutes(routes: RouteStats[]): { failing: RouteStats[]; slowest: RouteStats[] } {
  const failing = routes
    .filter((r) => r.errors_5xx + r.errors_4xx > 0)
    .sort((a, b) => b.errors_5xx - a.errors_5xx || b.errors_4xx - a.errors_4xx)
    .slice(0, 5);
  const slowest = routes.filter((r) => r.count >= 3).sort((a, b) => b.p95_ms - a.p95_ms).slice(0, 5);
  return { failing, slowest };
}

const head = "px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-ink-muted";
const select = "h-8 rounded-full border border-line bg-card-soft px-3 text-xs font-semibold text-ink placeholder:text-ink-muted disabled:opacity-40";

/**
 * «So'rovlar jurnali» (spec 2026-12-05-sorovlar-jurnali-design): every /api/ request's route,
 * status and duration, for finding bugs. A 24-hour summary on top, then the filtered rows; a row
 * opens its details (request id, error, user, Sentry link).
 */
export function RequestLogTab() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>("24h");
  const [statusClass, setStatusClass] = useState<StatusClass | "">("");
  const [method, setMethod] = useState<LogMethod | "">("");
  const [route, setRoute] = useState("");
  const [userId, setUserId] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [minMs, setMinMs] = useState<number | "">("");
  const [page, setPage] = useState(1);
  const [auto, setAuto] = useState(false);
  const [open, setOpen] = useState<number | null>(null);

  const refetchInterval = auto ? REFRESH_MS : false;
  const summary = useQuery({ queryKey: ["admin", "request-logs", "summary"], queryFn: () => getRequestLogSummary(24), refetchInterval });
  const filters = { period, statusClass, method, route: route.trim(), userId: userId.trim(), errorsOnly, minMs, page };
  const logs = useQuery({
    queryKey: ["admin", "request-logs", filters],
    queryFn: () =>
      listRequestLogs({
        since: new Date(Date.now() - PERIOD_MS[period]).toISOString(),
        status_class: statusClass || undefined,
        method: method || undefined,
        route: filters.route || undefined,
        user_id: /^[0-9a-f-]{36}$/i.test(filters.userId) ? filters.userId : undefined,
        errors_only: errorsOnly || undefined,
        min_ms: minMs === "" ? undefined : minMs,
        page,
        per_page: PER_PAGE,
      }),
    placeholderData: keepPreviousData,
    refetchInterval,
  });

  // Every filter change starts again from page 1.
  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); setOpen(null); };
  const pickRoute = (r: RouteStats) => { change(setRoute)(r.route); setMethod(r.method as LogMethod); };
  const top = summary.data ? topRoutes(summary.data.routes) : null;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-card p-4 text-ink">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">{t("dokon.admin.requests.summary_title")}</h2>
          <label className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            {t("dokon.admin.requests.auto_refresh")}
          </label>
        </div>
        <p className="mt-1 text-sm text-ink-muted">{t("dokon.admin.requests.summary_24h")}</p>
        {summary.isError && <p className="mt-2 text-sm text-bad">{t("dokon.admin.requests.load_failed")}</p>}
        {summary.data && (
          <>
            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([
                ["total", summary.data.total],
                ["errors_5xx", summary.data.errors_5xx],
                ["errors_4xx", summary.data.errors_4xx],
                ["p95", `${summary.data.p95_ms} ms`],
              ] as const).map(([key, value]) => (
                <div key={key} className="rounded-xl bg-card-soft px-3 py-2">
                  <dt className="text-xs text-ink-muted">{t(`dokon.admin.requests.stat.${key}`)}</dt>
                  <dd className={cn("text-lg font-bold tabular-nums", key === "errors_5xx" && summary.data.errors_5xx > 0 && "text-bad")}>{value}</dd>
                </div>
              ))}
            </dl>
            {top && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <RouteList title={t("dokon.admin.requests.top_failing")} empty={t("dokon.admin.requests.none")} routes={top.failing}
                  value={(r) => `${r.errors_5xx} × 5xx · ${r.errors_4xx} × 4xx`} onPick={pickRoute} />
                <RouteList title={t("dokon.admin.requests.top_slow")} empty={t("dokon.admin.requests.none")} routes={top.slowest}
                  value={(r) => `p95 ${r.p95_ms} ms · p50 ${r.p50_ms} ms`} onPick={pickRoute} />
              </div>
            )}
          </>
        )}
      </div>

      <div className="rounded-2xl border border-line bg-card p-4 space-y-3 text-ink">
        <div className="flex flex-wrap items-center gap-2">
          {(["1h", "24h", "7d"] as const).map((p) => (
            <FilterChip key={p} pressed={period === p} onClick={() => change(setPeriod)(p)}>{t(`dokon.admin.requests.period.${p}`)}</FilterChip>
          ))}
          <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
          {CLASSES.map((c) => (
            <FilterChip key={c} pressed={statusClass === c} onClick={() => change(setStatusClass)(statusClass === c ? "" : c)}>{c}</FilterChip>
          ))}
          <FilterChip pressed={errorsOnly} onClick={() => change(setErrorsOnly)(!errorsOnly)}>{t("dokon.admin.requests.errors_only")}</FilterChip>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={t("dokon.admin.requests.method")} className={select} value={method}
            onChange={(e) => change(setMethod)(e.target.value as LogMethod | "")}>
            <option value="">{t("dokon.admin.requests.all_methods")}</option>
            {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <select aria-label={t("dokon.admin.requests.slow")} className={select} value={minMs}
            onChange={(e) => change(setMinMs)(e.target.value === "" ? "" : Number(e.target.value))}>
            <option value="">{t("dokon.admin.requests.any_duration")}</option>
            {SLOW_MS.map((ms) => <option key={ms} value={ms}>{t("dokon.admin.requests.slower_than", { ms })}</option>)}
          </select>
          <input aria-label={t("dokon.admin.requests.route")} placeholder={t("dokon.admin.requests.route_placeholder")}
            className={cn(select, "min-w-[220px] flex-1 font-mono font-normal")} value={route}
            onChange={(e) => change(setRoute)(e.target.value)} />
          <input aria-label={t("dokon.admin.requests.user")} placeholder={t("dokon.admin.requests.user_placeholder")}
            className={cn(select, "w-[200px] font-mono font-normal")} value={userId}
            onChange={(e) => change(setUserId)(e.target.value)} />
        </div>

        {logs.isError && <p className="text-sm text-bad">{t("dokon.admin.requests.load_failed")}</p>}
        {logs.data && logs.data.items.length === 0 && <p className="text-sm text-ink-muted">{t("dokon.admin.requests.empty")}</p>}
        {logs.data && logs.data.items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={head}>{t("dokon.admin.requests.col.time")}</th>
                  <th className={head}>{t("dokon.admin.requests.col.method")}</th>
                  <th className={head}>{t("dokon.admin.requests.col.route")}</th>
                  <th className={head}>{t("dokon.admin.requests.col.status")}</th>
                  <th className={`${head} text-right`}>{t("dokon.admin.requests.col.ms")}</th>
                  <th className={head}>{t("dokon.admin.requests.col.user")}</th>
                  <th className={head}>{t("dokon.admin.requests.col.platform")}</th>
                </tr>
              </thead>
              <tbody>
                {logs.data.items.map((row) => (
                  <Fragment key={row.id}>
                    <tr
                      className={cn("cursor-pointer border-b border-line/60 hover:bg-ink/5", open === row.id && "bg-ink/5")}
                      aria-expanded={open === row.id}
                      onClick={() => setOpen(open === row.id ? null : row.id)}
                    >
                      <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-ink-muted">{formatTime(row.created_at)}</td>
                      <td className="px-2 py-1.5 font-semibold">{row.method}</td>
                      <td className="max-w-[320px] truncate px-2 py-1.5 font-mono text-xs" title={row.route}>{row.route}</td>
                      <td className="px-2 py-1.5">
                        <span className={cn("rounded-full border px-2 py-0.5 text-xs font-bold tabular-nums", statusTone(row.status))}>{row.status}</span>
                      </td>
                      <td className={cn("px-2 py-1.5 text-right tabular-nums", row.duration_ms >= 1000 && "font-semibold text-bad")}>{row.duration_ms}</td>
                      <td className="px-2 py-1.5 font-mono text-xs">{row.user_id ? row.user_id.slice(0, 8) : "—"}</td>
                      <td className="px-2 py-1.5 text-xs">{row.client ?? row.platform}</td>
                    </tr>
                    {open === row.id && (
                      <tr className="border-b border-line/60 bg-card-soft">
                        <td colSpan={7} className="px-3 py-3">
                          <Details row={row} onUser={(id) => { change(setUserId)(id); }} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {logs.data && (page > 1 || logs.data.has_more) && (
          <div className="flex items-center justify-center gap-2">
            <button type="button" className={select} disabled={page <= 1} onClick={() => { setPage(page - 1); setOpen(null); }}>
              {t("dokon.admin.requests.prev")}
            </button>
            <span className="text-xs tabular-nums text-ink-muted">{page}</span>
            <button type="button" className={select} disabled={!logs.data.has_more} onClick={() => { setPage(page + 1); setOpen(null); }}>
              {t("dokon.admin.requests.next")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function RouteList({ title, empty, routes, value, onPick }: {
  title: string;
  empty: string;
  routes: RouteStats[];
  value: (r: RouteStats) => string;
  onPick: (r: RouteStats) => void;
}) {
  return (
    <div>
      <h3 className="text-sm font-bold">{title}</h3>
      {routes.length === 0 ? (
        <p className="mt-1 text-xs text-ink-muted">{empty}</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {routes.map((r) => (
            <li key={`${r.method} ${r.route}`}>
              <button type="button" onClick={() => onPick(r)}
                className="flex w-full items-baseline justify-between gap-2 rounded-lg px-2 py-1 text-left hover:bg-ink/10">
                <span className="truncate font-mono text-xs"><b>{r.method}</b> {r.route}</span>
                <span className="shrink-0 text-xs tabular-nums text-ink-muted">{value(r)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Details({ row, onUser }: { row: RequestLogRow; onUser: (id: string) => void }) {
  const { t } = useTranslation();
  const items: Array<[string, React.ReactNode]> = [
    [t("dokon.admin.requests.detail.request_id"), <code key="rid" className="select-all font-mono text-xs">{row.request_id}</code>],
    [t("dokon.admin.requests.detail.time"), new Date(row.created_at).toLocaleString()],
    [t("dokon.admin.requests.detail.client"), [row.platform, row.client, row.app_version].filter(Boolean).join(" · ")],
    [t("dokon.admin.requests.detail.size"), row.response_bytes != null ? `${row.response_bytes} B` : "—"],
    [t("dokon.admin.requests.detail.ip"), row.ip_hash ?? "—"],
  ];
  return (
    <div className="space-y-2 text-sm">
      {row.error_type && (
        <p className="rounded-lg bg-bad/10 px-3 py-2 text-bad">
          <b>{row.error_type}</b>{row.error_message ? `: ${row.error_message}` : ""}
        </p>
      )}
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
        {items.map(([label, value]) => (
          <Fragment key={label}>
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="break-all">{value}</dd>
          </Fragment>
        ))}
        <dt className="text-xs text-ink-muted">{t("dokon.admin.requests.detail.user")}</dt>
        <dd>
          {row.user_id ? (
            <button type="button" className="font-mono text-xs underline" onClick={() => onUser(row.user_id!)}>
              {row.user_id} — {t("dokon.admin.requests.detail.user_requests")}
            </button>
          ) : "—"}
        </dd>
      </dl>
      {row.sentry_url && (
        <a href={row.sentry_url} target="_blank" rel="noreferrer" className="inline-block text-sm font-semibold underline">
          {t("dokon.admin.requests.detail.sentry")}
        </a>
      )}
    </div>
  );
}
