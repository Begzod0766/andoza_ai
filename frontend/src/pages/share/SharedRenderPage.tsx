import { useTranslation } from "react-i18next"
import { useRef } from "react"
import { useQuery } from "@tanstack/react-query"
import { useParams } from "react-router-dom"
import { apiClient, BASE_URL } from "@/lib/api/client"
import type { Lens } from "@/lib/renderMedia"
import { PanoramaViewer } from "@/components/studio/PanoramaViewer"
import { RenderTools } from "@/components/studio/RenderTools"

export default function SharedRenderPage() {
  const { token } = useParams()
  const lens = useRef<Lens | null>(null)
  const { t } = useTranslation()
  const {data, isLoading} = useQuery({
    queryKey:["public-render", token], retry:false, gcTime:0,
    queryFn:() => apiClient<{url:string; panorama:boolean; total_uzs:number|null}>("/public/renders/" + encodeURIComponent(token ?? ""))
  })
  if (!data) return <main className="p-8">{isLoading ? "…" : t("renderExperience.unavailable")}</main>
  const src = new URL(data.url, new URL(BASE_URL, location.href).origin).href
  return <main className="mx-auto max-w-5xl space-y-4 p-4">
    <h1 className="text-xl font-semibold">{t("renderExperience.brand")}</h1>
    {data.panorama ? <PanoramaViewer src={src} alt="360°" lens={lens} className="h-[60dvh] rounded-2xl" /> :
      <img referrerPolicy="no-referrer" className="w-full rounded-2xl" src={src} alt={t("render.sarlavha")} />}
    <RenderTools key={src} src={src} lens={data.panorama ? lens : undefined} guest />
    {data.total_uzs != null && <p>{t("renderExperience.estimate")} · {data.total_uzs.toLocaleString()} {t("renderExperience.uzs")}</p>}
  </main>
}
