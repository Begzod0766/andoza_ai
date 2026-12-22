import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { frame, recordTour, type Lens } from "@/lib/renderMedia"
import { DEFAULT_VIEW } from "@/lib/panoramaView"

export const chip = "min-h-11 min-w-11 rounded-2xl border border-gray-200 px-3 text-xs font-semibold aria-pressed:bg-brand aria-pressed:text-white disabled:opacity-50"
export function useWords() {
  const { i18n } = useTranslation()
  const lang = i18n?.language?.split("-")[0]
  return (uz: string, ru: string, en: string) => lang === "ru" ? ru : lang === "en" ? en : uz
}

export function RenderTools({ lens, src, guest = false }: {
  lens?: { current: Lens | null }
  src: string
  guest?: boolean
}) {
  const w = useWords()
  const [panel, setPanel] = useState("")
  const [album, setAlbum] = useState<string[]>([])
  const [photo, setPhoto] = useState("")
  const [before, setBefore] = useState("")
  const [split, setSplit] = useState(50)
  const [movie, setMovie] = useState("")
  const [ext, setExt] = useState("")
  const [percent, setPercent] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const job = useRef<AbortController | null>(null)
  useEffect(() => () => job.current?.abort(), [])
  useEffect(() => () => { if (movie) URL.revokeObjectURL(movie) }, [movie])
  useEffect(() => () => { if (before) URL.revokeObjectURL(before) }, [before])
  const save = w("Yuklab olish", "Скачать", "Download")
  const share = w("Ulashish", "Поделиться", "Share")
  const take = w("Hozirgi rakurs", "Текущий ракурс", "Current view")
  function snap() {
    if (!lens) return src
    if (!lens.current) throw Error()
    return frame(lens.current, lens.current.view()).toDataURL("image/jpeg", .94)
  }
  function show(name: string) {
    setError(false)
    if (panel === name) { setPanel(""); return }
    try {
      if (name === "photos" && lens && !album.length) {
        const camera = lens.current
        if (!camera) throw Error()
        setAlbum([0, 1, 2, 3].map(i => frame(camera, { ...DEFAULT_VIEW, yaw: -i * Math.PI / 2, pitch: -.09 }, 320, 180).toDataURL("image/jpeg")))
      }
      if (name !== "video") setPhoto(snap())
      setPanel(name)
    } catch { setError(true) }
  }
  async function video(vertical: boolean) {
    if (percent !== null) return
    if (!lens?.current) { setError(true); return }
    const controller = new AbortController()
    job.current = controller
    setPercent(0)
    setError(false)
    setMovie("")
    try {
      const blob = await recordTour(lens.current, vertical, controller.signal, setPercent)
      if (!controller.signal.aborted) {
        setExt(blob.type === "video/mp4" ? "mp4" : "webm")
        setMovie(URL.createObjectURL(blob))
      }
    } catch { if (!controller.signal.aborted) setError(true) }
    finally { setPercent(null) }
  }
  async function send() {
    try {
      const blob = await (await fetch(photo)).blob()
      const file = new File([blob], "andoza.jpg", { type: blob.type })
      await navigator.share({ files: [file] })
    } catch (err) { if ((err as Error).name !== "AbortError") setError(true) }
  }
  const actions = [
    ["photos", w("Rasmlar", "Фото", "Photos")],
    ...(lens ? [["video", w("Video sayr", "Видеотур", "Video tour")]] : []),
    ...(guest ? [] : [["compare", w("Oldin / keyin", "До / после", "Before / after")]]),
  ]
  return <div className="space-y-2 text-sm">
    <div className="flex flex-wrap gap-1">
      {actions.map(([id, label]) => <button key={id} className={chip} disabled={percent !== null} aria-pressed={panel === id} onClick={() => show(id)}>{label}</button>)}
    </div>
    {panel === "photos" && lens && <div className="grid grid-cols-4 gap-1">
      {album.map((url, i) => <button key={i} className="min-h-11 overflow-hidden rounded-lg bg-gray-100" onClick={() => {
        lens.current?.point({ ...DEFAULT_VIEW, yaw: -i * Math.PI / 2, pitch: -.09 })
        try { setPhoto(snap()) } catch { setError(true) }
      }}><img src={url} alt={String(i * 90) + "°"} /></button>)}
    </div>}
    {(panel === "compare" || panel === "photos") && <>
      {lens && <button className={chip} onClick={() => { try { setPhoto(snap()) } catch { setError(true) } }}>{take}</button>}
      {panel === "compare" && <label className="block text-xs">
        {w("Asl xona rasmini tanlang. Rasm qurilmada qoladi. Yuqorida rakursni moslab, «Hozirgi rakurs»ni bosing.", "Выберите фото комнаты. Оно останется на устройстве. Совместите вид сверху и нажмите «Текущий ракурс».", "Select a local room photo. It stays on this device. Align the view above and tap Current view.")}
        <input className="block min-h-11 w-full py-2" type="file" accept="image/*" onChange={e => {
          const file = e.target.files?.[0]
          if (file) setBefore(URL.createObjectURL(file))
        }} />
      </label>}
      <div className="relative overflow-hidden rounded-xl">
        <img src={photo} alt={w("Keyin","После","After")} className="w-full" />
        {panel === "compare" && before && <>
          <img src={before} alt={w("Oldin","До","Before")} onError={() => setError(true)} className="absolute inset-0 h-full w-full object-cover" style={{ clipPath: "inset(0 " + (100-split) + "% 0 0)" }} />
          <div className="absolute inset-y-0 flex items-center border-l-2 border-white" style={{ left: split + "%" }}><span className="-translate-x-1/2 rounded-full bg-white p-2 text-gray-900">↔</span></div>
          <input aria-label={actions[actions.length - 1][1]} className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0 focus-visible:opacity-100" type="range" value={split} onChange={e => setSplit(Number(e.target.value))} />
        </>}
      </div>
      {panel === "photos" && <div className="flex gap-2">
        <a className={chip + " grid place-items-center"} href={photo} download="andoza.jpg">{save}</a>
        {typeof navigator.share === "function" && <button className={chip} onClick={send}>{share}</button>}
      </div>}
    </>}
    {panel === "video" && <div className="flex flex-wrap items-center gap-2">
      {percent === null ? [false,true].map(v => <button className={chip} key={String(v)} onClick={() => video(v)}>{v ? "9:16" : "16:9"} · 15 s</button>)
        : <button className={chip} onClick={() => job.current?.abort()}>{percent}% · {w("Bekor qilish","Отмена","Cancel")}</button>}
      {movie && <><a className={chip + " grid place-items-center"} href={movie} download={"andoza." + ext}>{save}</a><video controls playsInline src={movie} className="max-h-72 w-full" /></>}
    </div>}
    {error && <p role="alert">{w("Rasm yuklanishini kuting yoki boshqa brauzerda sinang.", "Дождитесь загрузки или попробуйте другой браузер.", "Wait for loading or try a different browser.")}</p>}
  </div>
}
