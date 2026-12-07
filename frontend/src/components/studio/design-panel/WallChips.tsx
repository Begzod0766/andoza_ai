import { useTranslation } from "react-i18next";
import { wallNumber } from "@/lib/wallLabel";

/**
 * A wall picked with the app's chips, one per wall («Devor A»…), instead of the OS's native select, which came
 * up oversized in the phone's sheet (phone QA 2026-12-07). Used by the radiator and the riser. They wrap on a
 * room with many walls.
 */
export function WallChips({ label, walls, value, onPick }: {
  /** The group's name, said above the chips and to a screen reader. */
  label: string;
  walls: readonly { id: string }[];
  value: string | null;
  onPick: (wallId: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div>
      <span className="mb-1 block text-[11px] text-ink-muted">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
        {walls.map((w) => {
          const active = w.id === value;
          return (
            <button
              key={w.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => { if (!active) onPick(w.id); }}
              className={`min-h-[32px] px-3 rounded-full border-2 text-xs font-semibold transition-colors ${
                active ? "border-brand bg-brand/10 text-ink" : "border-line text-ink-muted hover:border-brand/40"
              }`}
            >
              {t("studio.dp.rad_wall", { wall: wallNumber(w.id) })}
            </button>
          );
        })}
      </div>
    </div>
  );
}
