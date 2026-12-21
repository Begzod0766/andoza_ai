import { useTranslation } from "react-i18next"
import { Check, RotateCcw } from "lucide-react"
import type { AiConceptSet, AiConceptVariant, ConceptKind } from "@/lib/api"
import { formatUZS } from "@/lib/utils"

/**
 * The AI design's three variants (spec 2026-12-18 «AI o'zi chizgan ilhom»): a card each for safe,
 * bold and unexpected, with the picture the AI drew, the idea and a rough price. The cards fill one
 * by one while the set runs; a tap on «Qo'llash» puts that variant in the room. On a phone they
 * scroll sideways, one and a bit cards to the screen.
 */
export function AiConceptCards({ set, appliedKind, onApply, onRetry, disabled }: {
  set: AiConceptSet
  appliedKind: ConceptKind | null
  onApply: (variant: AiConceptVariant) => void
  onRetry: (kind: ConceptKind) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const variants = set.variants.length
    ? set.variants
    : (["safe", "bold", "unexpected"] as const).map((kind) => ({ kind, status: "pending" } as AiConceptVariant))
  return (
    <section aria-label={t("ai.konsepsiyalar")} className="space-y-1.5">
      <p className="text-xs font-semibold text-gray-500">
        {set.status === "running" ? t("ai.konsepsiya_kutish") : t("ai.konsepsiyalar")}
      </p>
      <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1">
        {variants.map((v) => (
          <li key={v.kind} data-kind={v.kind} className="w-[78vw] max-w-[300px] shrink-0 snap-center">
            <ConceptCard variant={v} applied={appliedKind === v.kind} onApply={onApply} onRetry={onRetry} disabled={disabled} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function ConceptCard({ variant: v, applied, onApply, onRetry, disabled }: {
  variant: AiConceptVariant
  applied: boolean
  onApply: (variant: AiConceptVariant) => void
  onRetry: (kind: ConceptKind) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const label = t(`ai.konsepsiya_${v.kind}`)
  const ready = v.status === "ready" && !!v.plan
  return (
    <article
      aria-label={label}
      className={`flex h-full flex-col overflow-hidden rounded-2xl border bg-white shadow-sm ${applied ? "border-[#3B63DE] ring-2 ring-[#3B63DE]/30" : "border-gray-200"}`}
    >
      <div className="relative aspect-[4/3] w-full bg-gray-100">
        {v.image_url ? (
          <img src={v.image_url} alt={v.name ? t("ai.konsepsiya_rasm", { name: v.name }) : label} className="h-full w-full object-cover" loading="lazy" />
        ) : v.status === "failed" ? null : (
          <div data-part="skeleton" className="h-full w-full animate-pulse bg-gradient-to-br from-gray-100 to-gray-200" />
        )}
        <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-bold text-gray-900">{label}</span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        {v.name && <h4 className="break-words text-sm font-bold leading-tight text-gray-900">{v.name}</h4>}
        {v.idea && <p className="break-words text-xs leading-snug text-gray-600">{v.idea}</p>}
        {v.palette?.length > 0 && (
          <span className="flex gap-1" aria-hidden="true">
            {v.palette.slice(0, 4).map((c) => <span key={c} className="h-3 w-3 rounded-full border border-black/10" style={{ background: c }} />)}
          </span>
        )}
        {ready && v.price_uzs != null && (
          <p className="text-xs font-semibold text-gray-800">~{formatUZS(v.price_uzs)}</p>
        )}
        <div className="mt-auto pt-1">
          {ready ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onApply(v)}
              className={`inline-flex w-full items-center justify-center gap-1 rounded-full py-2 text-xs font-semibold transition disabled:opacity-60 ${
                applied ? "bg-[#3B63DE]/10 text-[#2F55D4]" : "bg-gradient-to-br from-[#6C87F2] to-[#3B63DE] text-white"
              }`}
            >
              {applied && <Check size={12} aria-hidden="true" />}
              {applied ? t("ai.konsepsiya_qollangan") : t("ai.konsepsiya_qollash")}
            </button>
          ) : v.status === "failed" ? (
            <div className="space-y-1">
              <p role="alert" className="text-xs text-red-600">{v.error || t("ai.konsepsiya_xato")}</p>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onRetry(v.kind)}
                className="inline-flex w-full items-center justify-center gap-1 rounded-full border border-gray-300 py-2 text-xs font-semibold text-gray-700 disabled:opacity-60"
              >
                <RotateCcw size={12} aria-hidden="true" />
                {t("ai.konsepsiya_qayta")}
              </button>
            </div>
          ) : (
            <p role="status" className="text-xs text-gray-500">
              {v.status === "planning" ? t("ai.konsepsiya_mahsulot") : t("ai.konsepsiya_chizilmoqda")}
            </p>
          )}
        </div>
      </div>
    </article>
  )
}

/** The variants as small pictures in the bar under the room: switch without opening the panel. */
export function AiConceptThumbs({ set, appliedKind, onApply, disabled }: {
  set: AiConceptSet
  appliedKind: ConceptKind | null
  onApply: (variant: AiConceptVariant) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const ready = set.variants.filter((v) => v.status === "ready" && v.plan)
  if (ready.length < 2) return null
  return (
    <div className="flex gap-1.5" role="group" aria-label={t("ai.konsepsiyalar")}>
      {ready.map((v) => (
        <button
          key={v.kind}
          type="button"
          disabled={disabled}
          aria-pressed={appliedKind === v.kind}
          aria-label={t(`ai.konsepsiya_${v.kind}`)}
          onClick={() => onApply(v)}
          className={`h-10 w-10 overflow-hidden rounded-lg border-2 disabled:opacity-60 ${appliedKind === v.kind ? "border-[#3B63DE]" : "border-transparent"}`}
        >
          {v.image_url
            ? <img src={v.image_url} alt="" className="h-full w-full object-cover" />
            : <span className="block h-full w-full" style={{ background: v.palette?.[0] ?? "#eee" }} />}
        </button>
      ))}
    </div>
  )
}
