import { formatUZS } from "@/lib/utils"
import i18n from "@/i18n"

export function Swatch({ color, label }: { color: string; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-5 w-5 rounded-full border border-black/10" style={{ backgroundColor: color }} aria-hidden="true" />
      {label && <span className="text-xs text-gray-600">{label}</span>}
    </span>
  )
}

const UNIT_KEYS = { rulon: "ai.birlik_rulon", m2: "ai.birlik_m2", dona: "ai.birlik_dona", litr: "ai.birlik_litr" } as const

/** A shop product the design chose (spec 2026-12-18): its picture, name, shop and price, as furniture is shown. */
export function ShopLine({ name, storeName, price, unit, imageUrl, color }: {
  name: string; storeName?: string | null; price?: number | null; unit?: string | null; imageUrl?: string | null; color?: string
}) {
  const unitKey = unit && unit in UNIT_KEYS ? UNIT_KEYS[unit as keyof typeof UNIT_KEYS] : undefined
  return (
    <span className="mt-1 flex items-center gap-2" data-testid="ai-shop-line">
      {imageUrl
        ? <img src={imageUrl} alt="" className="h-10 w-10 flex-none rounded-lg border border-black/10 object-cover" />
        : <span className="h-10 w-10 flex-none rounded-lg border border-black/10" style={{ backgroundColor: color ?? "#e5e7eb" }} aria-hidden="true" />}
      <span className="min-w-0">
        <span className="block truncate text-xs font-semibold text-gray-900">{name}</span>
        <span className="block truncate text-[11px] text-gray-600">
          {[storeName, price ? `${formatUZS(price)}${unitKey ? ` / ${i18n.t(unitKey)}` : ""}` : null].filter(Boolean).join(" · ")}
        </span>
      </span>
    </span>
  )
}
