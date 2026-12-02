import { useTranslation } from "react-i18next";

const round = "flex h-12 min-w-12 items-center justify-center gap-2 rounded-full shadow-lg ring-1 transition-colors md:px-4";
/** The phone's header row (spec 2026-12-01): 44 px, icon only, beside the header's own 40 px buttons. */
const roundCompact = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-md ring-1 transition-colors";
const on = "bg-brand text-white ring-brand/40";
const off = "bg-card/95 text-accent ring-line";

/** The cameras button at the canvas's bottom-left; its name shows beside the icon from md up. */
export function CameraButton({ active, expanded, onClick, tourId, compact = false }: { active: boolean; expanded: boolean; onClick: () => void; tourId?: string; compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <button onClick={onClick} data-tour={tourId} title={t("studio.three_d.kameralar")} aria-label={t("studio.three_d.kameralar")}
      aria-expanded={expanded} className={`${compact ? roundCompact : round} ${active ? on : off}`}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 8.5A1.5 1.5 0 0 1 4.5 7h2L8 5h8l1.5 2h2A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" />
        <circle cx="12" cy="12.5" r="3.5" />
      </svg>
      {!compact && <span className="hidden text-sm font-semibold md:inline" aria-hidden="true">{t("studio.three_d.kameralar")}</span>}
    </button>
  );
}

/**
 * The lock: while it is on, taps and holds in the 3D view open nothing, so the room can be
 * turned without a menu popping up. From md up it says so in words ("Tahrirlash: yopiq").
 */
/** `tourVariant`: the tour's text for it — "restored" while the tour holds a lock it lifted. */
export function LockButton({ locked, onClick, className = "", tourId, tourVariant, compact = false }: { locked: boolean; onClick: () => void; className?: string; tourId?: string; tourVariant?: string; compact?: boolean }) {
  const { t } = useTranslation();
  const action = locked ? t("studio.three_d.tahrirlashni_yoqish") : t("studio.three_d.tahrirlashni_qulflash");
  return (
    <button onClick={onClick} data-tour={tourId} data-tour-variant={tourVariant} title={action} aria-label={action} aria-pressed={locked} className={`${compact ? roundCompact : round} ${locked ? on : off} ${className}`}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="5" y="11" width="14" height="9" rx="2" />
        {locked ? <path d="M8 11V8a4 4 0 0 1 8 0v3" /> : <path d="M8 11V8a4 4 0 0 1 7.5-1.9" />}
      </svg>
      {!compact && <span className="hidden text-sm font-semibold md:inline" aria-hidden="true">
        {locked ? t("studio.three_d.tahrir_yopiq") : t("studio.three_d.tahrir_ochiq")}
      </span>}
    </button>
  );
}

/**
 * The AI designer, beside the move-rooms button at the foot of the 3D view —
 * it came out of the ⋮ menu at the user's request (2026-11-22), with the
 * user's own icon. The icon is drawn as a mask in the button's text colour, so
 * it follows the theme like the other icons here instead of a black picture
 * vanishing on the dark card.
 */
export function AiDesignerButton({ onClick, className = "", compact = false, tourId }: { onClick: () => void; className?: string; compact?: boolean; tourId?: string }) {
  const { t } = useTranslation();
  const label = t("ai.builder_title");
  const mask = "url(/icons/ai-designer.png) center / contain no-repeat";
  return (
    <button onClick={onClick} data-tour={tourId} title={label} aria-label={label} className={`${compact ? roundCompact : round} ${off} ${className}`}>
      <span aria-hidden="true" className="block h-6 w-6 bg-current" style={{ mask, WebkitMask: mask }} />
      {!compact && <span className="hidden text-sm font-semibold md:inline" aria-hidden="true">{label}</span>}
    </button>
  );
}
