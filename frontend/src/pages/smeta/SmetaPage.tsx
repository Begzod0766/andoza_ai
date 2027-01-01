import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createEstimate, previewEstimate, getEstimatePDF, getRoom } from "@/lib/api";
import { intlLocale } from "@/i18n";
import { formatUZS, formatUSDFromUZS } from "@/lib/utils";
import { groupEstimateLines, groupKeyFor, totalsFor, type GroupKey } from "@/lib/smetaGroups";
import { useTranslation } from "react-i18next";
import type { EstimateResponse } from "@/lib/api";
import { SmetaAskDrawer } from "@/components/smeta/SmetaAskDrawer";
import { CategorySection } from "@/components/smeta/CategorySection";
import { ShopSection } from "@/components/smeta/ShopSection";
import { LazyShopsMap } from "@/components/maps/lazyMaps";
import { NO_SHOP_KEY, groupLinesByShop, mappableShops, shopSectionId } from "@/lib/smetaShops";
import { SmetaSectionNav } from "@/components/smeta/SmetaSectionNav";
import { activeSection } from "@/lib/smetaActiveSection";
import { CostBreakdown } from "@/components/smeta/CostBreakdown";
import { StudioTabStrip } from "@/components/studio/StudioTabStrip";
import { StudioMenu } from "@/components/studio/StudioMenu";
import { MENU_ROW } from "@/components/studio/menuRow";
import { useCompactStudio } from "@/lib/compactStudio";
import { track } from "@/lib/track";
import { useAppThemeAttribute } from "@/hooks/useAppThemeAttribute";
import { requestRegistration, useGuestGate } from "@/lib/guestGate";
import { sinceRead } from "@/pages/studio/saveRoomDesign";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** The server's own (Uzbek) message from an error, when the failed request carried one. */
function errorDetail(err: unknown): string | null {
  const raw = err instanceof Error ? err.message : "";
  try {
    const detail = JSON.parse(raw)?.detail;
    return typeof detail === "string" ? detail : null;
  } catch {
    return null;
  }
}

/** The quiet buttons under the two main ones: all alike, readable, and clearly enabled. */
const secondaryButton =
  "inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-brand-light hover:text-accent disabled:opacity-60";

/** The floor type is chosen in the studio (by hand, by the AI designer or a ready-made
 *  style) but no shop product for it. The estimate prices it from the median shop product
 *  of that floor type when there is one ("stand_in": the price is approximate) and otherwise
 *  leaves it out ("left_out"); either way the page says so rather than show a total that
 *  looks settled. A bare concrete floor has nothing to buy.
 *
 *  To the user, picking "Floor -> Parquet -> Chevron" in 3D is choosing the floor (QA #12),
 *  so the stand-in note names the floor type it was priced as ("the shop's average
 *  parquet") instead of saying flatly that no product is chosen. That type is read off the
 *  priced line, not the design: a parquet floor with no parquet in the shop is priced from
 *  laminate (smeta.py's _DESIGNED_FLOORS), and the note must say what was really done. */
type FloorKind = "parket" | "laminat" | "plitka"
/** The board patterns the studio lays a parquet or laminate floor in (lib/floorGeometry's
 *  FLOOR_PATTERN_DEFS, minus the tile's stake bond). Listed here rather than imported so this
 *  page does not pull three.js in with floorGeometry. */
const BOARD_PATTERNS = ["herringbone", "double_herringbone", "chevron", "wood_strip", "brick_bond"] as const
type BoardPattern = (typeof BOARD_PATTERNS)[number]
type FloorNote =
  | { kind: "left_out" }
  | { kind: "stand_in"; floor: FloorKind; pattern: BoardPattern | null }
  | null

const FLOOR_LINE_CATEGORIES = new Set(["laminat", "parket", "plitka"])

/** Which floor a priced floor line is: tile by its category; parquet and laminate share the
 *  "laminat" category and differ only by the label's head ("Parket: ..." / "Laminat: ..."). */
function floorKindOf(line: EstimateResponse["lines"][number]): FloorKind {
  if (line.category === "plitka") return "plitka";
  return line.category === "parket" || line.label.startsWith("Parket") ? "parket" : "laminat";
}

/** Which note the estimate calls for. Nothing until the estimate has come in (QA re-check
 *  R11): the room loads first, and deciding from the room alone read "the floor is not in the
 *  estimate", then swapped to "priced at the shop's average" a moment later. */
function floorNote(
  room: { surfaces?: Record<string, unknown> | null; state?: Record<string, unknown> | null } | undefined,
  lines: EstimateResponse["lines"] | undefined,
): FloorNote {
  if (!lines) return null;
  const design = (room?.state as {
    designState?: { floorType?: string | null; floorConfigured?: boolean; floorPattern?: { id?: string } | null }
  } | null)?.designState;
  if (!design?.floorConfigured || !design.floorType || design.floorType === "concrete" || room?.surfaces?.floor) return null;
  const priced = lines.find((l) => FLOOR_LINE_CATEGORIES.has(l.category ?? ""));
  if (!priced) return { kind: "left_out" };
  const floor = floorKindOf(priced);
  // A board pattern picked in 3D (Floor -> Parquet -> Chevron) has no shop product behind it
  // yet (QA re-check R12): the note names the pattern so the reader knows why it is approximate.
  const id = design.floorPattern?.id;
  const pattern = floor !== "plitka" && BOARD_PATTERNS.includes(id as BoardPattern) ? (id as BoardPattern) : null;
  return { kind: "stand_in", floor, pattern };
}

/** `onClose`: the estimate is open over the studio (lib/smetaOverlay), and "back" closes it there
 *  rather than opening the studio as a new page. */
export default function SmetaPage({ onClose }: { onClose?: () => void } = {}) {
  const { t } = useTranslation()
  // Opened by direct link, outside AppShell — apply the theme here too.
  useAppThemeAttribute();
  const { roomId } = useParams<{ roomId: string }>();
  const compact = useCompactStudio();
  useEffect(() => { track("estimate_opened"); }, []);
  const [estimate, setEstimate] = useState<EstimateResponse | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { toast } = useToast();
  const [askOpen, setAskOpen] = useState(false);
  const [highlightedLines, setHighlightedLines] = useState<Set<string>>(new Set());
  const [currency, setCurrency] = useState<"UZS" | "USD">("UZS");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saved">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  // Start long mobile estimates with totals. Preserve manual choices on recalculation.
  const [folded, setFolded] = useState<Set<GroupKey>>(new Set());
  // Whether the estimate on screen was repriced with real shop prices, and what that lookup found.
  const [marketMode, setMarketMode] = useState(false);
  const [marketNote, setMarketNote] = useState<string | null>(null);
  const [marketError, setMarketError] = useState<string | null>(null);
  // The search service failed on some lines: shown apart from "nothing found" (review item 14).
  const [marketServiceFailed, setMarketServiceFailed] = useState(false);
  // A guest of the app gets catalog/approximate prices only (no AI gap-fill, no market
  // lookup — both paid); the page says so and offers to sign up.
  const { gate } = useGuestGate();
  const navigate = useNavigate();

  // Format a so'm amount in whichever currency the user picked — every price
  // in this page routes through this so the toggle stays in sync everywhere.
  // Dollars only with a real rate: the server's fixed stand-in (usd_rate_is_fallback) is no rate at all.
  const usdOk = !!estimate && estimate.usd_rate > 0 && estimate.usd_rate_is_fallback !== true;
  function fmt(soum: number): string {
    return currency === "USD" && usdOk
      ? formatUSDFromUZS(soum, estimate!.usd_rate)
      : formatUZS(soum);
  }

  // Furniture is a purchase, not renovation work, and one sofa can be half the bill: the reader may
  // leave it out of the headline figure. Everything else on the page follows the same choice.
  const [includeFurniture, setIncludeFurniture] = useState(true);
  const exclude = useMemo<ReadonlySet<GroupKey>>(
    () => (includeFurniture ? new Set() : new Set<GroupKey>(["jihoz"])),
    [includeFurniture],
  );
  const furnitureTotal = useMemo(
    () => (estimate?.lines ?? []).filter((l) => groupKeyFor(l.category) === "jihoz").reduce((sum, l) => sum + l.total_uzs, 0),
    [estimate],
  );
  const hasFurniture = furnitureTotal > 0;
  const groups = useMemo(() => groupEstimateLines(estimate?.lines ?? [], exclude), [estimate, exclude]);
  // The same lines by shop (each shop's card, then the lines no shop sells). Shown by default
  // once at least one line comes from a shop; the reader can switch to the sections view.
  const shopGroups = useMemo(() => groupLinesByShop(estimate?.lines ?? [], estimate?.stores, exclude), [estimate, exclude]);
  const hasShops = shopGroups.some((g) => g.key !== NO_SHOP_KEY);
  const [layoutChoice, setLayoutChoice] = useState<"shop" | "section" | null>(null);
  const layout = layoutChoice ?? (hasShops ? "shop" : "section");
  const [foldedShops, setFoldedShops] = useState<Set<string>>(new Set());
  const mapShops = useMemo(() => {
    const listed = new Set(shopGroups.map((g) => g.store?.id).filter(Boolean));
    return mappableShops((estimate?.stores ?? []).filter((s) => listed.has(s.id)));
  }, [estimate, shopGroups]);
  const shopsOffMap = shopGroups.some((g) => g.key !== NO_SHOP_KEY && !(g.store && mapShops.some((m) => m.id === g.store!.id)));
  // The server's own figures when everything counts; recomputed with its formula when a group is left out.
  const view = useMemo(
    () =>
      !estimate
        ? null
        : includeFurniture
          ? { total: estimate.total_uzs, min: estimate.total_min, max: estimate.total_max, approx: estimate.total_approx_uzs }
          : totalsFor(estimate.lines, exclude),
    [estimate, includeFurniture, exclude],
  );

  // A slim total that appears once the big one has scrolled out of sight.
  const heroRef = useRef<HTMLElement | null>(null);
  const [heroVisible, setHeroVisible] = useState(true);
  useEffect(() => {
    const el = heroRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setHeroVisible(entry.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, [estimate]);

  const queryClient = useQueryClient();
  const { data: room } = useQuery({
    queryKey: ["room", roomId],
    // The studio's copy too: an edit saved while this read was on its way was put back to the one before it.
    queryFn: async () => sinceRead(queryClient, await getRoom(roomId!)),
    enabled: !!roomId,
  });
  const floorNoteKind = floorNote(room, estimate?.lines);

  // Live preview — hits the transient /estimate/preview route, which
  // computes but never persists. Used for the initial auto-calc and for
  // "Qayta hisoblash", so simply opening this page (or recalculating a few
  // times while comparing materials) no longer writes an Estimate row each
  // time and pollutes the room's estimate history.
  const mutation = useMutation({
    mutationFn: () => previewEstimate(roomId!),
    onSuccess: (data) => {
      if (!estimate && window.innerWidth < 768) {
        setFolded(new Set(groupEstimateLines(data.lines, exclude).map(g => g.key)));
        setFoldedShops(new Set(groupLinesByShop(data.lines, data.stores, exclude).map(g => g.key)));
      }
      setEstimate(data);
      setMarketMode(false);
      setMarketNote(null);
      setMarketServiceFailed(false);
      setMarketError(null);
    },
  });

  // Reprice with real shop prices (server: Gemini + Google Search, cached, limited per day). Only offered
  // when the server says it can; a failure keeps the catalog estimate on screen.
  const marketMutation = useMutation({
    mutationFn: () => previewEstimate(roomId!, { market: true }),
    onMutate: () => setMarketError(null),
    onSuccess: (data) => {
      setEstimate(data);
      const updated = data.market_updated ?? 0;
      // A search that failed is not "nothing found": say the service did not answer (review item 14).
      const failed = data.market_summary?.service_error ?? 0;
      setMarketMode(updated > 0);
      setMarketServiceFailed(failed > 0);
      setMarketNote(
        updated > 0
          ? t("smeta.bozor_yangilandi", { count: updated }) + (failed > 0 ? ` ${t("smeta.bozor_qisman_xato", { count: failed })}` : "")
          : failed > 0
            ? t("smeta.bozor_xizmat_ishlamadi")
            : t("smeta.bozor_topilmadi"),
      );
    },
    onError: (err) => setMarketError(errorDetail(err) ?? t("smeta.bozor_xato")),
  });

  // Explicit save — the only path that persists a snapshot. A separate
  // mutation (not reusing `mutation`) so its pending/success state doesn't
  // fight with the preview button's.
  const saveMutation = useMutation({
    // The preview on screen, by its calculation id: the saved estimate is what the user saw,
    // market prices included, priced once (review item 03).
    mutationFn: () => createEstimate(roomId!, { calculationId: estimate?.calculation_id, market: marketMode }),
    onMutate: () => setSaveError(null),
    onError: (err) => setSaveError(errorDetail(err) ?? t("smeta.saqlanmadi")),
    onSuccess: (data) => {
      setEstimate(data);
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus("idle"), 2500);
    },
  });

  // Calculate the moment the page opens — no reason to make the user hit
  // "Hisoblash" themselves first. Guarded per-room so it fires exactly once
  // per visit (StrictMode's double-invoke included) rather than double-firing.
  const autoFiredForRoomRef = useRef<string | null>(null);
  useEffect(() => {
    if (!roomId || autoFiredForRoomRef.current === roomId) return;
    autoFiredForRoomRef.current = roomId;
    mutation.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // Bring the first line the AI helper pointed at into view once it is on screen.
  useEffect(() => {
    if (highlightedLines.size === 0) return;
    const first = [...highlightedLines][0];
    document.querySelector(`[data-line-index="${first}"]`)?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [highlightedLines]);

  async function handlePDF() {
    if (!roomId) return;
    setPdfLoading(true);
    try {
      // The estimate on screen: a preview by its calculation id, a saved one by its id. Neither
      // prices anything again, so a PDF never spends the market-price limit (review item 04).
      const blob = await getEstimatePDF(
        roomId,
        estimate?.calculation_id
          ? { calculationId: estimate.calculation_id, market: marketMode }
          : estimate
            ? { estimateId: estimate.id }
            : { market: marketMode },
      );
      downloadBlob(blob, `smeta-${roomId}.pdf`);
    } catch {
      toast({ variant: 'error', title: t("errors.pdf_xato") });
    } finally {
      setPdfLoading(false);
    }
  }

  function handleHighlight(lineIds: string[]) {
    // A line inside a folded group would be highlighted where nobody can see it: open those groups.
    const needed = new Set<GroupKey>();
    for (const id of lineIds) {
      const line = estimate?.lines[Number(id)];
      if (line) needed.add(groupKeyFor(line.category));
    }
    if (needed.size > 0) setFolded((prev) => new Set([...prev].filter((key) => !needed.has(key))));
    const wanted = new Set(lineIds.map(Number));
    const shopKeys = new Set(shopGroups.filter((g) => g.items.some((i) => wanted.has(i.index))).map((g) => g.key));
    if (shopKeys.size > 0) setFoldedShops((prev) => new Set([...prev].filter((key) => !shopKeys.has(key))));
    setHighlightedLines(new Set(lineIds));
    setTimeout(() => setHighlightedLines(new Set()), 8000);
  }

  function toggleGroup(key: GroupKey) {
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const allFolded =
    layout === "shop"
      ? shopGroups.length > 0 && shopGroups.every((g) => foldedShops.has(g.key))
      : groups.length > 0 && groups.every((g) => folded.has(g.key));

  function toggleShop(key: string) {
    setFoldedShops((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  /** A map marker: show that shop's lines and bring them into view. */
  function jumpToShop(storeId: string) {
    setLayoutChoice("shop");
    setFoldedShops((prev) => (prev.has(storeId) ? new Set([...prev].filter((k) => k !== storeId)) : prev));
    requestAnimationFrame(() => document.getElementById(shopSectionId(storeId))?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  }

  // The section being read (activeSection), worked out from where the sections are as the page scrolls.
  const [activeGroup, setActiveGroup] = useState<GroupKey | null>(null);
  const stickyBarRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (groups.length < 2 || layout !== "section") return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const tops = groups.flatMap((g): Array<[GroupKey, number]> => {
        const el = document.getElementById(`smeta-section-${g.key}`);
        return el ? [[g.key, el.getBoundingClientRect().top]] : [];
      });
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      setActiveGroup(activeSection(tops, stickyBarRef.current?.getBoundingClientRect().bottom ?? 0, atEnd));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [groups, layout]);

  /** Opens a folded section and brings it under the sticky bar. */
  function jumpToGroup(key: GroupKey) {
    setFolded((prev) => (prev.has(key) ? new Set([...prev].filter((k) => k !== key)) : prev));
    setActiveGroup(key);
    requestAnimationFrame(() => document.getElementById(`smeta-section-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <div className="min-h-screen bg-paper">
      {estimate && view && !heroVisible && (
        <div ref={stickyBarRef} className="fixed inset-x-0 top-0 z-30 border-b border-line bg-card/95 shadow-panel backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t("smeta.jami")}</span>
            <span className="text-lg font-extrabold tabular-nums text-accent">{fmt(view.total)}</span>
            <button
              type="button"
              onClick={() => window.scrollTo?.({ top: 0, behavior: "smooth" })}
              aria-label={t("smeta.tepaga")}
              className="rounded-full border border-line px-3 py-1 text-xs font-semibold text-ink hover:border-brand-light hover:text-accent"
            >
              ↑
            </button>
          </div>
          <div className="mx-auto max-w-3xl px-4 pb-2">
            {layout === "section" && <SmetaSectionNav groups={groups} active={activeGroup} onPick={jumpToGroup} fmt={fmt} />}
          </div>
        </div>
      )}

      {/* Header. Not on a small screen (the native app or a phone browser, see
          lib/compactStudio): there the 3D/Smeta strip below already names the
          page and leads back, and the screen is better spent on the smeta. */}
      {!compact && (
      <header className="border-b border-line bg-card">
        {/* The same row as the 3D tab's header: back and the room on the left, the
            3D | Smeta control in the middle. */}
        <div className="mx-auto grid max-w-5xl grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            {onClose ? (
              <button type="button" onClick={onClose} className="shrink-0 text-sm text-ink-muted hover:text-ink">
                ← {t("common.orqaga")}
              </button>
            ) : (
              <Link to={`/studio/${roomId}`} className="shrink-0 text-sm text-ink-muted hover:text-ink">
                ← {t("common.orqaga")}
              </Link>
            )}
            <div className="min-w-0">
              <h1 data-testid="smeta-room" className="truncate text-base font-extrabold text-ink">{room?.name ?? t("smeta.sarlavha")}</h1>
              <p className="text-[11px] text-ink-muted">
                {t("smeta.sarlavha")}
                {room?.floor_area != null && ` · ${Math.round(room.floor_area * 10) / 10} m²`}
              </p>
            </div>
          </div>
          {roomId && <StudioTabStrip roomId={roomId} variant="inline" />}
          {/* The ⋮ menu, where the 3D tab has it: the smeta's own actions, so a long
              smeta does not have to be scrolled to its end to get the file. */}
          <div className="relative justify-self-end">
            <StudioMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <button type="button" className={MENU_ROW} disabled={!estimate || pdfLoading}
                onClick={() => { setMenuOpen(false); void handlePDF(); }}>
                <span>{t("smeta.pdf_yuklab")}</span>
              </button>
              <button type="button" className={MENU_ROW} disabled={mutation.isPending}
                onClick={() => { setMenuOpen(false); mutation.mutate(); }}>
                <span>{t("smeta.qayta_hisoblash")}</span>
              </button>
            </StudioMenu>
          </div>
        </div>
      </header>
      )}

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        {/* Stories-style tab navigation — Smeta is a regular scrolling page
            (a top-level route outside StudioPage's layout), so the strip
            renders as a normal-flow row here instead of a viewport overlay. */}
        {compact && roomId && <StudioTabStrip roomId={roomId} variant="inline" />}

        {floorNoteKind && (
          <div
            role="status"
            aria-label={floorNoteKind.kind === "stand_in" ? t("smeta.floor_stand_in_aria") : t("smeta.floor_left_out_aria")}
            className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-ink"
          >
            {floorNoteKind.kind === "left_out"
              ? t("smeta.floor_left_out")
              : floorNoteKind.pattern
                ? t("smeta.floor_stand_in_pattern", {
                    pattern: t(`studio.lib.floor_pattern.${floorNoteKind.pattern}`),
                    floor: t(`smeta.floor_kind.${floorNoteKind.floor}`),
                  })
                : t("smeta.floor_stand_in", { floor: t(`smeta.floor_kind.${floorNoteKind.floor}`) })}{" "}
            <Link to={`/studio/${roomId}/ichkarida?phase=pol`} className="font-semibold text-accent hover:underline">
              {t("smeta.floor_pick")}
            </Link>
          </div>
        )}

        {/* Auto-calculates on open (see the effect above) — this only shows
            while that first request is in flight, or as a retry on error. */}
        {!estimate && (
          <div className="text-center py-12">
            {mutation.isPending ? (
              <div data-testid="smeta-skeleton" className="space-y-3 text-left" aria-busy="true">
                <span className="sr-only">{t("common.yuklanmoqda")}</span>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-14 animate-pulse rounded-2xl bg-card" />
                ))}
              </div>
            ) : (
              <>
                <p className="text-ink-muted mb-6">{t("empty.smeta_yoq")}</p>
                <button
                  onClick={() => mutation.mutate()}
                  className="bg-gradient-to-br from-[#5B84F5] to-[#2F55D4] text-white shadow-glow px-8 py-3 rounded-full font-semibold transition-all hover:-translate-y-px"
                >
                  {t("smeta.hisoblash")}
                </button>
              </>
            )}
            {mutation.isError && (
              <p className="mt-4 text-red-600 text-sm">{t("errors.smeta_xato")}</p>
            )}
          </div>
        )}

        {/* Estimate display */}
        {estimate && (
          <div className="space-y-5">
            {/* The total, with everything that qualifies it, in one card: the figure
                (total_uzs is the FULL expected spend, exact + approximate lines combined),
                the range around it, how much of it is a guess, and where it goes. */}
            <section ref={heroRef} className="rounded-3xl border border-line bg-card p-5 shadow-panel sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{t("smeta.jami")}</p>
                  <p className="mt-1 text-3xl font-extrabold tabular-nums text-accent sm:text-4xl">
                    {fmt(view!.total)}
                  </p>
                  {/* Full-opacity brand is 7.4:1 on white; the /70 it replaced was 3.65:1. */}
                  <p className="mt-1 text-sm text-accent">
                    {t("smeta.diapazon")}: {fmt(view!.min)} – {fmt(view!.max)}
                  </p>
                  {view!.approx > 0 && (
                    <p className="mt-0.5 text-sm text-warn">
                      {t("smeta.shundan_taxminiy")}: ~{fmt(view!.approx)}
                    </p>
                  )}
                  {estimate.prices_approximate_for_guest === true && (
                    <p className="mt-1.5 text-sm text-ink-muted">
                      {t("smeta.guestPricesNote")}{" "}
                      <button
                        type="button"
                        // The server's flag is the authority here, so no guest check of our own.
                        onClick={() => requestRegistration("market_prices", navigate)}
                        className="font-semibold text-accent underline underline-offset-2 hover:text-brand-light"
                      >
                        {t("smeta.guestSignUp")}
                      </button>
                    </p>
                  )}
                  {/* Catalog prices are not yet confirmed with the shops: say so to everyone else too. */}
                  {estimate.prices_approximate_for_guest !== true && (
                    <p className="mt-1.5 text-sm text-ink-muted">{t("smeta.catalogPricesNote")}</p>
                  )}
                </div>

                {/* Currency toggle: only with a real rate. */}
                {usdOk && (
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <div className="inline-flex rounded-full bg-card-soft p-0.5 text-xs font-semibold">
                    {(["UZS", "USD"] as const).map((c) => (
                      <button
                        key={c}
                        onClick={() => setCurrency(c)}
                        aria-pressed={currency === c}
                        className={`rounded-full px-3 py-1.5 transition-colors ${
                          currency === c ? "bg-gradient-to-br from-[#5B84F5] to-[#2F55D4] text-white shadow-glow" : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs text-on-app-muted">1$ = {formatUZS(estimate.usd_rate)}</span>
                </div>
                )}
              </div>
              {usdOk && estimate.usd_rate_is_stale === true && (
                <p data-testid="smeta-rate-stale" className="mt-2 text-xs text-warn">
                  {t("smeta.kurs_eski", {
                    date: estimate.usd_rate_fetched_at
                      ? new Date(estimate.usd_rate_fetched_at).toLocaleDateString(intlLocale(), { day: "2-digit", month: "2-digit", year: "numeric" })
                      : "—",
                  })}
                </p>
              )}
              {estimate.usd_rate_is_fallback === true && (
                <p data-testid="smeta-rate-fallback" className="mt-2 text-xs text-ink-muted">{t("smeta.kurs_zaxira")}</p>
              )}

              {hasFurniture && (
                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <div className="inline-flex rounded-full bg-card-soft p-0.5 text-xs font-semibold">
                    {([true, false] as const).map((on) => (
                      <button
                        key={String(on)}
                        type="button"
                        onClick={() => setIncludeFurniture(on)}
                        aria-pressed={includeFurniture === on}
                        className={`rounded-full px-3 py-1.5 transition-colors ${
                          includeFurniture === on ? "bg-gradient-to-br from-[#5B84F5] to-[#2F55D4] text-white shadow-glow" : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        {on ? t("smeta.mebel_bilan") : t("smeta.faqat_tamir")}
                      </button>
                    ))}
                  </div>
                  {!includeFurniture && (
                    <span className="text-xs text-ink-muted">
                      {t("smeta.mebel_kirmagan")}: {fmt(furnitureTotal)}
                    </span>
                  )}
                </div>
              )}

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl bg-card-soft px-4 py-3">
                  <p className="text-xs text-ink-muted">{t("smeta.minimal")}</p>
                  <p className="mt-0.5 font-bold tabular-nums text-ink">{fmt(view!.min)}</p>
                </div>
                <div className="rounded-2xl bg-card-soft px-4 py-3">
                  <p className="text-xs text-ink-muted">{t("smeta.maksimal")}</p>
                  <p className="mt-0.5 font-bold tabular-nums text-ink">{fmt(view!.max)}</p>
                </div>
                <div className="col-span-2 rounded-2xl bg-card-soft px-4 py-3 sm:col-span-1">
                  <p className="text-xs text-ink-muted">{t("smeta.elektr_ishlari")}</p>
                  <p className="mt-0.5 font-bold text-ink">
                    {estimate.has_electrical
                      ? estimate.electrical_confirmed
                        ? t("smeta.ha")
                        : t("smeta.ha_taxminiy")
                      : t("smeta.yoq")}
                  </p>
                </div>
              </div>

              {groups.length > 0 && (
                <div className="mt-5 border-t border-line pt-5">
                  <CostBreakdown groups={groups} fmt={fmt} />
                </div>
              )}
            </section>

            {/* The shops this estimate buys from, on a map: tap one to go to its lines. A shop
                that has not set its point is left off (its card shows the district). */}
            {mapShops.length > 0 && (
              <section className="overflow-hidden rounded-2xl border border-line bg-card shadow-panel">
                <div className="px-4 pt-3 sm:flex sm:items-baseline sm:justify-between sm:gap-3 sm:px-5">
                  <h2 className="text-sm font-semibold text-ink">{t("smeta.shop.map_title")}</h2>
                  <p className="text-xs text-ink-muted">{t("smeta.shop.map_hint")}</p>
                </div>
                {/* isolate: Leaflet's panes carry z-index 400+, which would draw over the sticky total bar. */}
                <div className="relative isolate z-0 mt-2">
                  <Suspense fallback={<div className="h-56 w-full animate-pulse bg-card-soft sm:h-64" />}>
                    <LazyShopsMap shops={mapShops} onPick={jumpToShop} label={t("smeta.shop.map_aria")} />
                  </Suspense>
                </div>
                {shopsOffMap && <p className="px-4 py-2 text-xs text-ink-muted sm:px-5">{t("smeta.shop.map_missing")}</p>}
              </section>
            )}

            {marketNote && (
              <div
                data-testid="smeta-market-note"
                role={marketServiceFailed ? "alert" : undefined}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm ${
                  marketServiceFailed
                    ? "border border-amber-500/30 bg-amber-500/10 text-ink"
                    : marketMode ? "bg-emerald-500/15 text-emerald-500" : "bg-card-soft text-ink"
                }`}
              >
                <span>{marketNote}</span>
                {marketMode && (
                  <button
                    type="button"
                    onClick={() => mutation.mutate()}
                    className="text-xs font-semibold underline"
                  >
                    {t("smeta.bozor_qaytish")}
                  </button>
                )}
              </div>
            )}
            {marketError && <p className="text-sm text-red-600">{marketError}</p>}

            {/* Line items, by shop or by section */}
            {groups.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {hasShops ? (
                    <div role="group" aria-label={t("smeta.shop.view_aria")} className="inline-flex rounded-full bg-card-soft p-0.5 text-xs font-semibold">
                      {(["shop", "section"] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setLayoutChoice(v)}
                          aria-pressed={layout === v}
                          className={`rounded-full px-3 py-1.5 transition-colors ${
                            layout === v ? "bg-gradient-to-br from-[#5B84F5] to-[#2F55D4] text-white shadow-glow" : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          {v === "shop" ? t("smeta.shop.view_shops") : t("smeta.shop.view_sections")}
                        </button>
                      ))}
                    </div>
                  ) : <span />}
                  <button
                    type="button"
                    onClick={() =>
                      layout === "shop"
                        ? setFoldedShops(allFolded ? new Set() : new Set(shopGroups.map((g) => g.key)))
                        : setFolded(allFolded ? new Set() : new Set(groups.map((g) => g.key)))
                    }
                    className="text-xs font-semibold text-accent hover:underline"
                  >
                    {allFolded ? t("smeta.hammasini_yoyish") : t("smeta.hammasini_yigish")}
                  </button>
                </div>
                {layout === "shop" && shopGroups.map((group) => (
                  <ShopSection
                    key={group.key}
                    group={group}
                    open={!foldedShops.has(group.key)}
                    onToggle={() => toggleShop(group.key)}
                    fmt={fmt}
                    highlighted={highlightedLines}
                  />
                ))}
                {layout === "section" && groups.map((group) => (
                  <CategorySection
                    key={group.key}
                    group={group}
                    open={!folded.has(group.key)}
                    onToggle={() => toggleGroup(group.key)}
                    fmt={fmt}
                    highlighted={highlightedLines}
                  />
                ))}
              </div>
            )}

            {/* One main action (the file), one to keep the figures, and the rest quieter. */}
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={handlePDF}
                  disabled={pdfLoading}
                  className="flex items-center gap-2 bg-gradient-to-br from-[#5B84F5] to-[#2F55D4] text-white shadow-glow px-6 py-2.5 rounded-full text-sm font-semibold transition-all hover:-translate-y-px disabled:opacity-60"
                >
                  {pdfLoading ? t("common.yuklanmoqda") : t("smeta.pdf_yuklab")}
                </button>
                {/* Only this button persists an Estimate row — opening the
                    page or hitting "Qayta hisoblash" is preview-only. */}
                <button
                  onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending}
                  className="flex items-center gap-2 border-2 border-brand-light text-accent px-6 py-2.5 rounded-full text-sm font-semibold hover:bg-brand-light/10 transition-colors disabled:opacity-60"
                >
                  {saveMutation.isPending
                    ? t("common.yuklanmoqda")
                    : saveStatus === "saved"
                      ? t("smeta.saqlandi")
                      : t("smeta.saqlash")}
                </button>
              </div>
              {saveError && <p role="alert" className="text-sm text-red-600">{saveError}</p>}
              <div className="flex flex-wrap gap-2">
                <button onClick={() => mutation.mutate()} disabled={mutation.isPending} className={secondaryButton}>
                  {t("smeta.qayta_hisoblash")}
                </button>
                {estimate.market_prices_available && (
                  <button onClick={() => { if (!gate("market_prices")) marketMutation.mutate(); }} disabled={marketMutation.isPending} className={secondaryButton}>
                    {marketMutation.isPending ? t("smeta.bozor_qidirilmoqda") : t("smeta.bozor_yangilash")}
                  </button>
                )}
                <button onClick={() => setAskOpen(true)} className={secondaryButton}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>
                  </svg>
                  {t("ai.smeta_sarlavha")}
                </button>
                <Link to={`/ustalar?room=${roomId}`} className={secondaryButton}>
                  {t("ustalar.usta_chaqirish")}
                </Link>
              </div>
            </div>

            <p className="text-xs text-on-app-muted">
              {t("smeta.hisoblangan", { when: new Date(estimate.priced_at ?? estimate.created_at).toLocaleString(intlLocale()) })}
              {" · "}
              {estimate.price_mode === "market" ? t("smeta.narx_manbasi_bozor") : t("smeta.narx_manbasi_katalog")}
            </p>
          </div>
        )}
      </main>

      {roomId && (
        <SmetaAskDrawer
          open={askOpen}
          onOpenChange={setAskOpen}
          roomId={roomId}
          onHighlight={handleHighlight}
        />
      )}
    </div>
  );
}
