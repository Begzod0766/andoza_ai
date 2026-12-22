import { useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useWallFocusStore, isWallTarget } from "@/store/wallFocusStore";
import { targetLabel, type WallTargetOption } from "./shared";

/**
 * The walls-and-floor chips at the top of the paint/wallpaper panel. Pointing at a wall's
 * chip (or tabbing to it) lights that wall in the 3D view; pressing it selects the wall and
 * turns the camera to face it. "Hamma devorlar" frames the whole room again.
 */
export function WallTargetChips({ options, value, onSelect }: {
  options: WallTargetOption[];
  value: string;
  onSelect: (key: string) => void;
}) {
  const setHovered = useWallFocusStore((s) => s.setHovered);
  const requestTurn = useWallFocusStore((s) => s.requestTurn);
  const light = (key: string | null) => setHovered(isWallTarget(key) ? key : null);

  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const chosen = value === option.key;
        return (
          <button
            key={option.key}
            type="button"
            aria-pressed={chosen}
            onClick={() => {
              onSelect(option.key);
              if (isWallTarget(option.key)) requestTurn(option.key);
              else if (option.key === "ALL") requestTurn(null);
            }}
            onPointerEnter={() => light(option.key)}
            onPointerLeave={() => light(null)}
            onFocus={() => light(option.key)}
            onBlur={() => light(null)}
            className={`min-h-11 px-3 py-1 rounded-xl text-sm border transition-colors ${
              chosen ? "bg-brand text-white border-brand font-semibold" : "border-line text-ink-muted hover:border-brand/50"
            }`}
          >
            {targetLabel(option)}
          </button>
        );
      })}
    </div>
  );
}

/** Always show where a finish will land, even while the target list is folded. */
export function SurfacePicker(props: Parameters<typeof WallTargetChips>[0]) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const current = props.options.find(o => o.key === props.value) ?? props.options[0];
  const setHovered = useWallFocusStore(s => s.setHovered);
  return (
    <div className="space-y-2">
      <button ref={toggle} type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-line px-3 py-2 text-left text-sm font-semibold text-ink">
        <span>{targetLabel(current)}</span>
        <span className="text-right text-accent">{t("surfacePicker.change")} <span aria-hidden="true">{open ? "⌃" : "⌄"}</span></span>
      </button>
      {open && <WallTargetChips {...props} onSelect={(key) => {
        setHovered(null);
        setOpen(false);
        toggle.current?.focus({ preventScroll: true });
        props.onSelect(key);
      }} />}
    </div>
  );
}
