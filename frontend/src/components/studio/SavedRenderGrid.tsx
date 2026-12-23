import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Check, ChevronDown } from "lucide-react"
import { intlLocale } from "@/i18n"
import type { SavedRender } from "@/lib/api"
import { renderGroups } from "@/lib/renderGroups"
import { AiEstimateNote } from "./AiEstimateNote"

export function SavedRenderGrid({ rows, current, disabled, select, imageUrl }: {
  rows: SavedRender[]
  current?: string
  disabled: boolean
  select: (row: SavedRender) => void
  imageUrl: (url: string) => string
}) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const [native4k, setNative4k] = useState<Set<string>>(() => new Set())
  const groups = renderGroups(rows)
  const selected = groups.find(group => group.items.some(row => row.key === current))
  const visible = expanded ? groups : groups.slice(0, 2)
  if (!expanded && selected && !visible.includes(selected)) visible[1] = selected
  const format = new Intl.DateTimeFormat(intlLocale(), {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  })
  return <section aria-label={t("render.saqlangan")} className="space-y-2">
    <div className="flex min-h-11 items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-gray-900">{t("render.saqlangan")} ({groups.length})</h3>
      {groups.length > 2 && <button type="button" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-semibold text-brand">
        {t(expanded ? "renderExperience.collapse" : "renderExperience.allSaved")}
        <ChevronDown size={16} className={expanded ? "rotate-180" : ""} />
      </button>}
    </div>
    <div className="grid grid-cols-2 gap-3">
      {visible.map(({ key, base, best, items }) => {
        const active = key === selected?.key
        const date = new Date(base.created_at)
        const label = base.lighting ? t(`render.yorugliq.${base.lighting}`, { defaultValue: base.lighting })
          : base.panorama ? "360°" : t("renderExperience.photoFrame")
        return <div key={key} className={`overflow-hidden rounded-2xl border bg-white ${active ? "border-brand ring-1 ring-brand" : "border-gray-200"}`}>
          <button type="button" disabled={disabled} aria-pressed={active}
            aria-label={`${t("render.saqlangan")}: ${date.toLocaleString(intlLocale())} · ${label}`}
            onClick={() => select(items.find(item => item.key === current) ?? best)}
            className="block w-full text-left disabled:opacity-60">
            <div className="relative">
              <img src={imageUrl(best.url)} loading="lazy" alt=""
                onLoad={e => {
                  if (e.currentTarget.naturalWidth >= 3840 && best.kind !== "upscale")
                    setNative4k(prev => new Set(prev).add(best.key))
                }} className="aspect-video w-full bg-gray-100 object-cover" />
              {active && <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-brand text-white ring-2 ring-white"><Check size={16}/></span>}
            </div>
            <div className="p-2">
              <time dateTime={base.created_at} className="block text-xs font-semibold text-gray-900">{format.format(date)}</time>
              <span className="text-xs text-gray-600">{label}{(best.kind === "upscale" || native4k.has(best.key)) && " · 4K"}</span>
            </div>
          </button>
          {active && items.length > 1 && <div className="flex flex-wrap border-t border-gray-100">
            {items.map(item => <button key={item.id} disabled={disabled} type="button" aria-pressed={item.key === current}
              className="min-h-11 min-w-11 flex-1 px-1 text-xs font-medium text-gray-700 aria-pressed:bg-brand aria-pressed:text-white"
              onClick={() => select(item)}>{item.kind === "upscale" ? "4K" : t("renderExperience.standard")}</button>)}
          </div>}
        </div>
      })}
    </div>
    <AiEstimateNote />
  </section>
}
