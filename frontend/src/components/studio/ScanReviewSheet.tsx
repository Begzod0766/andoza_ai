import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { nanoid } from "nanoid";
import { useRoomStore } from "@/store/roomStore";
import { getScanMatches, markFinishReviewed, markScanReviewed, type RoomScan, type ScanCatalogPick, type ScanMatchItem } from "@/lib/api/rooms";
import { buildScanEntries, isTaken } from "@/lib/scanImport";
import { equipmentSummary } from "@/lib/scanEquipment";
import { ownedStatus, type OwnedStatus } from "@/lib/ownedItems";
import type { PlacedFurniture, ScanBox, Washer } from "@/store/types";
import { ScanFinishSection, usePendingFinishPoll } from "./ScanFinishSection";
import { ScanCheckCards } from "./ScanCheckCards";
import { checkKey, openChecks } from "@/lib/scanChecks";

/** How far down a drag on the header has to go to close the sheet (OpeningSheet's figure). */
const SWIPE_CLOSE_PX = 60;

/** `machine`: a washer line the owner marked as a dishwasher. `box`: a piece kept as a plain box of its
 *  scanned size (a `generic` line, no model picked). */
type LineState = { checked: boolean; furnitureId: string | null; expanded: boolean; machine?: "dishwasher"; box?: boolean };

const metres = (m: number) => String(Math.round(m * 10) / 10);

/** Can this line become an owned entry as it stands (buildScanEntries would not skip it)? */
function importable(it: ScanMatchItem, furnitureId: string | null, box = false): boolean {
  if (it.kind === "unrecognised") return false;
  if (it.kind === "washer" || it.kind === "kitchen_sink") return it.wall_id !== null && it.position_mm !== null;
  return furnitureId !== null || box;
}

/** The scanned thing's name in the interface language (the server's `label` is Uzbek). */
function scanLabel(t: TFunction, it: ScanMatchItem, machine?: "dishwasher"): string {
  if (it.kind === "kitchen_sink") return t("studio.scan_review.kitchen_sink");
  if (it.kind === "washer" && machine === "dishwasher") return t("studio.scan_review.machine.dishwasher");
  const category = t(`studio.skan.kategoriya.${it.category}`, { defaultValue: it.label });
  // What kind of table / sofa / chair RoomPlan saw (iOS 17+): «Dumaloq stol», «Burchakli divan».
  return it.subtype ? t(`studio.skan.subtur.${it.subtype}`, { defaultValue: category }) : category;
}

function pickOf(it: ScanMatchItem, furnitureId: string | null): ScanCatalogPick | null {
  return [it.match, ...it.alternatives].find((p) => p?.furniture_id === furnitureId) ?? null;
}

/** Scan indices already in the room — never offered (or imported) again. */
function takenIndices(furniture: PlacedFurniture[], washers: Washer[], boxes: readonly ScanBox[] = []): Set<number> {
  const s = new Set<number>();
  for (const f of furniture) if (f.scanIndex !== undefined) s.add(f.scanIndex);
  for (const w of washers) if (w.scanIndex !== undefined) s.add(w.scanIndex);
  for (const b of boxes) s.add(b.scanIndex);
  return s;
}

/** A catalog model's picture; with no model, a dashed tile with a plain furniture outline. */
function Thumb({ url, size = 40, empty = false }: { url: string | null | undefined; size?: number; empty?: boolean }) {
  return (
    <span
      data-testid={empty ? "scan-thumb-empty" : undefined}
      className={`shrink-0 rounded-md overflow-hidden flex items-center justify-center ${empty ? "border border-dashed border-gray-300 bg-white text-gray-300" : "bg-[#F3F4F6] text-gray-400"}`}
      style={{ width: size, height: size }}
    >
      {url ? (
        <img src={url} alt="" className="w-full h-full object-cover" />
      ) : (
        <svg width={size / 2} height={size / 2} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 11V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v4" />
          <path d="M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v4H3z" />
          <path d="M5 17v3M19 17v3" />
        </svg>
      )}
    </span>
  );
}

/** A generic line's plain box: a neutral cube, the colour the 3D draws it in. */
function BoxThumb({ size = 40 }: { size?: number }) {
  return (
    <span data-testid="scan-thumb-box" className="shrink-0 rounded-md bg-[#F3F4F6] flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size / 2} height={size / 2} viewBox="0 0 24 24" fill="none" stroke="#8f897f" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" fill="#c9c4bb" />
        <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
      </svg>
    </span>
  );
}

function Chip({ children, tone }: { children: string; tone: "amber" | "gray" }) {
  return (
    <span className={`shrink-0 inline-block px-1.5 py-px rounded-full text-[10px] font-semibold ${tone === "amber" ? "bg-amber-50 text-amber-700" : "bg-gray-100 text-gray-500"}`}>
      {children}
    </span>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      className={`shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}>
      <path d="M2 3.5l3 3 3-3" />
    </svg>
  );
}

/**
 * One thing the scan found, on one compact row: checkbox (ticked = added), model picture, «Stol · 1.6 m»
 * and below it the proposed model. The model's name is the button that opens the other models inline;
 * with no fitting model the line says so beside a neutral tile and offers «Tanlash» when there is a choice.
 */
function FoundLine({ it, st, onChange }: { it: ScanMatchItem; st: LineState; onChange: (next: LineState) => void }) {
  const { t } = useTranslation();
  const label = scanLabel(t, it, st.machine);
  const unrecognised = it.kind === "unrecognised";
  const isFurniture = it.kind === "furniture";
  const pick = pickOf(it, st.furnitureId);
  const box = !pick && st.box === true;
  const canTick = importable(it, st.furnitureId, box);
  const choices = [it.match, ...it.alternatives].filter((p): p is ScanCatalogPick => p !== null);
  // A generic line can go back to its plain box from the models.
  const canChange = isFurniture && (choices.length > (pick ? 1 : 0) || (!!it.generic && !!pick));
  const modelText = pick ? pick.name : box ? t("studio.scan_review.plain_box") : t("studio.scan_review.no_match");
  return (
    // Greyed when the owner left it out; a line with no model yet stays clear so «Tanlash» reads.
    <li className={`py-2 ${canTick && !st.checked ? "opacity-60" : ""}`}>
      <div className="flex items-center gap-3">
        {!unrecognised && (
          <input
            type="checkbox"
            aria-label={label}
            checked={st.checked}
            disabled={!canTick}
            onChange={(e) => onChange({ ...st, checked: e.target.checked })}
            className="w-5 h-5 shrink-0 accent-[#2E5BFF]"
          />
        )}
        {box ? <BoxThumb /> : <Thumb url={pick?.thumbnail_url} empty={isFurniture && !pick} />}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="text-[14px] font-semibold text-gray-900 truncate">
              {box
                ? t("studio.scan_review.box_line", { label, w: metres(it.size_m.width), d: metres(it.size_m.depth) })
                : t("studio.scan_review.line", { label, size: metres(it.size_m.width) })}
            </p>
            {it.size_differs && pick && <Chip tone="amber">{t("studio.scan_review.size_differs")}</Chip>}
            {unrecognised && <Chip tone="gray">{t("studio.scan_review.unrecognised")}</Chip>}
          </div>
          {isFurniture && (canChange ? (
            <button
              type="button"
              onClick={() => onChange({ ...st, expanded: !st.expanded })}
              aria-expanded={st.expanded}
              aria-label={pick ? t("studio.scan_review.change_model", { name: pick.name }) : t("studio.scan_review.pick_model")}
              className="-my-1 py-1 max-w-full flex items-center gap-1 text-left text-[12px]"
            >
              <span className={`truncate ${pick || box ? "text-gray-600" : "text-gray-400"}`}>{modelText}</span>
              {!pick && <span className="shrink-0 font-semibold text-[#2E5BFF]">{t(box ? "studio.scan_review.pick_instead" : "studio.scan_review.pick")}</span>}
              <span className="text-[#2E5BFF]"><Chevron open={st.expanded} /></span>
            </button>
          ) : (
            <p className={`text-[12px] truncate ${pick || box ? "text-gray-600" : "text-gray-400"}`}>{modelText}</p>
          ))}
        </div>
      </div>
      {it.kind === "washer" && (
        // The stored scan names a dishwasher a washer too: the owner says which it is.
        <div role="group" aria-label={t("studio.scan_review.machine_toggle.label")} className="flex gap-1.5 mt-2 pl-8">
          {([undefined, "dishwasher"] as const).map((m) => (
            <button
              key={m ?? "washer"}
              type="button"
              aria-pressed={st.machine === m}
              onClick={() => onChange({ ...st, machine: m })}
              className={`flex-1 h-11 rounded-lg text-[12px] font-bold ${st.machine === m ? "bg-[#2E5BFF] text-white" : "bg-[#F3F4F6] text-gray-700"}`}
            >
              {t(`studio.scan_review.machine_toggle.${m ?? "washer"}`)}
            </button>
          ))}
        </div>
      )}
      {st.expanded && (
        <div className="flex gap-2 mt-2 pl-8 overflow-x-auto overscroll-contain pb-1">
          {it.generic && (
            <button
              type="button"
              aria-label={t("studio.scan_review.plain_box")}
              aria-pressed={box}
              onClick={() => onChange({ checked: true, furnitureId: null, expanded: false, box: true })}
              className={`shrink-0 w-[72px] flex flex-col items-center gap-1 p-1 rounded-lg border-2 ${box ? "border-[#2E5BFF]" : "border-transparent"}`}
            >
              <BoxThumb size={56} />
              <span className="w-full text-[10px] leading-tight text-gray-700 truncate">{t("studio.scan_review.plain_box")}</span>
            </button>
          )}
          {choices.map((p) => (
            <button
              key={p.furniture_id}
              type="button"
              aria-label={p.name}
              aria-pressed={p.furniture_id === st.furnitureId}
              onClick={() => onChange({ checked: true, furnitureId: p.furniture_id, expanded: false, box: false })}
              className={`shrink-0 w-[72px] flex flex-col items-center gap-1 p-1 rounded-lg border-2 ${p.furniture_id === st.furnitureId ? "border-[#2E5BFF]" : "border-transparent"}`}
            >
              <Thumb url={p.thumbnail_url} size={56} />
              <span className="w-full text-[10px] leading-tight text-gray-700 truncate">{p.name}</span>
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

/** The found lines by category, in the order each first appears: 23 rows read as «Stol 3», «Stul 6»... */
function groupByCategory(items: ScanMatchItem[]): ScanMatchItem[][] {
  const groups = new Map<string, ScanMatchItem[]>();
  for (const it of items) {
    const key = it.kind === "unrecognised" ? "__unrecognised" : it.category;
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  return [...groups.values()];
}

const CHOICES: OwnedStatus[] = ["stays", "replaced", "removed"];

/** An owned piece or machine with its three choices. */
function OwnedLine({ name, status, onPick }: { name: string; status: OwnedStatus; onPick: (c: OwnedStatus) => void }) {
  const { t } = useTranslation();
  return (
    <li className="py-2.5">
      <p className="text-[14px] font-semibold text-gray-900 truncate">{name}</p>
      <div className="flex gap-1.5 mt-1.5">
        {CHOICES.map((c) => (
          <button
            key={c}
            aria-pressed={status === c}
            onClick={() => onPick(c)}
            className={`flex-1 h-11 rounded-lg text-[12px] font-bold ${status === c ? "bg-[#2E5BFF] text-white" : "bg-[#F3F4F6] text-gray-700"}`}
          >
            {t(`studio.scan_review.choice.${c}`)}
          </button>
        ))}
      </div>
    </li>
  );
}

/**
 * «Skanerda topildi» (spec 2026-12-09): what the room scan found, each with its proposed catalog model,
 * to add as the owner's own pieces («Sizniki»); below, every owned piece with Qoladi / Almashtiriladi /
 * Olib tashlanadi. Below, «Devor va pol» (spec 2026-12-10): the room's old finish, or the photo step.
 * Opens by itself once per open question — objects nobody has answered, or a finish analysis not yet
 * reviewed (also when it lands after the furniture review); the ⋮ row «Skanerdagi narsalar» opens it again.
 *
 * Built like OpeningSheet: no backdrop (the 3D stays live), ✕ or a swipe down on the header closes it.
 */
export function ScanReviewSheet({
  roomId, scan, open, onOpenChange, canAutoOpen, onReplaceFurniture,
}: {
  roomId: string;
  scan: RoomScan | null | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The room is loaded and nothing else (the tour) holds the screen: the first-visit opening may happen. */
  canAutoOpen: boolean;
  /** «Almashtiriladi» on an owned furniture piece: the page opens its catalog picker. */
  onReplaceFurniture: (id: string) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const furniture = useRoomStore((s) => s.furniture);
  const washers = useRoomStore((s) => s.washers);
  const scanBoxes = useRoomStore((s) => s.designState.scanBoxes);
  const catalog = useRoomStore((s) => s.catalogFurniture);
  const touchY = useRef<number | null>(null);
  const hasObjects = (scan?.objects?.length ?? 0) > 0;
  const analysis = scan?.finish_analysis ?? null;
  const equipment = useMemo(() => equipmentSummary(analysis?.equipment), [analysis]);
  // «Devor va pol» rows kept (ticked = in existingFinish): the add button counts them with the furniture.
  const finishTicked = useRoomStore((s) => {
    const ef = s.designState.existingFinish;
    if (!analysis || !ef) return 0;
    return Object.keys(analysis.walls ?? {}).filter((k) => ef.walls[k]).length + (analysis.floor && ef.floor ? 1 : 0);
  });
  const objectsPending = hasObjects && scan?.review_done !== true;
  const finishPending = !!analysis && scan?.finish_review_done !== true;
  const checkKeys = openChecks(scan?.checks).map(checkKey).join("|");
  usePendingFinishPoll(roomId, scan);

  // Each open question opens the sheet by itself once: a scan with objects nobody has answered yet,
  // and a finish analysis not reviewed yet (keyed on analyzed_at, so a new one asks again).
  const autoOpened = useRef<Set<string>>(new Set());
  // This opening is the first-visit one (not the ⋮ row): closing it answers the question too.
  const openedByItself = useRef(false);
  useEffect(() => { if (!open) openedByItself.current = false; }, [open]);
  useEffect(() => {
    if (!canAutoOpen) return;
    const reasons = [
      ...(objectsPending ? [`${roomId}:objects`] : []),
      ...(finishPending ? [`${roomId}:finish:${analysis!.analyzed_at}`] : []),
      // An open check of the scan (a curtain? wallpaper?) asks once too.
      ...(checkKeys ? [`${roomId}:checks:${checkKeys}`] : []),
    ];
    if (!reasons.some((r) => !autoOpened.current.has(r))) return;
    for (const r of reasons) autoOpened.current.add(r);
    // Already open from the ⋮ row (an analysis landing under it): it now asks the question as well.
    openedByItself.current = true;
    onOpenChange(true);
  }, [canAutoOpen, roomId, objectsPending, finishPending, analysis, checkKeys, onOpenChange]);

  // The scan went away under the sheet: nothing left to review.
  useEffect(() => { if (open && !scan) onOpenChange(false); }, [open, scan, onOpenChange]);

  const shown = open && !!scan;
  const { data, isLoading, isError } = useQuery({
    // The analysis re-types chairs (chair_kind): a new one asks for the matches again.
    queryKey: ["scan-matches", roomId, analysis?.analyzed_at ?? null],
    queryFn: () => getScanMatches(roomId),
    enabled: shown && hasObjects,
    staleTime: 60_000,
  });

  const taken = useMemo(() => takenIndices(furniture, washers, scanBoxes), [furniture, washers, scanBoxes]);
  const items = useMemo(() => (data?.items ?? []).filter((it) => !isTaken(it, taken)), [data, taken]);

  const [lines, setLines] = useState<Record<number, LineState>>({});
  // Another room of the flat: its own scan indices (declared before the fill below, which then runs on {}).
  useEffect(() => { setLines({}); }, [roomId]);
  useEffect(() => {
    if (!data) return;
    setLines((prev) => {
      const next = { ...prev };
      for (const it of data.items) {
        if (next[it.index]) continue;
        const furnitureId = it.match?.furniture_id ?? null;
        // No model of its size (generic): a plain box of the scanned size, ticked — not a wrong product.
        const box = it.kind === "furniture" && it.generic === true && furnitureId === null;
        next[it.index] = { checked: (it.default_checked || box) && importable(it, furnitureId, box), furnitureId, expanded: false, ...(box ? { box } : {}) };
      }
      return next;
    });
  }, [data]);

  const lineOf = (it: ScanMatchItem): LineState =>
    lines[it.index] ?? { checked: false, furnitureId: it.match?.furniture_id ?? null, expanded: false };
  const ticked = items.filter((it) => { const st = lineOf(it); return st.checked && importable(it, st.furnitureId, st.box); });

  const ownedFurniture = furniture.filter((f) => f.owned === true);
  const ownedWashers = washers.filter((w) => w.owned === true);
  const hasOwned = ownedFurniture.length + ownedWashers.length > 0;

  /** Closes the sheet and records the answers: the objects one (`objects`, with `imported`) and the
   *  finish one whenever it is still open. */
  const review = (imported: boolean, objects = true) => {
    openedByItself.current = false;
    onOpenChange(false);
    if (!objects && !finishPending) return;
    const finish = finishPending;
    // One after the other: both answers rewrite the same room_scan JSON, so together they could drop a flag.
    (async () => {
      if (objects) await markScanReviewed(roomId, imported);
      if (finish) await markFinishReviewed(roomId);
    })()
      .then(() => queryClient.invalidateQueries({ queryKey: ["room", roomId] }))
      .catch(() => { /* the question comes back next visit; anything imported stays (never offered twice) */ });
  };

  // ✕ / swipe: on the first-visit opening it counts as «Keyinroq», so the sheet does not come back every visit.
  const close = () => {
    if (openedByItself.current && (objectsPending || finishPending)) review(false, objectsPending);
    else onOpenChange(false);
  };

  const addToRoom = () => {
    const st = useRoomStore.getState();
    const entries = buildScanEntries(
      items, ticked.map((it) => {
        const l = lineOf(it);
        return { index: it.index, furnitureId: l.furnitureId, ...(l.machine ? { machine: l.machine } : {}), ...(l.box && !l.furnitureId ? { box: true as const } : {}) };
      }),
      catalog, nanoid, takenIndices(st.furniture, st.washers, st.designState.scanBoxes), st.ceilingHeight,
    );
    if (items.length > 0) st.importScanItems(entries);
    // Only the old finish confirmed: the objects are answered as not imported (no «tayyor» from nothing).
    review(ticked.length > 0, items.length > 0);
  };

  const pickFurniture = (id: string, c: OwnedStatus) => {
    if (c === "replaced") onReplaceFurniture(id);
    else useRoomStore.getState().setOwnedFurnitureChoice(id, c);
  };
  const pickWasher = (id: string, c: OwnedStatus) => {
    if (c === "replaced") useRoomStore.getState().replaceOwnedWasher(id);
    else useRoomStore.getState().setOwnedWasherChoice(id, c);
  };
  // «Xonaga qo'shish» confirms the found objects and the old finish together.
  // Not while the found objects are loading: the finish-only button must not stand in for them.
  const hasFooter = items.length > 0 || (!!analysis && !(isLoading && hasObjects));
  const furnitureName = (f: PlacedFurniture) =>
    f.name ?? catalog.find((c) => c.id === f.furniture_id)?.name_uz ?? t("studio.scan_review.furniture_fallback");

  return (
    <div
      data-testid="scan-review-sheet"
      data-radial-exempt=""
      role="dialog"
      aria-modal="false"
      aria-labelledby="scan-review-title"
      aria-hidden={!shown}
      className={`fixed inset-x-0 bottom-0 z-50 w-full rounded-t-3xl shadow-2xl transition-transform duration-300 ease-in-out overflow-hidden flex flex-col bg-white ${shown ? "translate-y-0" : "translate-y-full pointer-events-none"}`}
    >
      <div
        className="shrink-0 relative flex items-center justify-between pl-5 pr-2 pt-3 pb-1 touch-none"
        onTouchStart={(e) => { touchY.current = e.touches[0]?.clientY ?? null; }}
        onTouchEnd={(e) => {
          const start = touchY.current;
          touchY.current = null;
          const end = e.changedTouches[0]?.clientY;
          if (start != null && end != null && end - start >= SWIPE_CLOSE_PX) close();
        }}
      >
        <span aria-hidden="true" className="absolute left-1/2 top-1.5 -translate-x-1/2 w-10 h-1 rounded-full bg-gray-200" />
        <h2 id="scan-review-title" className="text-[16px] font-extrabold text-gray-900">{t("studio.scan_review.title")}</h2>
        <button
          onClick={close}
          aria-label={t("common.yopish")}
          className="w-9 h-9 rounded-full bg-[#F3F4F6] flex items-center justify-center text-gray-500"
        >
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M1 1l12 12M13 1L1 13" />
          </svg>
        </button>
      </div>
      {shown && (
        <>
          <div className={`max-h-[60vh] min-h-0 overflow-y-auto overscroll-contain px-4 pt-1 ${hasFooter ? "pb-2" : "pb-[max(12px,env(safe-area-inset-bottom))]"}`}>
            {scan && <ScanCheckCards roomId={roomId} checks={scan.checks} />}
            {isLoading && hasObjects && <p className="py-4 text-[13px] text-gray-500">{t("common.yuklanmoqda")}</p>}
            {isError && <p className="py-4 text-[13px] text-gray-500">{t("studio.scan_review.load_error")}</p>}
            {data && items.length === 0 && !hasOwned && (
              <p className="py-4 text-[13px] text-gray-500">{t("studio.scan_review.all_added")}</p>
            )}
            {items.length > 0 && groupByCategory(items).map((group) => {
              const first = group[0];
              const title = first.kind === "unrecognised"
                ? t("studio.scan_review.group_unrecognised")
                : t(`studio.skan.kategoriya.${first.category}`, { defaultValue: first.label });
              const id = `scan-review-group-${first.kind === "unrecognised" ? "unrecognised" : first.category}`;
              return (
                <section key={id} aria-labelledby={id} className="pt-2 first:pt-0">
                  <h3 id={id} className="flex items-center gap-1.5 pt-1 text-[12px] font-bold text-gray-500">
                    {title}
                    <span className="min-w-[18px] px-1 rounded-full bg-gray-100 text-center text-[11px] font-semibold text-gray-500">{group.length}</span>
                  </h3>
                  <ul className="divide-y divide-gray-100">
                    {group.map((it) => (
                      <FoundLine
                        key={it.index}
                        it={it}
                        st={lineOf(it)}
                        onChange={(next) => setLines((prev) => ({ ...prev, [it.index]: next }))}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
            {hasOwned && (
              <section aria-labelledby="scan-review-owned" className="mt-3">
                <h3 id="scan-review-owned" className="text-[13px] font-extrabold text-gray-500 uppercase tracking-wide">{t("studio.scan_review.owned")}</h3>
                <ul className="divide-y divide-gray-100">
                  {ownedFurniture.map((f) => (
                    <OwnedLine key={f.id} name={furnitureName(f)} status={ownedStatus(f)!} onPick={(c) => pickFurniture(f.id, c)} />
                  ))}
                  {ownedWashers.map((w) => (
                    <OwnedLine key={w.id} name={t(`studio.scan_review.machine.${w.kind ?? "washer"}`)} status={ownedStatus(w)!} onPick={(c) => pickWasher(w.id, c)} />
                  ))}
                </ul>
              </section>
            )}
            {equipment.length > 0 && (
              // What RoomPlan has no category for, seen by the vision call: drawn as the owner's own, never priced.
              <section aria-labelledby="scan-review-equipment" data-testid="scan-review-equipment" className="mt-3">
                <h3 id="scan-review-equipment" className="text-[13px] font-extrabold text-gray-500 uppercase tracking-wide">{t("studio.scan_review.equipment_title")}</h3>
                <p className="mt-1 text-[14px] font-semibold text-gray-900">
                  {equipment.map((e) => `${t(`studio.skan.jihoz.${e.type}`, { defaultValue: e.label })} × ${e.count}`).join(" · ")}
                </p>
                <p className="text-[12px] text-gray-500">{t("studio.scan_review.equipment_note")}</p>
              </section>
            )}
            {scan && <ScanFinishSection roomId={roomId} scan={scan} />}
          </div>
          {hasFooter && (
            <div className="shrink-0 flex gap-2 px-4 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] border-t border-gray-100">
              {items.length > 0 && (
                <button
                  onClick={() => review(false)}
                  className="flex-1 h-11 rounded-xl border border-gray-200 bg-white text-[14px] font-bold text-gray-700"
                >
                  {t("studio.scan_review.later")}
                </button>
              )}
              <button
                onClick={addToRoom}
                disabled={items.length > 0 ? ticked.length + finishTicked === 0 : !analysis}
                className="flex-[2] h-11 rounded-xl bg-[#2E5BFF] text-[14px] font-bold text-white disabled:opacity-40"
              >
                {items.length > 0 ? t("studio.scan_review.add", { n: ticked.length + finishTicked }) : t("studio.scan_review.finish.add")}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
