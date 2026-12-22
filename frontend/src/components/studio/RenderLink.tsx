import { useTranslation } from "react-i18next"
import { useState } from "react"
import { apiClient } from "@/lib/api/client"
import { chip } from "./RenderTools"

export function RenderLink({ renderKey, room }: { renderKey: string; room?: string | null }) {
  const { t } = useTranslation()
  const [total, setTotal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState("")
  const [message, setMessage] = useState("")
  async function publish(remove: boolean) {
    setBusy(true)
    setMessage("")
    try {
      const result = await apiClient<{ token:string; total_uzs:number | null }>(remove ? "/render/unshare" : "/render/share", {
        method:"POST", body:JSON.stringify({ key:renderKey, include_total:total })
      })
      if (remove) {
        setUrl("")
        setMessage(t("renderExperience.revoked"))
      } else {
        setUrl(new URL("/share/render/" + result.token, location.origin).href)
        if (result.total_uzs != null) setMessage(result.total_uzs.toLocaleString() + " " + t("renderExperience.uzs"))
      }
    } catch {
      setMessage(t("renderExperience.error"))
    } finally { setBusy(false) }
  }
  return <details className="text-sm">
    <summary className="min-h-11 cursor-pointer py-3 font-semibold">{t("renderExperience.shareLink")}</summary>
    <p className="text-xs">{t("renderExperience.warning")}</p>
    {room && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={total} disabled={busy} onChange={e => { setTotal(e.target.checked); setUrl(""); setMessage("") }} />
      {t("renderExperience.includeTotal")}</label>}
    <div className="flex flex-wrap gap-2">
      <button className={chip} disabled={busy} onClick={() => publish(false)}>{t("renderExperience.create")}</button>
      <button className={chip} disabled={busy} onClick={() => publish(true)}>{t("renderExperience.revoke")}</button>
    </div>
    {url && <div className="flex gap-2 py-2"><input className="min-w-0 flex-1" readOnly aria-label={t("renderExperience.link")} value={url} onFocus={e => e.target.select()} />
      <button className={chip} onClick={async () => {
        try { await navigator.clipboard.writeText(url); setMessage(t("renderExperience.copied")) }
        catch { setMessage(t("renderExperience.manualCopy")) }
      }}>{t("renderExperience.copy")}</button></div>}
    <p role="status">{message}</p>
  </details>
}
