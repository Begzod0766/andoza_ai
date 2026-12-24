import { useState } from "react"
import { useTranslation } from "react-i18next";
import { formatDecimal } from "@/lib/utils";
import { useRoomStore, type WallElement } from "@/store/roomStore";

/** The −/+ limits for an opening's size, mm. One table for «Xona sozlamalari» and the opening's own
 *  sheet (2026-12-09), so the two can never let a window grow to different sizes. */
export const OPENING_LIMITS = {
  width: { min: 400, max: 3000, step: 100 },
  height: { min: 400, max: 3000, step: 100 },
  // The absolute bound is the highest ceiling a room may have (6.0 m) less a minimum opening; the real bound is
  // the room's own ceiling — see windowSillMaxMm. A clerestory window sits ~3.6 m up in a 4.4 m room (prod,
  // 2026-12-11); the old 2000 cap made «+» drop such a window to 2.0 m.
  sill: { min: 0, max: 5700, step: 100 },
} as const;

/** The highest sill a window of [heightMm] may have under a [ceilingMm] ceiling, mm: its top stays under the
 *  ceiling, and never above OPENING_LIMITS.sill.max. */
export function windowSillMaxMm(ceilingMm: number, heightMm: number): number {
  return Math.max(0, Math.min(OPENING_LIMITS.sill.max, ceilingMm - heightMm));
}

/** One −/+ press: a step toward the limit, but never a jump past it from a value already outside it (a scanned
 *  window can start above the limit the steppers would allow; «+» must not pull it down). */
export function stepValue(value: number, dir: -1 | 1, min: number, max: number, step: number): number {
  return dir > 0
    ? Math.max(value, Math.min(max, value + step))
    : Math.min(value, Math.max(min, value - step));
}

export function MiniStepper({
  label, value, onChange, min, max, step,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null)
  const invalid = draft !== null && (!/^\d+$/.test(draft) || +draft < min || +draft > max)
  function commit() {
    if (draft !== null && !invalid && +draft !== value) onChange(+draft)
    setDraft(null)
  }
  return (
    <div className="flex items-center gap-1">
      <button
        disabled={value <= min}
        onClick={() => onChange(stepValue(value, -1, min, max, step))}
        aria-label={t('studio.shared.decrease', { label })}
        className="w-11 h-11 rounded-full bg-[#EDEEF1] text-gray-600 text-base font-bold flex items-center justify-center leading-none"
      >
        −
      </button>
      {draft === null ? <button type="button" className="min-h-11 w-[72px] rounded-xl border border-slate-200 bg-white text-[13px] font-bold text-slate-900 tabular-nums"
        aria-label={t('studio.opening.edit_mm', { label, value })} onClick={() => setDraft(String(value))}>
        {formatDecimal(value / 1000, value % 10 ? 3 : 2)} m
      </button> : <label className="flex w-[72px] flex-col items-center text-[11px] text-slate-700">
        <input autoFocus inputMode="numeric" aria-label={label} aria-invalid={invalid} value={draft}
          onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={e => {
            e.stopPropagation()
            if (e.key === 'Escape') { e.preventDefault(); setDraft(null) }
            if (e.key === 'Enter') { e.preventDefault(); if (!invalid) commit() }
          }}
          className="h-9 w-full rounded-lg border border-blue-500 bg-white text-center text-base text-slate-900 aria-invalid:border-red-600" />
        <span className={invalid ? 'text-red-700' : ''}>{invalid ? min + '–' + max : t('studio.furn.mm_label')}</span>
      </label>}
      <button
        disabled={value >= max}
        onClick={() => onChange(stepValue(value, 1, min, max, step))}
        aria-label={t('studio.shared.increase', { label })}
        className="w-11 h-11 rounded-full bg-[#EDEEF1] text-gray-600 text-base font-bold flex items-center justify-center leading-none"
      >
        +
      </button>
    </div>
  );
}

/**
 * Width, height and — for a window — the sill: the steppers both «Xona sozlamalari» and the opening's own
 * sheet show. They write through the store's `updateElement`, so the 3D, undo/redo and the estimate follow
 * from either place alike.
 *
 * `inline`: the settings sheet's compact columns (label above each stepper). `rows`: one labelled row each,
 * for the opening's own sheet.
 */
export function OpeningSizeSteppers({
  wallId, el, variant = "inline", labelPrefix,
}: {
  wallId: string;
  el: WallElement;
  variant?: "inline" | "rows";
  labelPrefix?: string;
}) {
  const { t } = useTranslation();
  const updateElement = useRoomStore((s) => s.updateElement);
  const ceilingHeight = useRoomStore((s) => s.ceilingHeight);
  const isWindow = el.type === "deraza";
  const sillLim = { ...OPENING_LIMITS.sill, max: windowSillMaxMm(ceilingHeight, el.height) };
  const fields = [
    { key: "width", short: t('studio.room_settings.width'), label: t('studio.room_settings.width'), value: el.width,
      set: (v: number) => updateElement(wallId, el.id, { width: v }), lim: OPENING_LIMITS.width },
    { key: "height", short: t('studio.room_settings.height'), label: t('studio.room_settings.height'), value: el.height,
      set: (v: number) => updateElement(wallId, el.id, { height: v }), lim: { ...OPENING_LIMITS.height, max: Math.min(OPENING_LIMITS.height.max, ceilingHeight - el.sill_height) } },
    ...(isWindow ? [{ key: "sill", short: t('studio.room_settings.sill_short'), label: t('studio.room_settings.sill'), value: el.sill_height,
      set: (v: number) => updateElement(wallId, el.id, { sill_height: v }), lim: sillLim }] : []),
  ];

  if (variant === "rows") {
    return (
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,176px),1fr))] gap-1 rounded-2xl bg-slate-50 p-1">
        {fields.map((f) => (
          <div key={f.key} className="flex flex-wrap items-center justify-between gap-1 px-1 py-1">
            <span className="text-[14px] font-semibold text-gray-800">{f.label}</span>
            <MiniStepper label={labelPrefix ? `${labelPrefix}, ${f.label}` : f.label} value={f.value} onChange={f.set} {...f.lim} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex gap-3 flex-wrap">
      {fields.map((f) => (
        <div key={f.key} className="flex flex-col gap-0.5">
          <span className="text-[10px] text-muted font-semibold uppercase tracking-wide">{f.short}</span>
          <MiniStepper label={labelPrefix ? `${labelPrefix}, ${f.label}` : f.label} value={f.value} onChange={f.set} {...f.lim} />
        </div>
      ))}
    </div>
  );
}
