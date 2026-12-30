import { Dialog } from "@/components/ui/Dialog";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getApartments, createApartment, deleteApartment } from "@/lib/api";
import type { Apartment, CreateApartmentData } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { ArrowRight, ArrowUpRight, Box, FolderOpen, LayoutDashboard, Search, ShoppingBag, Users, X } from "lucide-react";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { useAuthStore } from "@/store/authStore";
import { intlLocale } from "@/i18n";
import { catalogRoomType, effectiveRoomType } from "@/lib/roomType";
import { visibleStages, type PhaseKey } from "@/lib/phases";
import "./ProjectsPage.css";

// ─── Stage Hero Card ──────────────────────────────────────────────────────────

function projectStartRoom(apt?: Apartment) {
  // Old cached responses have no first_room_id. An explicit null means
  // there are no active rooms, even if the deleted-room filter is on.
  if (apt?.first_room_id === null) return undefined;
  return apt?.rooms?.find(room => room.id === apt.first_room_id) ?? apt?.rooms?.[0];
}

function HeroCard({ apartment, open }: { apartment?: Apartment; open: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [stage, setStage] = useState<PhaseKey | "full">("full");

  const firstRoom = projectStartRoom(apartment);
  const stages = visibleStages(catalogRoomType(effectiveRoomType(firstRoom?.room_type, firstRoom?.name ?? "")));
  const selected = apartment?.rooms?.length === 1 ? stages.find(s => s.key === stage) : undefined;
  const openView = () => selected && firstRoom
    ? navigate(`/studio/${firstRoom.id}/ichkarida?phase=${selected.key}`)
    : open();

  return (
    <article className="projects-preview projects-panel">
      <div className="projects-image">
        {firstRoom?.thumbnail_url ? (
          <img src={firstRoom.thumbnail_url} alt="" />
        ) : <Box size={64} strokeWidth={1} aria-hidden="true" />}
      </div>
      <div className="projects-preview-info">
        <div className="min-w-0">
          {apartment && <h2 className="projects-preview-name" title={apartment.name}>{apartment.name}</h2>}
          <div className="projects-stage">
            {firstRoom && <span className="min-w-0 truncate">{firstRoom.name}</span>}
            {firstRoom && <span aria-hidden="true">·</span>}
            {firstRoom && <span>{firstRoom.floor_area != null ? firstRoom.floor_area.toLocaleString(intlLocale(), { maximumFractionDigits: 1 }) + ' m²' : t("projects.xona_n", { count: apartment?.rooms?.length ?? 0 })}</span>}
          </div>
        </div>
        <button type="button" onClick={openView}
          aria-label={firstRoom ? t("projects.loyihani_ochish") : t("projects.yangi_loyiha_boshlash")}
          className="projects-primary shrink-0">
          {firstRoom ? t("projects.ochish") : t("projects.boshlash")}
          <ArrowUpRight size={16} aria-hidden="true" />
        </button>
      </div>
      {firstRoom && apartment?.rooms?.length === 1 && (
        <label className="projects-steps">
          <span className="text-sm text-ink-muted">{t("projects.open_view")}</span>
          <select aria-label={t("projects.open_view")} className="h-11 min-w-0 max-w-[65%] rounded-lg border border-line bg-card px-2 text-sm text-ink"
            value={selected?.key ?? "full"} onChange={e => setStage(e.target.value as PhaseKey | "full")}>
            <option value="full">{t("studio.stage_view.full")}</option>
            {stages.map((s,i) => <option key={s.key} value={s.key}>{i + 1}. {t(s.labelKey)}</option>)}
          </select>
        </label>
      )}
    </article>
  );
}

function OverviewCard({ apartments }: { apartments: Apartment[] }) {
  const { t } = useTranslation();
  const rooms = apartments.reduce((n, a) => n + (a.rooms?.length ?? 0), 0);
  return (
    <section className="projects-overview">
      <p className="projects-secondary-label">{t("projects.umumiy_korinish")}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <p><strong>{apartments.length}</strong> <span>{t("projects.loyiha_soni", { count: apartments.length })}</span></p>
        <p><strong>{rooms}</strong> <span>{t("projects.xona_soni", { count: rooms })}</span></p>
      </div>
    </section>
  );
}

function ProjectShortcut({
  title, action, to, icon: Icon,
}: { title: string; action: string; to: string; icon: typeof ShoppingBag }) {
  const navigate = useNavigate();
  return (
    <button type="button" className="projects-shortcut" onClick={() => navigate(to)} aria-label={action}>
      <Icon size={19} strokeWidth={1.5} aria-hidden="true" />
      <span>{title}</span>
      <ArrowUpRight size={15} aria-hidden="true" />
    </button>
  );
}

// ─── Project Card ─────────────────────────────────────────────────────────────

function ProjectCard({ apt, open, chooseRoom }: { apt: Apartment; open: () => void; chooseRoom: () => void }) {
  const { t } = useTranslation();
  const firstRoom = projectStartRoom(apt);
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
    <div className={`projects-row ${remove.isPending ? "pointer-events-none opacity-50" : ""}`}>
      <button type="button" className="projects-row-open" onClick={open} title={apt.name}
        aria-label={`${t("projects.ochish")}: ${apt.name}`}>
        <span className="projects-thumb">
          {firstRoom?.thumbnail_url
            ? <img src={firstRoom.thumbnail_url} alt="" loading="lazy" decoding="async" />
            : <Box size={19} strokeWidth={1.5} aria-hidden="true" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="projects-row-name">{apt.name}</span>
          <span className="projects-row-meta">
            {new Date(apt.created_at).toLocaleDateString(intlLocale())}
            {apt.rooms && apt.rooms.length > 0 && ` · ${t("projects.xona_n", { count: apt.rooms.length })}`}
          </span>
        </span>
        <ArrowRight size={17} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <ActionMenu
        label={t("projects.amallar")}
        triggerClassName="projects-icon"
        trigger={
          <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
            <circle cx="9" cy="3.5" r="1.4" /><circle cx="9" cy="9" r="1.4" /><circle cx="9" cy="14.5" r="1.4" />
          </svg>
        }
        actions={[
          ...((apt.rooms?.length ?? 0) > 1 || (apt.rooms?.length && !firstRoom)
            ? [{ label: t("studio.three_d.xonalar"), onSelect: chooseRoom }] : []),
          { label: t("projects.loyihani_ochirish"), onSelect: () => { void askRemove(); }, destructive: true },
        ]}
      />
    </div>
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

function EmptyProjects({ filtered = false }: { filtered?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="projects-empty" role="status">
      {filtered ? <Search size={23} strokeWidth={1.5} aria-hidden="true" /> : <FolderOpen size={23} strokeWidth={1.5} aria-hidden="true" />}
      <p>{t(filtered ? "workbench.empty" : "projects.hali_loyiha_yoq")}</p>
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


const PROJECTS_PER_PAGE = 5;

function ProjectsPager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const { t } = useTranslation();
  if (pages <= 1) return null;
  const first = Math.max(0, Math.min(page - 1, pages - 3));
  const go = (p: number) => {
    onPage(p);
    document.getElementById("project-list-heading")?.scrollIntoView?.({ block: "nearest" });
  };
  const btn = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-colors disabled:opacity-40";
  return (
    <nav aria-label={t("projects.sahifalar")} className="mt-4 flex items-center justify-center gap-1.5">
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
  const [showDeleted, setShowDeleted] = useState(false);
  const [search, setSearch] = useState("");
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
    const first = projectStartRoom(apt);
    if (!first) return navigate(`/wizard?apartmentId=${apt.id}`);
    navigate(`/studio/${first.id}/ichkarida`);
  }

  const latest = apartments.find(a => a.rooms && a.rooms.length > 0) ?? apartments[0];
  const normalize = (value: string) => value.toLocaleLowerCase(intlLocale()).replace(/['’‘`ʻʼ]/g, "");
  const query = normalize(search.trim());
  const visibleProjects = query ? apartments.filter(apt =>
    [apt.name, apt.address, ...(apt.rooms ?? []).map(room => room.name)]
      .some(value => value && normalize(value).includes(query)),
  ) : apartments;

  // Filter before slicing so a search can match any project, even on another page.
  const pages = Math.max(1, Math.ceil(visibleProjects.length / PROJECTS_PER_PAGE));
  const [pageState, setPage] = useState(0);
  const page = Math.min(pageState, pages - 1);
  const pageStart = page * PROJECTS_PER_PAGE;
  const currentProjects = visibleProjects.slice(pageStart, pageStart + PROJECTS_PER_PAGE);
  useEffect(() => { setPage(0); }, [query, showDeleted]);

  return (
    <div className="projects-dashboard">
      <header className="projects-header">
        <span className="projects-wordmark">andoza.ai</span>
        <div className="projects-header-actions">
          {isAdmin && (
            <Link to="/admin" className="projects-shortcut">
              <LayoutDashboard size={16} aria-hidden="true" />{t("workbench.title")}
            </Link>
          )}
          <button type="button" className="projects-primary" onClick={() => setShowCreateDialog(true)}>
            {t("projects.yangi_loyiha_plus")}
          </button>
        </div>
      </header>

      <div className="projects-grid">
        {isLoading ? (
          <div className="projects-panel projects-loading" aria-hidden="true" />
        ) : !isError && latest ? (
          <HeroCard key={latest.id} apartment={latest} open={() => openProject(latest)} />
        ) : null}

        <section className="projects-panel projects-list" aria-labelledby="project-list-heading">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h1 id="project-list-heading" className="projects-heading">{t("projects.mening_loyihalarim")}</h1>
            {!isLoading && !isError && pages > 1 && (
              <select
                aria-label={t("projects.sahifalar")}
                value={page}
                onChange={event => setPage(Number(event.target.value))}
                className="h-11 cursor-pointer rounded-lg border border-line bg-card px-2 text-sm tabular-nums text-ink focus-visible:outline-brand"
              >
                {Array.from({ length: pages }, (_, i) => {
                  const start = i * PROJECTS_PER_PAGE;
                  const end = Math.min(start + PROJECTS_PER_PAGE, visibleProjects.length);
                  return <option key={i} value={i}>{start + 1}–{end} / {visibleProjects.length}</option>;
                })}
              </select>
            )}
          </div>
          {!isLoading && !isError && (apartments.length > 0 || query) && (
            <div className="projects-search">
              <Search size={17} strokeWidth={1.5} aria-hidden="true" />
              <input type="search" aria-label={t("workbench.findProject")} placeholder={t("workbench.findProject")}
                value={search} onChange={event => setSearch(event.target.value)} />
              {search && (
                <button type="button" className="projects-icon" aria-label={t("workbench.clear")} onClick={() => setSearch("")}>
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          <label className="projects-filter">
            <input type="checkbox" checked={showDeleted} onChange={event => setShowDeleted(event.target.checked)} />
            {t("workbench.deletedRooms")}
          </label>
          {isLoading ? (
            <div className="flex flex-col gap-2" aria-hidden="true">
              {[1, 2].map(i => <div key={i} className="projects-loading h-16 min-h-0" />)}
            </div>
          ) : isError ? (
            <ProjectsUnavailable onRetry={() => refetch()} retrying={isFetching} />
          ) : visibleProjects.length === 0 ? (
            <EmptyProjects filtered={Boolean(query)} />
          ) : (
            <>
              <div className="projects-list-items">
                {currentProjects.map(apt => (
                  <div key={apt.id} data-project-card={apt.id}>
                    <ProjectCard apt={apt} open={() => openProject(apt)} chooseRoom={() => setPickerId(apt.id)} />
                  </div>
                ))}
              </div>
              <ProjectsPager page={page} pages={pages} onPage={setPage} />
            </>
          )}
        </section>
      </div>

      <footer className="projects-footer">
        {!isLoading && !isError && <OverviewCard apartments={apartments} />}
        <div className="projects-shortcuts">
          <ProjectShortcut title={t("projects.dokon")} action={t("projects.dokon_ochish")} to="/dokon" icon={ShoppingBag} />
          <ProjectShortcut title={t("ustalar.sarlavha")} action={t("projects.ustalar_korish")} to="/ustalar" icon={Users} />
        </div>
      </footer>

      {picker && (
        <Dialog open onOpenChange={value => { if (!value) setPickerId(null); }}
          title={picker.name} description={t("projects.xona_n", { count: picker.rooms?.length ?? 0 })}
          className="[overflow-wrap:anywhere] [&_h2]:line-clamp-2 [&_button[aria-label]]:min-h-11 [&_button[aria-label]]:min-w-11">
          <div className="flex flex-col gap-2">
            {picker.rooms?.map((room, index) => (
              <button key={room.id} type="button" onClick={() => navigate(`/studio/${room.id}/ichkarida`)}
                className="flex min-h-14 items-center gap-3 rounded-2xl bg-card-soft p-2 text-left hover:bg-ink/10">
                {room.thumbnail_url
                  ? <img alt="" loading="lazy" src={room.thumbnail_url} className="h-12 w-12 shrink-0 rounded-xl object-cover" />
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
