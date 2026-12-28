import { useEffect, useState, type ReactNode } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, ChevronDown, CircleX, SlidersHorizontal, MapPin, Phone, ReceiptText, Search, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TKey } from "@/i18n";
import { listAdminOrders, listAdminStores, setAdminOrderStatus, type AdminOrder } from "@/lib/api";
import { useDebounce } from "@/hooks/useDebounce";
import type { OrderStatus } from "@/lib/api/orders";
import { cn, formatUZS, formatUZSCompact } from "@/lib/utils";
import {
  ADMIN_CAN_CANCEL, NEXT_ORDER_ACTION, ORDER_STATUSES, ORDER_STATUS_DOTS, ORDER_STATUS_KEYS, ORDER_STATUS_STYLES,
  cancelledByLabel, formatWhen, nextOrdersPage, paymentLabel,
} from "@/lib/orderStatus";
import { Button } from "@/components/ui/Button";
import { IconBubble, Panel } from "@/components/ui/Panel";
import { errorMessage } from "./errorMessage";
import { PanelState } from "./PanelState";
import { FilterChip } from "./FilterChip";
import { type FormError, requestError } from "@/lib/formError";

const KEY = ["admin", "orders"] as const;
const MIN_REASON = 3;
const FILTERS: Array<{ value: OrderStatus | "all"; labelKey: TKey }> = [
  { value: "all", labelKey: "dokon.admin.hammasi" },
  { value: "accepted", labelKey: ORDER_STATUS_KEYS.accepted },
  { value: "gathering", labelKey: ORDER_STATUS_KEYS.gathering },
  { value: "on_the_way", labelKey: ORDER_STATUS_KEYS.on_the_way },
  { value: "delivered", labelKey: ORDER_STATUS_KEYS.delivered },
  { value: "cancelled", labelKey: ORDER_STATUS_KEYS.cancelled },
];

const FIELD = "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5B84F5]/70";
/** The small caps over a filter group and over a block of the open order. */
const CAPTION = "text-[11px] font-bold uppercase tracking-wide text-ink-muted";

/** A stage as a pill of one fixed width, so a column of them lines up. */
function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  const s = (status in ORDER_STATUS_STYLES ? status : "accepted") as OrderStatus;
  return (
    <span className={cn("inline-flex w-[7.75rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold", ORDER_STATUS_STYLES[s])}>
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", ORDER_STATUS_DOTS[s])} />
      {status in ORDER_STATUS_KEYS ? t(ORDER_STATUS_KEYS[s]) : status}
    </span>
  );
}

/** Where the order is on accepted → gathering → on the way → delivered. A phone keeps only the current label. */
function StageTrack({ status }: { status: OrderStatus }) {
  const { t } = useTranslation();
  const at = ORDER_STATUSES.indexOf(status);
  return (
    <ol aria-label={t("dokon.admin.orders.stages")} className="flex max-w-3xl items-center gap-2">
      {ORDER_STATUSES.map((s, i) => {
        const done = i < at;
        const current = i === at;
        return (
          <li key={s} aria-current={current ? "step" : undefined} className={cn("flex min-w-0 items-center gap-2", i > 0 && "flex-1")}>
            {i > 0 && <span aria-hidden="true" className={cn("h-px min-w-3 flex-1", i <= at ? "bg-ink/40" : "bg-ink/15")} />}
            <span
              aria-hidden="true"
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px]",
                done && "border-ink/40 bg-ink/10 text-ink",
                current && cn("border-transparent ring-4 ring-ink/5", ORDER_STATUS_DOTS[s]),
                !done && !current && "border-ink/20 bg-card",
              )}
            >
              {done && <Check size={11} strokeWidth={3} />}
            </span>
            <span className={cn("whitespace-nowrap text-xs", current ? "font-bold text-ink" : "hidden text-ink-muted sm:inline")}>{t(ORDER_STATUS_KEYS[s])}</span>
          </li>
        );
      })}
    </ol>
  );
}

function InfoRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 px-3.5 py-2.5">
      <span aria-hidden="true" className="mt-0.5 shrink-0 text-ink-muted">{icon}</span>
      <div className="min-w-0">
        <dt className="text-[11px] text-ink-muted">{label}</dt>
        <dd className="break-words text-sm font-semibold text-ink">{children}</dd>
      </div>
    </div>
  );
}

function Details({ order, busy, onAdvance, onCancel }: {
  order: AdminOrder; busy: boolean; onAdvance: (o: AdminOrder) => void; onCancel: (o: AdminOrder, reason: string) => void;
}) {
  const { t } = useTranslation();
  const status = order.status as OrderStatus;
  const next = NEXT_ORDER_ACTION[status];
  const canCancel = ADMIN_CAN_CANCEL.includes(status);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const none = <span className="font-normal text-ink-muted">{t("dokon.admin.orders.not_given")}</span>;

  return (
    <div className="flex min-w-0 flex-col gap-4 border-t border-line bg-card-soft/50 px-4 py-4 md:px-5 md:py-5">
      {ORDER_STATUSES.includes(status) && <StageTrack status={status} />}
      {!order.store_id && <p className="rounded-xl bg-warn/10 px-3 py-2 text-xs font-semibold text-warn">{t("dokon.order.no_store_note")}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className="min-w-0 space-y-2">
          <h3 className={CAPTION}>{t("dokon.admin.orders.delivery")}</h3>
          <dl className="divide-y divide-line rounded-2xl border border-line bg-card">
            <InfoRow icon={<MapPin size={16} />} label={t("common.manzil")}>{order.delivery_address ?? none}</InfoRow>
            <InfoRow icon={<Phone size={16} />} label={t("common.telefon")}>
              {order.phone ? <a href={`tel:${order.phone.replace(/[^\d+]/g, "")}`} className="tabular-nums text-accent hover:underline">{order.phone}</a> : none}
            </InfoRow>
            <InfoRow icon={<Wallet size={16} />} label={t("dokon.admin.orders.payment")}>
              {order.payment_method ? paymentLabel(order.payment_method, t) : none}
            </InfoRow>
          </dl>
        </section>

        <section className="min-w-0 space-y-2">
          <h3 className={CAPTION}>{t("dokon.admin.orders.col_items")} · {order.lines.length}</h3>
          <div className="rounded-2xl border border-line bg-card">
            <ul className="divide-y divide-line">
              {order.lines.map((l) => (
                <li key={l.id} className="flex items-start justify-between gap-4 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{l.product_name}</p>
                    <p className="text-xs tabular-nums text-ink-muted">{l.quantity} {l.unit} × {formatUZS(l.unit_price_uzs)}</p>
                  </div>
                  <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-ink">{formatUZS(l.unit_price_uzs * l.quantity)}</span>
                </li>
              ))}
            </ul>
            <div className="flex items-baseline justify-between gap-4 border-t border-line px-3.5 py-3">
              <span className="text-sm font-extrabold text-ink">{t("common.jami")}</span>
              <span className="whitespace-nowrap text-base font-extrabold tabular-nums text-ink">{formatUZS(order.total_uzs)}</span>
            </div>
          </div>
        </section>
      </div>

      {status === "cancelled" ? (
        <p className="flex items-start gap-2 rounded-2xl border border-bad/25 bg-bad/5 px-4 py-3 text-sm text-ink">
          <CircleX size={16} className="mt-0.5 shrink-0 text-bad" aria-hidden="true" />
          {t("dokon.order.cancelled_line", { who: order.cancelled_by ? cancelledByLabel(order.cancelled_by, t) : t("dokon.order.unknown"), reason: order.cancel_reason ?? "—" })}
        </p>
      ) : cancelling ? (
        <form
          className="space-y-3 rounded-2xl border border-bad/30 bg-bad/5 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim().length >= MIN_REASON) onCancel(order, reason.trim());
          }}
        >
          <label htmlFor={`admin-cancel-${order.id}`} className="block text-xs font-bold text-ink">{t("dokon.order.cancel_reason")}</label>
          <textarea
            id={`admin-cancel-${order.id}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
            rows={2}
            autoFocus
            className={`w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-ink ${FIELD}`}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="soft" size="sm" onClick={() => { setCancelling(false); setReason(""); }}>{t("common.ortga")}</Button>
            <Button type="submit" variant="danger" size="sm" loading={busy} disabled={reason.trim().length < MIN_REASON}>{t("dokon.order.confirm_cancel")}</Button>
          </div>
        </form>
      ) : (next || canCancel) ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          {next ? (
            <Button size="sm" loading={busy} onClick={() => onAdvance(order)} rightIcon={<ArrowRight size={15} aria-hidden="true" />}>
              {t(next.labelKey)}
            </Button>
          ) : <span />}
          {canCancel && (
            <Button
              size="sm"
              variant="soft"
              className="ml-auto bg-transparent text-bad ring-1 ring-inset ring-bad/30 hover:bg-bad/10"
              leftIcon={<CircleX size={15} aria-hidden="true" />}
              onClick={() => setCancelling(true)}
            >
              {t("dokon.order.cancel_btn")}
            </Button>
          )}
        </div>
      ) : (
        <p className="flex items-center gap-2 border-t border-line pt-4 text-sm font-semibold text-ok">
          <Check size={16} aria-hidden="true" />
          {t("dokon.order.finished")}
        </p>
      )}
    </div>
  );
}


type Period = "today" | "week" | "month" | "all";
const PERIODS: Array<{ value: Period; labelKey: TKey }> = [
  { value: "today", labelKey: "dokon.admin.orders.today" },
  { value: "week", labelKey: "dokon.admin.orders.week" },
  { value: "month", labelKey: "dokon.admin.orders.month" },
  { value: "all", labelKey: "dokon.admin.orders.all_time" },
];

/** The start of the period, as the server wants it: today from local midnight, else so many days back. */
function periodStart(period: Period): string | undefined {
  if (period === "all") return undefined;
  const d = new Date();
  if (period === "today") d.setHours(0, 0, 0, 0);
  else d.setDate(d.getDate() - (period === "week" ? 7 : 30));
  return d.toISOString();
}

type Show = "all" | "md" | "lg";
const COLUMNS: Array<{ key: TKey; show: Show; end?: boolean }> = [
  { key: "dokon.admin.orders.col_no", show: "all" },
  { key: "dokon.admin.orders.col_store", show: "all" },
  { key: "dokon.admin.orders.col_phone", show: "lg" },
  { key: "dokon.admin.orders.col_date", show: "md" },
  { key: "dokon.admin.orders.col_items", show: "lg", end: true },
  { key: "dokon.admin.orders.col_sum", show: "all", end: true },
  { key: "dokon.admin.orders.col_status", show: "all" },
];
const SHOW: Record<Show, string> = { all: "", md: "hidden md:block", lg: "hidden lg:block" };
/**
 * A phone row is a two-line card: number and stage on top, shop and a short sum below, the chevron
 * at the side. From md the columns line up as a table (№, shop, date, sum, stage); lg adds phone and items.
 */
const GRID =
  "grid grid-cols-[minmax(0,1fr)_auto_1.25rem] items-center gap-x-3 gap-y-1 " +
  "md:grid-cols-[6.5rem_minmax(0,1.6fr)_8.5rem_9.5rem_7.75rem_1.25rem] md:gap-x-4 md:gap-y-0 " +
  "lg:grid-cols-[6.5rem_minmax(0,1.6fr)_minmax(0,1fr)_8.5rem_4.5rem_9.5rem_7.75rem_1.25rem]";
const PAD = "px-4 md:px-5";

/** Grey bars in the shape of the table while the first page loads. */
function TableSkeleton() {
  const { t } = useTranslation();
  return (
    <Panel className="overflow-hidden p-0" aria-busy="true">
      <span className="sr-only">{t("common.yuklanmoqda")}</span>
      <div aria-hidden="true" className={`${GRID} ${PAD} hidden h-10 border-b border-line md:grid`}>
        {COLUMNS.map((c) => (
          <span key={c.key} className={cn("h-2.5 w-14 rounded-full bg-ink/10", SHOW[c.show], c.end && "justify-self-end")} />
        ))}
      </div>
      <div aria-hidden="true" className="divide-y divide-line">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={`${GRID} ${PAD} py-3.5`} style={{ opacity: 1 - i * 0.12 }}>
            <span className="col-start-1 row-start-1 h-3 w-20 animate-pulse rounded-full bg-ink/10 md:col-start-auto md:row-start-auto" />
            <span className="col-start-1 row-start-2 h-3 w-36 animate-pulse rounded-full bg-ink/10 md:col-start-auto md:row-start-auto" />
            <span className="hidden h-3 w-28 animate-pulse rounded-full bg-ink/10 lg:block" />
            <span className="hidden h-3 w-24 animate-pulse rounded-full bg-ink/10 md:block" />
            <span className="hidden h-3 w-6 animate-pulse justify-self-end rounded-full bg-ink/10 lg:block" />
            <span className="col-start-2 row-start-2 h-3 w-20 animate-pulse justify-self-end rounded-full bg-ink/10 md:col-start-auto md:row-start-auto md:w-28" />
            <span className="col-start-2 row-start-1 h-5 w-[7.75rem] animate-pulse rounded-full bg-ink/10 md:col-start-auto md:row-start-auto" />
            <span className="col-start-3 row-span-2 row-start-1 h-4 w-4 rounded bg-ink/5 md:col-start-auto md:row-span-1 md:row-start-auto" />
          </div>
        ))}
      </div>
    </Panel>
  );
}

/** Every order in the system, for the administrators: a table filtered by stage, shop, period and
 *  number or phone. A row opens to show the delivery details and lines, and to move or cancel it. */
export function AdminOrders({ onError }: { onError: (message: FormError) => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [showFilters, setShowFilters] = useState(false);
  const [filter, setFilter] = useState<OrderStatus | "all">("all");
  const [storeId, setStoreId] = useState("");
  const [period, setPeriod] = useState<Period>("all");
  const [since, setSince] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState("");
  const q = useDebounce(search.trim(), 300);
  const [openId, setOpenId] = useState<string | null>(null);
  const stores = useQuery({ queryKey: ["admin", "stores"], queryFn: listAdminStores, staleTime: 60_000 });
  const filters = { status: filter === "all" ? undefined : filter, store_id: storeId || undefined, since, q: q || undefined };
  const orders = useInfiniteQuery({
    queryKey: [...KEY, filters],
    queryFn: ({ pageParam }) => listAdminOrders({ ...filters, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: nextOrdersPage,
    refetchInterval: 30_000,
  });
  // A new filter starts with every row closed.
  useEffect(() => setOpenId(null), [filter, storeId, since, q]);

  const filtered = filter !== "all" || !!storeId || period !== "all" || !!search.trim();
  const resetFilters = () => {
    setFilter("all");
    setStoreId("");
    setPeriod("all");
    setSince(undefined);
    setSearch("");
  };

  const done = () => {
    onError(null);
    void queryClient.invalidateQueries({ queryKey: KEY });
  };
  const failed = (fallbackKey: TKey) => (err: unknown) => {
    onError(requestError(err, fallbackKey));
    void queryClient.invalidateQueries({ queryKey: KEY });
  };

  const advance = useMutation({
    mutationFn: (o: AdminOrder) => {
      const next = NEXT_ORDER_ACTION[o.status as OrderStatus];
      return next ? setAdminOrderStatus(o.id, next.to) : Promise.reject(new Error(t("dokon.order.finished")));
    },
    onSuccess: done,
    onError: failed("dokon.order.status_failed"),
  });
  const cancel = useMutation({
    mutationFn: ({ order, reason }: { order: AdminOrder; reason: string }) => setAdminOrderStatus(order.id, "cancelled", reason),
    onSuccess: done,
    onError: failed("dokon.order.cancel_failed"),
  });
  const busyId = advance.isPending ? advance.variables?.id : cancel.isPending ? cancel.variables?.order.id : undefined;
  const list = orders.data?.pages.flat() ?? [];
  const filterCount = Number(filter !== "all") + Number(!!storeId) + Number(period !== "all");

  return (
    <section className="space-y-3" aria-label={t("dokon.order.title")}>
      {stores.isError && <PanelState retry={() => void stores.refetch()} />}
      <Panel className="space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <IconBubble tone="orange" className="h-10 w-10 rounded-2xl"><ReceiptText size={18} aria-hidden="true" /></IconBubble>
          <h2 className="text-lg font-extrabold text-ink">{orders.data ? t("dokon.order.title_count", { n: `${list.length}${orders.hasNextPage ? "+" : ""}` }) : t("dokon.order.title")}</h2>
          <button type="button" className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-card-soft px-3 text-xs font-semibold sm:hidden"
            aria-expanded={showFilters} aria-controls="order-filters" onClick={() => setShowFilters(!showFilters)}>
            <SlidersHorizontal size={15} aria-hidden />{t("workbench.filters")}{filterCount ? ` · ${filterCount}` : ""}
          </button>
          <div className="flex w-full flex-col-reverse items-stretch gap-2 sm:ml-auto sm:w-auto sm:flex-row sm:items-center">
            {filtered && (
              <button type="button" onClick={resetFilters} className={`h-8 shrink-0 whitespace-nowrap rounded-full px-2 text-xs font-semibold text-accent hover:underline ${FIELD}`}>
                {t("dokon.admin.orders.reset")}
              </button>
            )}
            <div className="relative min-w-0 sm:w-72 sm:flex-none">
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("dokon.admin.orders.search")}
                aria-label={t("dokon.admin.orders.search")}
                className={`h-11 w-full rounded-xl border border-line bg-card-soft pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted ${FIELD}`}
              />
            </div>
          </div>
        </div>

        <div id="order-filters" className={cn("flex-col gap-4 border-t border-line pt-4 sm:flex xl:flex-row xl:flex-wrap xl:items-end xl:justify-between", showFilters ? "flex" : "hidden")}>
          <div className="min-w-0 space-y-1.5">
            <span aria-hidden="true" className={`block ${CAPTION}`}>{t("dokon.admin.orders.filter_status")}</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("dokon.order.by_status")}>
              {FILTERS.map((f) => (
                <FilterChip
                  key={f.value}
                  pressed={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  icon={f.value === "all" ? undefined : <span className={cn("h-2 w-2 rounded-full", ORDER_STATUS_DOTS[f.value])} />}
                >
                  {t(f.labelKey)}
                </FilterChip>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-x-5 gap-y-4">
            <div className="space-y-1.5">
              <label htmlFor="admin-orders-store" className={`block ${CAPTION}`}>{t("dokon.admin.orders.filter_store")}</label>
              <div className="relative">
                <select
                  id="admin-orders-store"
                  value={storeId}
                  onChange={(e) => setStoreId(e.target.value)}
                  className={cn(
                    "h-11 w-56 max-w-full sm:h-9 appearance-none truncate rounded-full border pl-3 pr-8 text-xs font-semibold transition-colors",
                    storeId ? "border-ink bg-ink text-card" : "border-line bg-card-soft text-ink hover:border-ink/30",
                    FIELD,
                  )}
                >
                  <option value="">{t("dokon.admin.orders.all_stores")}</option>
                  {(stores.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <ChevronDown size={14} aria-hidden="true" className={cn("pointer-events-none absolute right-3 top-1/2 -translate-y-1/2", storeId ? "text-card" : "text-ink-muted")} />
              </div>
            </div>
            <div className="space-y-1.5">
              <span aria-hidden="true" className={`block ${CAPTION}`}>{t("dokon.admin.orders.period")}</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("dokon.admin.orders.period")}>
                {PERIODS.map((p) => (
                  <FilterChip key={p.value} pressed={period === p.value} onClick={() => { setPeriod(p.value); setSince(periodStart(p.value)); }}>
                    {t(p.labelKey)}
                  </FilterChip>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Panel>

      {orders.isLoading ? (
        <TableSkeleton />
      ) : orders.isError ? (
        <Panel className="flex flex-col items-center gap-3 px-4 py-10 text-center">
          <p className="text-sm font-semibold text-bad">{errorMessage(orders.error, t("dokon.order.load_failed"))}</p>
          <Button size="sm" variant="soft" onClick={() => void orders.refetch()}>{t("common.qayta_urinish")}</Button>
        </Panel>
      ) : list.length === 0 ? (
        <Panel className="flex flex-col items-center gap-2 px-4 py-12 text-center">
          <span aria-hidden="true" className="mb-1 flex h-12 w-12 items-center justify-center rounded-2xl bg-card-soft text-ink-muted">
            {filtered ? <Search size={20} /> : <ReceiptText size={20} />}
          </span>
          <p className="text-base font-bold text-ink">{t("dokon.order.not_found")}</p>
          <p className="max-w-sm text-sm text-ink-muted">{t(filtered ? "dokon.admin.orders.empty_filtered" : "dokon.admin.orders.empty_none")}</p>
          {filtered && <Button size="sm" variant="soft" className="mt-2" onClick={resetFilters}>{t("dokon.admin.orders.reset")}</Button>}
        </Panel>
      ) : (
        <Panel className="overflow-hidden p-0" role="table" aria-label={t("dokon.order.title")}>
          <div role="rowgroup" className="hidden md:block">
            <div role="row" className={`${GRID} ${PAD} border-b border-line bg-card-soft/40 py-2.5 ${CAPTION}`}>
              {COLUMNS.map((c) => (
                <span key={c.key} role="columnheader" className={cn(SHOW[c.show], c.end && "text-right")}>{t(c.key)}</span>
              ))}
              <span aria-hidden="true" />
            </div>
          </div>
          <div role="rowgroup">
            {list.map((o) => {
              const open = openId === o.id;
              const [day, time] = formatWhen(o.created_at).split(" ");
              return (
                <div key={o.id} role="row" className={cn("relative border-b border-line last:border-b-0", open && "bg-card-soft/30")}>
                  {open && <span aria-hidden="true" className="absolute inset-y-0 left-0 z-10 w-[3px] bg-accent" />}
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? null : o.id)}
                    className={cn(
                      GRID, PAD,
                      "group w-full py-3 text-left text-sm transition-colors hover:bg-ink/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5B84F5]/70",
                      open && "bg-ink/[0.04]",
                    )}
                  >
                    <span role="cell" className="col-start-1 row-start-1 font-mono text-xs font-bold tracking-wide text-ink md:col-start-auto md:row-start-auto">
                      <span className="text-ink-muted">#</span>{o.id.slice(0, 8).toUpperCase()}
                    </span>
                    <span role="cell" className="col-start-1 row-start-2 truncate font-semibold text-ink md:col-start-auto md:row-start-auto">{o.store_name ?? o.dealer_name}</span>
                    <span role="cell" className={`${SHOW.lg} truncate tabular-nums text-ink-muted`}>{o.phone ?? "—"}</span>
                    <span role="cell" className={`${SHOW.md} whitespace-nowrap tabular-nums`}>
                      <span className="text-ink">{day}</span> <span className="text-xs text-ink-muted">{time}</span>
                    </span>
                    <span role="cell" className={`${SHOW.lg} text-right tabular-nums text-ink-muted`}>{o.lines.length}</span>
                    <span role="cell" className="col-start-2 row-start-2 whitespace-nowrap text-right font-bold tabular-nums text-ink md:col-start-auto md:row-start-auto">
                      <span className="md:hidden">{formatUZSCompact(o.total_uzs)}</span>
                      <span className="hidden md:inline">{formatUZS(o.total_uzs)}</span>
                    </span>
                    <span role="cell" className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto md:justify-self-start">
                      <StatusBadge status={o.status} />
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "col-start-3 row-span-2 row-start-1 flex h-6 w-6 items-center justify-center justify-self-end rounded-full text-ink-muted transition-[transform,background-color,color] duration-200 group-hover:bg-ink/10 group-hover:text-ink md:col-start-auto md:row-span-1 md:row-start-auto",
                        open && "rotate-180 bg-ink/10 text-ink",
                      )}
                    >
                      <ChevronDown size={16} />
                    </span>
                  </button>
                  {open && (
                    <Details order={o} busy={busyId === o.id} onAdvance={(x) => advance.mutate(x)} onCancel={(x, reason) => cancel.mutate({ order: x, reason })} />
                  )}
                </div>
              );
            })}
          </div>
          {orders.hasNextPage && (
            <div className="border-t border-line p-3">
              <Button variant="soft" className="w-full" loading={orders.isFetchingNextPage} onClick={() => void orders.fetchNextPage()}>
                {t("dokon.admin.orders.more")}
              </Button>
            </div>
          )}
        </Panel>
      )}
    </section>
  );
}
