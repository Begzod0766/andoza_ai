import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Activity, ClipboardCheck, Package, ReceiptText, RefreshCw, Store, BarChart3, Calculator, TrendingUp } from "lucide-react";
import { pendingTotal } from "./admin/queue";
import { PanelState } from "./admin/PanelState";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TKey } from "@/i18n";
import { getPendingQueue, listAdminOrders, type AdminStore } from "@/lib/api";
import { cn } from "@/lib/utils";
import { CatalogOverview } from "./admin/CatalogOverview";
import { StoreProfile } from "./admin/StoreProfile";
import { ModerationQueue } from "./admin/ModerationQueue";
import { AdminOrders } from "./admin/AdminOrders";
import { ProductsTab } from "./admin/ProductsTab";
import { NormsTab } from "./admin/NormsTab";
import { WaitlistTab } from "./admin/WaitlistTab";
import { ConversionTab } from "./admin/ConversionTab";
import { type FormError, formErrorText } from "@/lib/formError";

type Tab = "orders" | "products" | "stores" | "moderation" | "norms" | "navbat" | "conversion";
const TABS: Array<{ id: Tab; labelKey: TKey }> = [
  { id: "orders", labelKey: "dokon.admin.tabs.orders" },
  { id: "products", labelKey: "dokon.admin.tabs.products" },
  { id: "stores", labelKey: "dokon.admin.tabs.stores" },
  { id: "moderation", labelKey: "dokon.admin.tabs.moderation" },
  { id: "norms", labelKey: "dokon.admin.tabs.norms" },
  { id: "navbat", labelKey: "dokon.admin.tabs.navbat" },
  { id: "conversion", labelKey: "conversion.tab" },
];
const icons = { orders: ReceiptText, products: Package, stores: Store, moderation: ClipboardCheck, norms: Calculator, navbat: BarChart3, conversion: TrendingUp };
const isTab = (v: string | null): v is Tab => TABS.some((t) => t.id === v);

export default function AdminCatalogPanel() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  async function refresh() {
    setRefreshing(true);
    try {
      await client.refetchQueries({
        type: "active",
        predicate: ({ queryKey }) => ["admin", "admin-norms", "admin-norms-log", "wallpapers"].includes(String(queryKey[0])),
      });
    } finally {
      setRefreshing(false);
    }
  }
  const [error, setError] = useState<FormError>(null);
  const [selectedStore, setSelectedStore] = useState<AdminStore | null>(null);
  const [params, setParams] = useSearchParams();
  const queue = useQuery({ queryKey: ["admin", "moderation"], queryFn: getPendingQueue, staleTime: 15_000, refetchInterval: 60_000 });
  const accepted = useQuery({
    queryKey: ["admin", "orders", "accepted-count"],
    queryFn: () => listAdminOrders({ status: "accepted", perPage: 100 }),
    refetchInterval: 30_000,
  });

  const pendingCount = pendingTotal(queue.data);
  const acceptedCount = accepted.data?.length ?? 0;
  const badges: Partial<Record<Tab, string>> = {
    orders: acceptedCount ? (acceptedCount >= 100 ? "99+" : String(acceptedCount)) : undefined,
    moderation: pendingCount ? String(pendingCount) : undefined,
  };

  const asked = params.get("tab");
  // Pick the starting section once. A refreshed count must never navigate away from an edit.
  const [initial, setInitial] = useState<Tab | null>(null);
  const fallback = pendingCount > 0 ? "moderation" : "orders";
  useEffect(() => {
    if (!queue.isPending && !initial) setInitial(fallback);
  }, [fallback, initial, queue.isPending]);
  const tab = isTab(asked) ? asked : initial ?? (queue.isPending ? null : fallback);
  useEffect(() => {
    setError(null);
    if (tab !== "stores") setSelectedStore(null);
  }, [tab]);
  const choose = (next: Tab) => {
    if (next === tab) {
      if (next === "stores") setSelectedStore(null);
      return;
    }
    setParams((p) => { const n = new URLSearchParams(p); n.set("tab", next); return n; });
  };

  // The request log moved to its own page (/admin/sorovlar); old ?tab=requests links follow it.
  if (asked === "requests") return <Navigate to="/admin/sorovlar" replace />;

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 px-3 py-4 text-ink sm:p-5 lg:p-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link to="/projects" aria-label={t("layout.uy")} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-card hover:bg-card-soft lg:hidden">
            <ArrowLeft size={18} aria-hidden />
          </Link>
          <h1 className="text-xl font-extrabold tracking-tight text-on-app sm:text-2xl">{t("workbench.title")}</h1>
        </div>
        <div className="flex w-full items-center gap-1.5 sm:w-auto">
          <Link to="/admin/sorovlar" className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-1.5 text-center text-xs font-bold hover:bg-card-soft sm:flex-auto sm:px-3 sm:text-sm">
            <Activity size={16} aria-hidden className="hidden shrink-0 min-[380px]:block" />{t("layout.sorovlar_jurnali")}
          </Link>
          <Link to="/dokon" className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-1.5 text-center text-xs font-bold hover:bg-card-soft sm:flex-auto sm:px-3 sm:text-sm">
            <Store size={16} aria-hidden className="hidden shrink-0 min-[380px]:block" />{t("workbench.shop")}
          </Link>
          <button type="button" title={t("workbench.refresh")} aria-label={t("workbench.refresh")} disabled={refreshing}
            onClick={() => void refresh()} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-card hover:bg-card-soft">
            <RefreshCw size={17} aria-hidden className={refreshing ? "animate-spin" : ""} />
          </button>
        </div>
      </header>

      <div role="tablist" aria-label={t("dokon.admin.tabs.label")} className="grid grid-cols-2 gap-1 rounded-2xl border border-line bg-card p-1.5 min-[375px]:grid-cols-3 xl:grid-cols-7">
        {TABS.map((item, i) => {
          const Icon = icons[item.id];
          const selected = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={"admin-tab-" + item.id}
              aria-controls="admin-content"
              aria-selected={selected}
              tabIndex={selected || (!tab && i === 0) ? 0 : -1}
              onKeyDown={event => {
                const index = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: TABS.length - 1 }[event.key];
                if (index == null || typeof index !== "number") return;
                event.preventDefault();
                const next = TABS[(index + TABS.length) % TABS.length].id;
                choose(next);
                document.getElementById("admin-tab-" + next)?.focus();
              }}
              onClick={() => choose(item.id)}
              className={cn(
                "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-1 py-2 text-xs font-semibold transition-colors [overflow-wrap:anywhere] sm:text-sm",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B84F5]/70",
                item.id === "conversion" && "col-span-full xl:col-span-1",
                selected ? "bg-[#3156ce] text-white shadow-sm" : "text-ink-muted hover:bg-ink/10 hover:text-ink",
              )}
            >
              <Icon aria-hidden size={16} className="hidden shrink-0 sm:block" />
              <span>{t(item.labelKey)}</span>
              {badges[item.id] && (
                <span title={item.id === "orders" ? t("workbench.accepted") : undefined} className={cn("rounded-full px-1.5 text-[11px] font-bold", selected ? "bg-white/20" : "bg-warn/15 text-ink")}>
                  {badges[item.id]}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {(queue.isError || accepted.isError) && (
        <PanelState message={t("workbench.countError")} retry={() => void refresh()} />
      )}
      {error && (
        <div role="alert" className="sticky top-2 z-20 rounded-lg bg-card border border-bad/40 text-bad text-sm px-3 py-2">
          {formErrorText(t, error)}
        </div>
      )}

      <div role="tabpanel" id="admin-content" aria-labelledby={tab ? "admin-tab-" + tab : undefined} tabIndex={0}>
        {!tab && <PanelState />}
        {tab === "orders" && <AdminOrders onError={setError} />}
        {tab === "products" && <ProductsTab onError={setError} />}
        {tab === "stores" && (selectedStore ? (
          <StoreProfile
            store={selectedStore}
            onBack={() => setSelectedStore(null)}
            onError={setError}
            onDeleted={() => setSelectedStore(null)}
            onUpdated={setSelectedStore}
          />
        ) : (
          <CatalogOverview onError={setError} onSelectStore={setSelectedStore} />
        ))}
        {tab === "moderation" && <ModerationQueue onError={setError} />}
        {tab === "norms" && <NormsTab onError={setError} />}
        {tab === "navbat" && <WaitlistTab />}
        {tab === "conversion" && <ConversionTab test={params.get("test") === "1"} />}
      </div>
    </div>
  );
}
