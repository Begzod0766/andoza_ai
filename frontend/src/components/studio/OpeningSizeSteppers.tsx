import { useTranslation } from "react-i18next";
import { formatDecimal } from "@/lib/utils";
import { useRoomStore, type WallElement } from "@/store/roomStore";

/** The −/+ limits for an opening's size, mm. One table for «Xona sozlamalari» and the opening's own
 *  sheet (2026-12-09), so the two can never let a window grow to different sizes. */
export const OPENING_LIMITS = {
  width: { min: 400, max: 3000, step: 100 },
  height: { min: 400, max: 3000, step: 100 },
  sill: { min: 0, max: 2000, step: 100 },
} as const;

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
  return (
    <div className="flex items-center gap-1.5">
      <button
        onClick={() => onChange(Math.max(min, value - step))}
        aria-label={t('studio.shared.decrease', { label })}
        className="w-11 h-11 rounded-full bg-[#EDEEF1] text-gray-600 text-base font-bold flex items-center justify-center leading-none"
      >
        −
      </button>
      <span className="text-[12px] font-bold text-gray-800 w-12 text-center tabular-nums">
        {formatDecimal(value / 1000, 2)} m
      </span>
      <button
        onClick={() => onChange(Math.min(max, value + step))}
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
  wallId, el, variant = "inline",
}: {
  wallId: string;
  el: WallElement;
  variant?: "inline" | "rows";
}) {
  const { t } = useTranslation();
  const updateElement = useRoomStore((s) => s.updateElement);
  const isWindow = el.type === "deraza";
  const fields = [
    { key: "width", short: t('studio.room_settings.width'), label: t('studio.room_settings.width'), value: el.width,
      set: (v: number) => updateElement(wallId, el.id, { width: v }), lim: OPENING_LIMITS.width },
    { key: "height", short: t('studio.room_settings.height'), label: t('studio.room_settings.height'), value: el.height,
      set: (v: number) => updateElement(wallId, el.id, { height: v }), lim: OPENING_LIMITS.height },
    ...(isWindow ? [{ key: "sill", short: t('studio.room_settings.sill_short'), label: t('studio.room_settings.sill'), value: el.sill_height,
      set: (v: number) => updateElement(wallId, el.id, { sill_height: v }), lim: OPENING_LIMITS.sill }] : []),
  ];

  if (variant === "rows") {
    return (
      <div className="bg-[#F9FAFB] rounded-2xl px-4">
        {fields.map((f) => (
          <div key={f.key} className="flex items-center justify-between py-1.5 border-b border-[#EDEEF1] last:border-0">
            <span className="text-[14px] font-semibold text-gray-800">{f.label}</span>
            <MiniStepper label={f.label} value={f.value} onChange={f.set} {...f.lim} />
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
          <MiniStepper label={f.label} value={f.value} onChange={f.set} {...f.lim} />
        </div>
      ))}
    </div>
  );
}
