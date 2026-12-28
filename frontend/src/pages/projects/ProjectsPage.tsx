import { Dialog } from "@/components/ui/Dialog";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search, LayoutDashboard, Plus, X } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getApartments, createApartment, deleteApartment } from "@/lib/api";
import type { Apartment, CreateApartmentData } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { IconBubble, Panel, Tile } from "@/components/ui/Panel";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { intlLocale } from "@/i18n";

// ─── Stage Hero Card ──────────────────────────────────────────────────────────

const STAGES = [
  "projects.bosqichlar.korobka", "projects.bosqichlar.suvoq", "projects.bosqichlar.shpaklovka", "projects.bosqichlar.boyoq_oboy",
  "projects.bosqichlar.pol", "projects.bosqichlar.elektr_santexnika", "projects.bosqichlar.mebel", "projects.bosqichlar.tayyor",
] as const;

function HeroCard({ apartment, open }: { apartment?: Apartment; open: () => void }) {
  const { t } = useTranslation();
  const [activeStage, setActiveStage] = useState(0);

  const firstRoom = apartment?.rooms?.[0];

  return (
    <>
    {/* Desktop: the picture fills the card, the greeting, the stage and the play button sit on it. */}
    <div className="relative hidden h-full min-h-[300px] overflow-hidden rounded-3xl bg-neutral-800 lg:block">
      {firstRoom?.thumbnail_url ? (
        <img src={firstRoom.thumbnail_url} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-neutral-700 to-neutral-900">
          <svg width="220" height="165" viewBox="0 0 160 120" fill="none" aria-hidden="true" opacity="0.55">
            <polygon points="80,10 150,50 150,110 80,110 10,110 10,50" fill="#C9CFDD" stroke="#A0AAC0" strokeWidth="1.5"/>
            <polygon points="80,10 150,50 80,50" fill="#D8DEE9" stroke="#A0AAC0" strokeWidth="1.5"/>
            <polygon points="80,10 10,50 80,50" fill="#BFC8D9" stroke="#A0AAC0" strokeWidth="1.5"/>
          </svg>
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/80" aria-hidden="true" />

      <div className="absolute inset-x-7 bottom-6 flex items-end justify-between gap-6 text-white">
        <div className="min-w-0">
          {apartment && (
            <p className="mb-1 truncate text-sm text-white/70">
              {apartment.name}{firstRoom ? ` · ${firstRoom.name}` : ""}
            </p>
          )}
          <p className="text-xs font-semibold text-white/70">{t("projects.bosqich_n", { n: activeStage + 1, total: STAGES.length })}</p>
          <p className="text-2xl font-bold">{t(STAGES[activeStage])}</p>
          <div className="mt-1 flex items-center gap-1">
            {STAGES.map((name, i) => (
              <button
                key={name}
                type="button"
                aria-label={t("projects.bosqich_nomi", { n: i + 1, name: t(name) })}
                onClick={() => setActiveStage(i)}
                aria-pressed={i === activeStage}
                className={`h-8 w-6 rounded-full bg-clip-content py-3 transition-colors ${i === activeStage ? "bg-white" : "bg-white/40 hover:bg-white/70"}`}
              />
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={open}
          aria-label={firstRoom ? t("projects.loyihani_ochish") : t("projects.yangi_loyiha_boshlash")}
          className="flex h-14 flex-shrink-0 items-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-[#2F55D4] shadow-[0_14px_30px_-10px_rgba(0,0,0,0.5)] transition-transform hover:scale-105 active:scale-95"
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M6 4l8 5-8 5V4z" fill="currentColor"/></svg>
          {firstRoom ? t("projects.ochish") : t("projects.boshlash")}
        </button>
      </div>
    </div>

    {/* Phone: the card as it was. */}
    <Panel className="mb-5 rounded-2xl p-4 lg:hidden">
      {/* 3D room placeholder */}
      <div className="rounded-2xl bg-neutral-100 h-40 flex items-center justify-center mb-1 overflow-hidden relative">
        {apartment ? (
          <>
            {firstRoom?.thumbnail_url ? (
              <img
                src={firstRoom.thumbnail_url}
                alt=""
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <svg width="160" height="120" viewBox="0 0 160 120" fill="none">
                  <polygon points="80,10 150,50 150,110 80,110 10,110 10,50" fill="#C9CFDD" stroke="#A0AAC0" strokeWidth="1.5"/>
                  <polygon points="80,10 150,50 80,50" fill="#D8DEE9" stroke="#A0AAC0" strokeWidth="1.5"/>
                  <polygon points="80,10 10,50 80,50" fill="#BFC8D9" stroke="#A0AAC0" strokeWidth="1.5"/>
                  <rect x="65" y="80" width="30" height="30" fill="#A0B4D6" rx="2"/>
                  <rect x="30" y="65" width="22" height="18" fill="#B8C8E8" rx="2"/>
                  <rect x="108" y="65" width="22" height="18" fill="#B8C8E8" rx="2"/>
                </svg>
              </div>
            )}
            <div className="absolute bottom-0 left-0 right-0 rounded-b-2xl px-3 py-2.5 flex items-center justify-between bg-neutral-900/70 backdrop-blur-sm">
              <div className="min-w-0 pr-2">
                <p className="truncate text-white text-base font-bold leading-tight">{apartment.name}</p>
                <p className="truncate text-[12px] mt-0.5 text-white/90">
                  {apartment.rooms?.[0]
                    ? `${apartment.rooms[0].name}`
                    : t("projects.xona_yoq")}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-white/90 text-[11px]">{t("projects.yaratilgan")}</p>
                <p className="text-white text-[11px] font-semibold">
                  {new Date(apartment.created_at).toLocaleDateString(intlLocale())}
                </p>
              </div>
            </div>
          </>
        ) : (
          <svg width="160" height="120" viewBox="0 0 160 120" fill="none">
            <polygon points="80,10 150,50 150,110 80,110 10,110 10,50" fill="#C9CFDD" stroke="#A0AAC0" strokeWidth="1.5"/>
            <polygon points="80,10 150,50 80,50" fill="#D8DEE9" stroke="#A0AAC0" strokeWidth="1.5"/>
            <polygon points="80,10 10,50 80,50" fill="#BFC8D9" stroke="#A0AAC0" strokeWidth="1.5"/>
          </svg>
        )}
      </div>

      <div className="flex w-full">
        {STAGES.map((name, i) => (
          <button key={name} type="button" aria-pressed={activeStage === i}
            aria-label={t("projects.bosqich_nomi", { n: i + 1, name: t(name) })}
            onClick={() => setActiveStage(i)}
            className="flex h-11 min-w-0 flex-1 items-center px-0.5">
            <span className={`h-1.5 w-full rounded-full ${i === activeStage ? "bg-brand" : "bg-ink/20"}`} />
          </button>
        ))}
      </div>

      {/* Stage info + play button */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[12px] text-ink-muted font-semibold">
            {t("projects.bosqich_n", { n: activeStage + 1, total: STAGES.length })}
          </p>
          <p className="text-base font-bold text-ink mt-0.5">
            {t(STAGES[activeStage])}
          </p>
        </div>
        <button
          onClick={open}
          aria-label={firstRoom ? t("projects.loyihani_ochish") : t("projects.yangi_loyiha_boshlash")}
          className="w-11 h-11 rounded-full bg-gradient-to-br from-[#5B84F5] to-[#2F55D4] flex items-center justify-center flex-shrink-0 shadow-glow transition-transform active:scale-95"
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <path d="M6 4l8 5-8 5V4z" fill="white"/>
          </svg>
        </button>
      </div>
    </Panel>
    </>
  );
}

// ─── Desktop bento: the cards under the hero ──────────────────────────────────

function BentoCard({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <Panel className={`relative hidden min-h-0 flex-col overflow-hidden p-6 lg:flex lg:gap-2 lg:p-5 ${className}`}>{children}</Panel>;
}

/** How much there is: projects, rooms, and where the latest one stands. */
function OverviewCard({ apartments }: { apartments: Apartment[] }) {
  const { t } = useTranslation();
  const rooms = apartments.reduce((n, a) => n + (a.rooms?.length ?? 0), 0);
  return (
    <BentoCard>
      <p className="text-sm font-semibold text-ink-muted">{t("projects.umumiy_korinish")}</p>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <Tile className="p-4">
          <p className="text-4xl font-extrabold tabular-nums text-ink">{apartments.length}</p>
          <p className="text-xs font-medium text-ink-muted">{t("projects.loyiha_soni", { count: apartments.length })}</p>
        </Tile>
        <Tile className="p-4">
          <p className="text-4xl font-extrabold tabular-nums text-ink">{rooms}</p>
          <p className="text-xs font-medium text-ink-muted">{t("projects.xona_soni", { count: rooms })}</p>
        </Tile>
      </div>
      <p className="mt-auto pt-4 text-xs text-ink-muted">
        {apartments[0] ? t("projects.oxirgisi", { date: new Date(apartments[0].created_at).toLocaleDateString(intlLocale()) }) : ""}
      </p>
    </BentoCard>
  );
}

function LinkCard({
  title, text, action, to, tone, icon,
}: { title: string; text: string; action: string; to: string; tone: "orange" | "violet"; icon: React.ReactNode }) {
  const navigate = useNavigate();
  const glow = tone === "orange" ? "bg-orange/25" : "bg-violet-500/25";
  return (
    <BentoCard>
      {/* A soft colour in the corner, so the card has a face and is not a white slab with a button. */}
      <span aria-hidden="true" className={`pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full blur-3xl ${glow}`} />
      <IconBubble tone={tone}>{icon}</IconBubble>
      <p className="text-[19px] font-extrabold text-ink">{title}</p>
      <p className="max-w-sm text-sm leading-snug text-ink-muted">{text}</p>
      <Button
        variant={tone === "orange" ? "accent" : "primary"}
        onClick={() => navigate(to)}
        className="mt-auto max-w-full self-start"
        rightIcon={<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
      >
        {action}
      </Button>
    </BentoCard>
  );
}

// ─── Project Card ─────────────────────────────────────────────────────────────

function ProjectCard({ apt, open }: { apt: Apartment; open: () => void }) {
  const { t } = useTranslation();
  const firstRoom = apt.rooms?.[0];
  const confirm = useConfirm();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // The whole project and its rooms, as the mobile app's card ⋮ does. Without it a project whose
  // rooms were all deleted stayed in the list with 0 rooms (prod QA 2026-12-03).
  const remove = useMutation({
    mutationFn: () => deleteApartment(apt.id),
    onSuccess: () => {
      // Drop the card now; the refetch below only confirms it. Waiting for it left the card on
      // screen 1-2 s after the "deleted" toast on a phone (prod QA 2026-12-03).
      queryClient.setQueriesData<Apartment[]>({ queryKey: ["apartments"] }, (old) => old?.filter((a) => a.id !== apt.id));
      void queryClient.invalidateQueries({ queryKey: ["apartments"] });
      toast({ variant: "success", title: t("projects.ochirildi") });
    },
    onError: (err) => {
      toast({ variant: "error", title: t("projects.ochirilmadi"), description: err instanceof Error ? err.message : undefined });
    },
  });
  const askRemove = async () => {
    const rooms = apt.rooms?.length ?? 0;
    const ok = await confirm({
      title: t("projects.ochirish_tasdiq"),
      description: t("projects.loyiha_ochirish_izoh", { name: apt.name, count: rooms }),
      destructive: true,
    });
    if (ok) remove.mutate();
  };

  return (
    <Tile className={`flex items-center gap-1.5 p-2 pr-1 sm:gap-3 transition-colors hover:bg-ink/5 ${remove.isPending ? "pointer-events-none opacity-50" : ""}`}>
      <div className="flex h-11 w-11 sm:h-14 sm:w-14 flex-shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-card">
        {firstRoom?.thumbnail_url ? (
          <img src={firstRoom.thumbnail_url} loading="lazy" decoding="async" alt="" className="h-full w-full object-cover" />
        ) : (
          <svg width="32" height="32" viewBox="0 0 36 36" fill="none" aria-hidden="true">
            <polygon points="18,4 32,12 32,30 18,30 4,30 4,12" fill="#C9CFDD"/>
            <polygon points="18,4 32,12 18,12" fill="#D8DEE9"/>
            <polygon points="18,4 4,12 18,12" fill="#BFC8D9"/>
            <rect x="14" y="20" width="8" height="10" fill="#A0B4D6" rx="1"/>
          </svg>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p title={apt.name} className="truncate text-[15px] font-bold text-ink">{apt.name}</p>
        <p className="mt-0.5 text-[12px] text-ink-muted">
          {new Date(apt.created_at).toLocaleDateString(intlLocale())}
          {apt.rooms && apt.rooms.length > 0 && ` · ${t("projects.xona_n", { count: apt.rooms.length })}`}
        </p>
      </div>
      <Button variant="primary" size="sm" onClick={open} title={apt.name}
        className="min-h-11 min-w-11 flex-shrink-0 px-3 shadow-none">
        <span className="max-[359px]:sr-only lg:max-xl:sr-only">{t("projects.ochish")}</span>
        <span aria-hidden="true" className="hidden text-lg max-[359px]:inline lg:max-xl:inline">→</span>
      </Button>
      <ActionMenu
        label={t("projects.amallar")}
        triggerClassName="flex h-11 w-11 items-center justify-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink"
        trigger={
          <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
            <circle cx="9" cy="3.5" r="1.6" /><circle cx="9" cy="9" r="1.6" /><circle cx="9" cy="14.5" r="1.6" />
          </svg>
        }
        actions={[{ label: t("projects.loyihani_ochirish"), onSelect: () => { void askRemove(); }, destructive: true }]}
      />
    </Tile>
  );
}

// ─── Empty state ──────────────────────────────────────────────────────────

/**
 * Shown when the projects could not be loaded at all.
 *
 * Deliberately not the empty state: "Hali loyiha yo'q" is a statement about
 * the account, and showing it when the server is unreachable tells a user
 * their work is gone. Nothing has been lost — the list simply never arrived —
 * and the only useful thing to offer is another go.
 */
function ProjectsUnavailable({ onRetry, retrying }: {
  onRetry: () => void;
  retrying: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="rounded-[18px] border border-amber-200 bg-amber-50 p-5 text-center">
      <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center mx-auto mb-3">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#B45309"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 9v4M12 17h.01" />
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
        </svg>
      </div>
      <p className="text-[15px] font-bold text-amber-900">{t("projects.yuklanmadi")}</p>
      <p className="text-[13px] text-amber-800 mt-1">
        {t("projects.yuklanmadi_izoh")}
      </p>
      <Button variant="accent" className="mt-4" onClick={onRetry} disabled={retrying}>
        {retrying ? t("projects.urinilmoqda") : t("common.qayta_urinish")}
      </Button>
    </div>
  );
}

function EmptyProjects({ onCreateClick }: { onCreateClick: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center rounded-3xl border-2 border-dashed border-line bg-card-soft p-8 text-center">
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-card">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="#9CA3AF" strokeWidth="1.5">
          <path d="M22 19.5H6a2 2 0 01-2-2V8a2 2 0 012-2h4l2 3h10a2 2 0 012 2v8.5a2 2 0 01-2 2z"/>
        </svg>
      </div>
      <p className="mb-4 text-[14px] text-ink-muted">
        {t("projects.hali_loyiha_yoq")}
      </p>
      <Button variant="accent" onClick={onCreateClick}>{t("projects.yangi_loyiha_plus")}</Button>
    </div>
  );
}

// ─── Create Project Dialog ────────────────────────────────────────────────

function CreateProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const createMutation = useMutation({
    mutationFn: async (data: CreateApartmentData) => {
      return createApartment(data);
    },
    onSuccess: (apartment) => {
      queryClient.invalidateQueries({ queryKey: ["apartments"] });
      onOpenChange(false);
      setName("");
      setAddress("");
      // Hand the new project to the wizard so its first room lands in it —
      // without the id the wizard made a second "Mening xonadonim" project.
      navigate(`/wizard?apartmentId=${apartment.id}`);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    createMutation.mutate({ name: name.trim(), address: address.trim() || undefined });
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end z-50">
      <div className="w-full bg-card text-ink border-t border-line shadow-panel rounded-t-[24px] p-6 animate-in slide-in-from-bottom-5">
        <h2 className="text-[20px] font-bold text-ink mb-6">{t("projects.yangi_loyiha")}</h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-[14px] font-semibold text-ink mb-2">
              {t("projects.loyiha_nomi")}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("projects.nom_placeholder")}
              className="w-full px-4 py-3 rounded-lg border border-line bg-card-soft text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-brand/50"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-[14px] font-semibold text-ink mb-2">
              {t("projects.manzil")}
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t("projects.manzil_placeholder")}
              className="w-full px-4 py-3 rounded-lg border border-line bg-card-soft text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-brand/50"
            />
          </div>

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex-1 px-4 py-3 rounded-lg border border-line text-ink font-semibold hover:bg-card-soft transition-colors"
            >
              {t("common.bekor")}
            </button>
            <button
              type="submit"
              disabled={!name.trim() || createMutation.isPending}
              className="flex-1 px-4 py-3 rounded-lg bg-brand text-white font-semibold hover:bg-brand/90 disabled:opacity-50 transition-colors"
            >
              {createMutation.isPending ? t("projects.yaratilmoqda") : t("projects.yaratish")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}


// ─── Phone pages ──────────────────────────────────────────────────────────────

/** Projects a phone shows at once: a long list was a long scroll past the hero. */
const PROJECTS_PER_PAGE = 5;

/** ‹ 1 2 3 › under the phone's list; nothing with one page, nothing on a desktop. */
function ProjectsPager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const { t } = useTranslation();
  if (pages <= 1) return null;
  const first = Math.max(0, Math.min(page - 1, pages - 3));
  const go = (p: number) => {
    onPage(p);
    document.getElementById("project-list-heading")?.scrollIntoView?.({ block: "start" });
  };
  const btn = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-colors disabled:opacity-40";
  return (
    <nav aria-label={t("projects.sahifalar")} className="mt-4 flex items-center justify-center gap-1.5 lg:hidden">
      <button type="button" aria-label={t("projects.oldingi_sahifa")} disabled={page === 0} onClick={() => go(page - 1)} className={`${btn} bg-card text-ink`}>‹</button>
      {Array.from({ length: Math.min(3, pages) }, (_, i) => first + i).map(p => (
        <button
          key={p}
          type="button"
          aria-current={p === page ? "page" : undefined}
          onClick={() => go(p)}
          className={`${btn} ${p === page ? "bg-brand text-white" : "bg-card text-ink hover:bg-card-soft"}`}
        >
          {p + 1}
        </button>
      ))}
      <button type="button" aria-label={t("projects.keyingi_sahifa")} disabled={page === pages - 1} onClick={() => go(page + 1)} className={`${btn} bg-card text-ink`}>›</button>
    </nav>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ProjectsPage() {
  const { t } = useTranslation();
  const isAdmin = useAuthStore(s => s.user?.is_admin === true);
  const [search, setSearch] = useState("");
  const [showDeleted, setShowDeleted] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);

  const { data: apartments = [], isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["apartments", showDeleted],
    queryFn: async () => {
      try {
        return await getApartments(showDeleted);
      } catch (err) {
        if (err instanceof Error && err.message === "Unauthorized") return [];
        throw err;
      }
    },
    retry: false,
  });

  const navigate = useNavigate();
  const [pickerId, setPickerId] = useState<string | null>(null);
  const picker = apartments.find(a => a.id === pickerId);
  function openProject(apt?: Apartment) {
    if (!apt) return navigate("/wizard");
    if (!apt.rooms?.length) return navigate(`/wizard?apartmentId=${apt.id}`);
    if (apt.rooms.length === 1) return navigate(`/studio/${apt.rooms[0].id}/ichkarida`);
    setPickerId(apt.id);
  }

  const latest = apartments.find(a => a.rooms && a.rooms.length > 0) ?? apartments[0];

  // The phone's page of projects; back to a page that exists when the list shrinks or changes.
  const normalize = (s: string) => s.toLocaleLowerCase().replace(/['’‘`ʻʼ]/g, "");
  const needle = normalize(search.trim());
  const matches = needle ? apartments.filter(apt =>
    [apt.name, apt.address, ...(apt.rooms ?? []).map(room => room.name)]
      .some(value => value && normalize(value).includes(needle))
  ) : apartments;
  const pages = Math.max(1, Math.ceil(matches.length / PROJECTS_PER_PAGE));
  const [pageState, setPage] = useState(0);
  const page = Math.min(pageState, pages - 1);
  useEffect(() => { setPage(0); }, [showDeleted, search]);

  return (
    <div className="relative mx-auto max-w-[1920px] px-4 pb-5 pt-4 lg:px-5">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <img className="h-8 w-8 rounded-lg lg:hidden" alt="" src="/icon.svg" />
          <h1 className="text-lg font-extrabold tracking-tight text-on-app lg:text-2xl">andoza.ai</h1>
        </div>
        <div className="flex items-center gap-3">
          {isAdmin && (
            <Link to="/admin" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3 text-sm font-bold text-ink hover:bg-card-soft">
              <LayoutDashboard aria-hidden size={17} />{t("workbench.title")}
            </Link>
          )}
          <button type="button" onClick={() => setShowCreateDialog(true)}
            className="hidden min-h-11 items-center gap-2 rounded-xl bg-[#3156ce] px-4 text-sm font-bold text-white hover:brightness-110 lg:inline-flex">
            <Plus size={18} aria-hidden />{t("projects.yangi_loyiha")}
          </button>
        </div>
      </header>
      <div className="lg:grid lg:grid-cols-12 lg:grid-rows-[clamp(420px,calc(100dvh-334px),760px)_auto] lg:gap-4">
        <div className="lg:col-span-7 xl:col-span-8 lg:row-start-1 lg:min-h-0">
          {isLoading ? (
            <div className="mb-5 h-64 animate-pulse rounded-[22px] bg-gray-200 lg:mb-0 lg:h-full lg:rounded-3xl" />
          ) : isError ? null : (
            <div className="lg:h-full">
              <HeroCard apartment={latest} open={() => openProject(latest)} />
            </div>
          )}
        </div>

        <div className="lg:col-span-5 xl:col-span-4 lg:row-start-1 lg:flex lg:min-h-0 lg:flex-col lg:rounded-3xl lg:border lg:border-line lg:bg-card lg:p-5 lg:shadow-panel">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
            <h2 id="project-list-heading" className="scroll-mt-4 text-[17px] font-extrabold text-on-app lg:text-ink">
              {t("projects.mening_loyihalarim")}
              {pages > 1 && <span aria-live="polite" className="ml-2 text-xs font-medium tabular-nums lg:hidden">{page + 1} / {pages}</span>}
            </h2>
            {apartments.length > 0 && <span aria-live="polite" className="rounded-full bg-card px-3 py-1 text-sm font-semibold tabular-nums text-ink lg:bg-card-soft">
              {needle ? `${matches.length} / ` : ""}{apartments.length}
            </span>}
          </div>

          {(apartments.length > 0 || search) && (
            <div className="mb-1 flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card pl-3 text-ink focus-within:ring-2 focus-within:ring-accent lg:bg-card-soft">
              <Search size={17} aria-hidden className="shrink-0 text-ink-muted" />
              <input type="search" value={search} onChange={e => setSearch(e.target.value)}
                placeholder={t("workbench.findProject")} aria-label={t("workbench.findProject")}
                className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-muted [&::-webkit-search-cancel-button]:hidden" />
              {search && <button type="button" aria-label={t("workbench.clear")} onClick={() => setSearch("")} className="grid h-11 w-11 place-items-center">
                <X size={16} aria-hidden />
              </button>}
            </div>
          )}
          <label className="mb-1 flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-on-app lg:text-ink-muted">
            <input type="checkbox" checked={showDeleted} onChange={event => setShowDeleted(event.target.checked)}
              className="h-4 w-4 shrink-0 accent-[#3156ce]" />
            {t("workbench.deletedRooms")}
          </label>

          <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
            {isLoading ? (
              <div className="flex flex-col gap-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-20 bg-gray-200 rounded-[18px] animate-pulse" />
                ))}
              </div>
            ) : isError ? (
              // NOT the empty state. A request that failed used to fall
              // through to "Hali loyiha yo'q", which tells a user with a
              // server down that their work is gone.
              <ProjectsUnavailable onRetry={() => refetch()} retrying={isFetching} />
            ) : apartments.length === 0 ? (
              <EmptyProjects onCreateClick={() => setShowCreateDialog(true)} />
            ) : matches.length === 0 ? (
              <p role="status" className="p-6 text-center text-sm text-on-app lg:text-ink-muted">{t("workbench.empty")}</p>
            ) : (
              <>
                <div className="flex flex-col gap-3">
                  {/* A phone shows a page of them; the desktop column scrolls through all. */}
                  {matches.map((apt, i) => (
                    <div key={apt.id} data-project-card={apt.id} className={Math.floor(i / PROJECTS_PER_PAGE) === page ? "" : "hidden lg:block"}>
                      <ProjectCard apt={apt} open={() => openProject(apt)} />
                    </div>
                  ))}
                </div>
                <ProjectsPager page={page} pages={pages} onPage={setPage} />
              </>
            )}
          </div>
        </div>

        {/* Desktop only: the row of smaller cards under the hero and the list. */}
        <div className="hidden lg:col-span-4 lg:row-start-2 lg:grid lg:min-h-0 lg:grid-rows-1">
          {/* Not while loading or after a failed load: with no list, "0 loyiha" would say the account is empty. */}
          {isLoading || isError ? <BentoCard>{null}</BentoCard> : <OverviewCard apartments={apartments} />}
        </div>
        <div className="hidden lg:col-span-4 lg:row-start-2 lg:grid lg:min-h-0 lg:grid-rows-1">
          <LinkCard
            title={t("projects.dokon")} text={t("projects.dokon_matn")} action={t("projects.dokon_ochish")} to="/dokon" tone="orange"
            icon={<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>}
          />
        </div>
        <div className="hidden lg:col-span-4 lg:row-start-2 lg:grid lg:min-h-0 lg:grid-rows-1">
          <LinkCard
            title={t("ustalar.sarlavha")} text={t("ustalar.tavsif")} action={t("projects.ustalar_korish")} to="/ustalar" tone="violet"
            icon={<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>}
          />
        </div>
      </div>

      {picker && (
        <Dialog open onOpenChange={value => { if (!value) setPickerId(null); }}
          title={picker.name} description={t("projects.xona_n", { count: picker.rooms?.length ?? 0 })}
          className="[overflow-wrap:anywhere] [&_h2]:line-clamp-2 [&_button[aria-label]]:min-h-11 [&_button[aria-label]]:min-w-11">
          <div className="flex flex-col gap-2">
            {picker.rooms?.map((room, index) => (
              <button key={room.id} type="button" onClick={() => navigate(`/studio/${room.id}/ichkarida`)}
                className="flex min-h-14 items-center gap-3 rounded-2xl bg-card-soft p-2 text-left hover:bg-ink/10">
                {room.thumbnail_url
                  ? <img loading="lazy" alt="" src={room.thumbnail_url} className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                  : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-card text-sm font-semibold">{index + 1}</span>}
                <span className="min-w-0 flex-1 font-semibold">{room.name}</span>
                {room.floor_area != null && <span className="text-xs text-ink-muted">{room.floor_area.toLocaleString(intlLocale(), { maximumFractionDigits: 1 })} m²</span>}
                <span aria-hidden="true" className="pr-2 text-xl text-brand">›</span>
              </button>
            ))}
          </div>
        </Dialog>
      )}
      <CreateProjectDialog open={showCreateDialog} onOpenChange={setShowCreateDialog} />
    </div>
  );
}
