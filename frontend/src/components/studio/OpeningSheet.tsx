import { MAX_SWING } from "@/lib/doorKinds";
import { DoorModelPicker, localizedDoorName } from "./DoorModelPicker";
import { doorModelId } from "@/lib/doorModel";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRoomStore } from "@/store/roomStore";
import { wallNumber } from "@/lib/wallLabel";
import { OpeningSizeSteppers } from "./OpeningSizeSteppers";
import { ShopOpeningPicker } from "./ShopOpeningPicker";
import type { OpeningSel } from "./WallOpenings";
import { doorStyle } from "@/lib/doorStyles";
import { resolveWindowStyle } from "@/lib/windowStyles";

/** How far down a drag on the header has to go to close the sheet (DesignPanelDock's figure). */
const SWIPE_CLOSE_PX = 60;

/**
 * A held door or window's own bottom sheet (owner's design, 2026-12-09): "Deraza · Devor C", its size
 * steppers — the very ones «Xona sozlamalari» shows (OpeningSizeSteppers) — and «Ko'chirish» / «O'chirish».
 *
 * Built like the design panels' sheet (#511, DesignPanelDock): the 3D remains visible above it and
 * the opening keeps changing in view; ✕ or a swipe down on the header closes it. Below the size, the
 * shops' doors or windows that fit it («Do'kondan tanlang», ShopOpeningPicker, 2026-12-14). Kept short (≤ 45vh) so on
 * a 375×812 phone the opening it edits is not hidden under it.
 */
export function OpeningSheet({
  sel, onClose, onMove, onPickStyle,
}: {
  sel: OpeningSel | null;
  onClose: () => void;
  /** Starts the existing move mode for the opening (select + arm). */
  onMove: (sel: OpeningSel) => void;
  /** «Turi»: opens the ring of designs for this opening — the one a tap used to open. */
  onPickStyle?: (sel: OpeningSel) => void;
}) {
  const { t } = useTranslation();
  const updateElement = useRoomStore(s => s.updateElement);
  const removeElement = useRoomStore((s) => s.removeElement);
  const el = useRoomStore((s) => {
    if (!sel) return undefined;
    return s.geometry.walls.find((w) => w.id === sel.wallId)?.elements.find((e) => e.id === sel.elId);
  });
  const touchY = useRef<number | null>(null);

  // The opening went away under the sheet (an undo, a delete from the room settings): nothing left to edit.
  const [confirm, setConfirm] = useState(false);
  const [level, setLevel] = useState(1);
  const hasModels = useRoomStore(s => s.catalogFurniture.some(f => f.category === 'eshik' && f.store_id && f.glb_url))
  useEffect(() => { setConfirm(false); setLevel(1) }, [sel?.wallId, sel?.elId])
  useEffect(() => {
    if (!sel) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        if (confirm) setConfirm(false)
        else onClose()
      }
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [sel, confirm, onClose])
  const gone = sel != null && el == null;
  useEffect(() => { if (gone) onClose(); }, [gone, onClose]);

  const open = sel != null && el != null;
  const kind = !el ? "" : el.type === "eshik" ? t("studio.shared.eshik")
    : el.type === "balkon" ? t("studio.shared.balkon_eshigi") : t("studio.shared.deraza");

  // The design it has now, named as its ring names it.
  // A shop's door or window picked for it (ShopOpeningPicker) is named as the shop's product.
  const sliding = el?.doorKind === "sliding" || el?.doorKind === "double_sliding";
  const angle = el?.openAngle ?? 0;
  const modelId = doorModelId(el?.styleId);
  const modelName = useRoomStore(s => modelId ? s.catalogFurniture.find(f => f.id === modelId)?.name_uz : undefined);
  const styleName = modelName ? localizedDoorName(modelName, t) : !el ? "" : el.shopMaterialId ? t("studio.dokondan_tanlang")
    : el.type === "eshik" ? doorStyle(el.styleId).label : t(resolveWindowStyle(el).labelKey);

  return (
    <>
    {open && <div aria-hidden="true" className="fixed inset-0 z-40 touch-none bg-black/15"
      onPointerDown={e => e.stopPropagation()} onClick={onClose} />}
    <div
      data-testid="opening-sheet"
      data-level={level}
      ref={node => { if (node) node.inert = !open }}
      data-radial-exempt=""
      role="dialog"
      aria-modal="false"
      aria-labelledby="opening-sheet-title"
      aria-hidden={!open}
      className={`studio-panel studio-dock opening-panel fixed inset-x-0 bottom-0 z-50 w-full max-h-[45vh] rounded-t-3xl shadow-2xl transition-transform duration-300 ease-in-out overflow-hidden flex flex-col bg-white ${open ? 'translate-y-0' : 'translate-y-full pointer-events-none'}`}
    >
      <div
        data-testid="opening-sheet-handle"
        className="shrink-0 relative flex items-center justify-between pl-5 pr-2 pt-3 pb-1 touch-none"
        onTouchStart={(e) => { touchY.current = e.touches[0]?.clientY ?? null; }}
        onTouchEnd={(e) => {
          const start = touchY.current;
          touchY.current = null;
          const end = e.changedTouches[0]?.clientY;
          if (start == null || end == null) return
          if (end - start >= SWIPE_CLOSE_PX) {
            if (level === 2) setLevel(1)
            else onClose()
          } else if (start - end >= SWIPE_CLOSE_PX) setLevel(Math.min(2, level + 1))
        }}
      >
        <button type="button" className="absolute left-1/2 -translate-x-1/2 flex h-11 w-11 flex-col items-center justify-center text-slate-500 lg:hidden"
          aria-label={t('studio.opening.resize_panel')} onClick={() => setLevel((level + 1) % 3)}>
          <span className="h-1 w-10 rounded-full bg-slate-300" />
          <span aria-hidden="true">{level === 2 ? '⌄' : '⌃'}</span>
        </button>
        <h2 id="opening-sheet-title" className="max-w-[42%] text-sm font-bold leading-tight text-gray-900 lg:max-w-none lg:text-base">
          {open ? t("studio.opening.sheet_title", { kind, wall: t("studio.shared.wall_n", { id: wallNumber(sel.wallId) }) }) : ""}
        </h2>
        <button
          onClick={onClose}
          aria-label={t("common.yopish")}
          className="w-11 h-11 rounded-full bg-[#F3F4F6] flex items-center justify-center text-gray-500"
        >
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M1 1l12 12M13 1L1 13" />
          </svg>
        </button>
      </div>
      {open && (
        <>
        <div key={sel.elId} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2 sm:px-4 pt-1 pb-[max(12px,env(safe-area-inset-bottom))]">
          {onPickStyle && (
            <button
              onClick={() => onPickStyle(sel)}
              className="w-full mb-2 flex items-center justify-between h-11 px-4 rounded-2xl bg-[#F9FAFB] text-left"
            >
              <span className="text-[14px] font-semibold text-gray-800">{t("studio.room_settings.type")}</span>
              <span className="flex items-center gap-1.5 text-[13px] font-bold text-[#2E5BFF]">
                {styleName}
                <svg width="8" height="12" viewBox="0 0 8 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M1.5 1l5 5-5 5" />
                </svg>
              </span>
            </button>
          )}
          <OpeningSizeSteppers wallId={sel.wallId} el={el} variant="rows" />
          {el.type === "eshik" && !el.bare && el.doorKind !== "opening" && <>
            <label className="flex items-center gap-3 px-2 text-sm font-semibold text-gray-800">
              <span>{t(sliding ? "studio.door.slide_amount" : "studio.door.open_angle")}</span>
              <input type="range" min={0} max={MAX_SWING} step={1} value={angle}
                aria-label={t(sliding ? "studio.door.slide_amount" : "studio.door.open_angle")}
                aria-valuetext={sliding ? Math.round(angle * 100 / MAX_SWING) + "%" : angle + "°"}
                className="h-11 min-w-0 flex-1 accent-blue-600"
                onChange={e => updateElement(sel.wallId, el.id, { openAngle: Number(e.target.value) })} />
              <span className="w-12 text-right tabular-nums">{sliding ? Math.round(angle * 100 / MAX_SWING) + "%" : angle + "°"}</span>
            </label>
            <div className="flex gap-1">
              {(sliding ? [0, 25, 50, 75, 100] : [0, 45, 90, MAX_SWING]).map(n => {
                const value = sliding ? Math.round(n * MAX_SWING / 100) : n
                return <button key={n} type="button" className="min-h-11 flex-1 rounded-xl bg-slate-100 text-sm font-semibold text-slate-700 aria-pressed:bg-blue-600 aria-pressed:text-white"
                  aria-pressed={angle === value} onClick={() => updateElement(sel.wallId, el.id, { openAngle: value })}>{n}{sliding ? '%' : '°'}</button>
              })}
            </div>
            <DoorModelPicker wallId={sel.wallId} el={el} />
          </>}
          <ShopOpeningPicker wallId={sel.wallId} el={el} hideEmpty={hasModels && el.type === 'eshik' && !el.bare && el.doorKind !== 'opening'} />
        </div>
        <footer className="shrink-0 border-t border-slate-200 bg-white p-2 pb-[max(8px,env(safe-area-inset-bottom))]">
          {confirm && <p role="alert" className="mb-2 text-center text-sm font-medium text-slate-900">{t('studio.opening.confirm_delete', { kind })}</p>}
          <div className="flex gap-2">
            <button
              onClick={() => { if (confirm) return setConfirm(false); onMove(sel); onClose(); }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-11 rounded-xl border border-gray-200 bg-white text-[14px] font-bold text-[#2E5BFF]"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14M5 12l4-4M5 12l4 4M19 12l-4-4M19 12l-4 4" />
              </svg>
              {confirm ? t("common.bekor") : t("common.kochirish")}
            </button>
            <button
              onClick={() => { if (!confirm) return setConfirm(true); removeElement(sel.wallId, sel.elId); onClose(); }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-11 rounded-xl bg-red-50 text-[14px] font-bold text-[#E5484D]"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
              </svg>
              {t("common.ochirish")}
            </button>
            {!confirm && <button type="button" className="h-11 flex-1 rounded-xl bg-blue-600 text-sm font-semibold text-white" onClick={onClose}>{t('studio.three_d.siljitish_tayyor')}</button>}
          </div>
        </footer>
        </>
      )}
    </div>
    </>
  );
}
