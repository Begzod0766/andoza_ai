import { useState } from "react"
import { apiClient } from "@/lib/api/client"
import { chip, useWords } from "./RenderTools"

export function RenderLink({ renderKey, room }: { renderKey: string; room?: string | null }) {
  const w = useWords()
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
        setMessage(w("Havola bekor qilindi","Ссылка отключена","Link revoked"))
      } else {
        setUrl(new URL("/share/render/" + result.token, location.origin).href)
        if (result.total_uzs != null) setMessage(result.total_uzs.toLocaleString() + " UZS")
      }
    } catch {
      setMessage(w("Amal bajarilmadi. Smeta tanlansa, avval uni saqlang.","Ошибка. Если выбрана смета, сначала сохраните её.","Request failed. Save an estimate before including it."))
    } finally { setBusy(false) }
  }
  return <details className="text-sm">
    <summary className="min-h-11 cursor-pointer py-3 font-semibold">{w("Havola orqali ulashish","Поделиться ссылкой","Share by link")}</summary>
    <p className="text-xs">{w("Havolasi bor har kim shu renderni ko‘ra oladi. Yangi havola eskisini bekor qiladi.","Любой со ссылкой увидит этот рендер. Новая ссылка заменяет старую.","Anyone with the link can see this render. Creating a link replaces the old one.")}</p>
    {room && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={total} disabled={busy} onChange={e => { setTotal(e.target.checked); setUrl(""); setMessage("") }} />
      {w("Oxirgi saqlangan smeta summasini ko‘rsatish","Показать сумму последней сохранённой сметы","Show latest saved estimate total")}</label>}
    <div className="flex flex-wrap gap-2">
      <button className={chip} disabled={busy} onClick={() => publish(false)}>{w("Havola yaratish","Создать ссылку","Create link")}</button>
      <button className={chip} disabled={busy} onClick={() => publish(true)}>{w("Havolani bekor qilish","Отключить ссылку","Revoke link")}</button>
    </div>
    {url && <div className="flex gap-2 py-2"><input className="min-w-0 flex-1" readOnly aria-label="URL" value={url} onFocus={e => e.target.select()} />
      <button className={chip} onClick={async () => {
        try { await navigator.clipboard.writeText(url); setMessage(w("Nusxalandi","Скопировано","Copied")) }
        catch { setMessage(w("Havolani belgilab nusxalang","Скопируйте ссылку вручную","Select the link to copy it")) }
      }}>{w("Nusxalash","Копировать","Copy")}</button></div>}
    <p role="status">{message}</p>
  </details>
}
