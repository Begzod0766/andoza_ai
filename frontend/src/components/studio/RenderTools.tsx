import { useDismissSwipe } from "@/components/studio/StudioDismiss"
import * as Dialog from "@radix-ui/react-dialog"
import { Images, Video, Columns2, X, RectangleHorizontal, RectangleVertical, Download } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { frame, recordTour, tourView, type Lens } from "@/lib/renderMedia"
import { DEFAULT_VIEW } from "@/lib/panoramaView"

export const chip = "min-h-11 min-w-11 rounded-xl border border-gray-200 bg-white text-gray-800 px-3 text-xs font-semibold aria-pressed:bg-brand aria-pressed:text-white disabled:opacity-50"

export function RenderTools({ lens, src, cornerRoom, guest = false }: {
  cornerRoom?: typeof import("@/lib/renderWalk").roomWalk
  lens?: { current: Lens | null }
  src: string
  guest?: boolean
}) {
  const { t } = useTranslation()
  const [panel, setPanel] = useState("")
  const [album, setAlbum] = useState<string[]>([])
  const [corners, setCorners] = useState<string[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  function captureCorners(index?: number) {
    const camera = lens?.current
    if (!camera || !cornerRoom) return
    const room = cornerRoom()
    try {
      if (index === undefined) {
        setCorners(room.corners.map(view => frame(camera, view, 320, 180).toDataURL("image/jpeg")))
      } else {
        setPhoto(frame(camera, room.corners[index]).toDataURL("image/jpeg", .94))
        setSelected(index)
      }
    } finally { room.mesh.dispose() }
  }
  const [photo, setPhoto] = useState("")
  const [before, setBefore] = useState("")
  const [split, setSplit] = useState(50)
  const [movie, setMovie] = useState("")
  const [ext, setExt] = useState("")
  const [percent, setPercent] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const [vertical, setVertical] = useState(true)
  const [ready, setReady] = useState(!lens)
  const preview = useRef<HTMLCanvasElement | null>(null)
  // Keep this ref stable while recording. Repainting it on each progress update
  // would overwrite the tour with its opening frame.
  const attachPreview = useCallback((canvas: HTMLCanvasElement | null) => {
    preview.current = canvas
    if (!canvas || !lens?.current) return
    canvas.width = vertical ? 720 : 1280
    canvas.height = vertical ? 1280 : 720
    try { lens.current.paint(canvas, tourView(lens.current.view(), 0)) }
    catch { setError(true) }
  }, [lens, vertical])
  const job = useRef<AbortController | null>(null)
  useEffect(() => () => job.current?.abort(), [])
  useEffect(() => () => { if (movie) URL.revokeObjectURL(movie) }, [movie])
  useEffect(() => () => { if (before) URL.revokeObjectURL(before) }, [before])
  useEffect(() => {
    if (!lens || lens.current) { setReady(true); return }
    let attempts = 0
    const timer = window.setInterval(() => {
      if (lens.current) { setReady(true); clearInterval(timer) }
      else if (++attempts >= 150) { setReady(true); setError(true); clearInterval(timer) }
    }, 200)
    return () => clearInterval(timer)
  }, [lens])
  const save = t("renderExperience.download")
  const share = t("renderExperience.share")
  const take = t("renderExperience.angle")
  function snap() {
    setSelected(null)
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
      if (name === "photos" && !corners.length) captureCorners()
    } catch { setError(true) }
  }
  async function video(vertical: boolean) {
    if (percent !== null) return
    if (!lens?.current || !preview.current) { setError(true); return }
    const controller = new AbortController()
    job.current = controller
    setPercent(0)
    setError(false)
    setMovie("")
    try {
      const blob = await recordTour(lens.current, vertical, controller.signal, setPercent, preview.current)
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
  const swipe = useDismissSwipe(() => { if (percent === null) setPanel("") })
  const actions = [
    { id:"photos", label:t("renderExperience.photos"), icon: Images },
    ...(lens ? [{ id:"video", label:t("renderExperience.video"), icon: Video }] : []),
    ...(guest ? [] : [{ id:"compare", label:t("renderExperience.compare"), icon: Columns2 }]),
  ]
  return <div className="space-y-2 rounded-2xl bg-white p-1 text-sm text-gray-900">
    <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
      {actions.map(({ id, label, icon: Icon }) => <button key={id}
        className="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-xs font-semibold text-slate-700 aria-pressed:bg-brand aria-pressed:text-white disabled:opacity-50"
        disabled={!ready} aria-pressed={panel === id} onClick={() => show(id)}>
        <Icon size={18} aria-hidden />{label}
      </button>)}
    </div>
    {!ready && <p role="status" className="text-center text-xs">{t("common.yuklanmoqda")}</p>}
    {panel === "photos" && lens && <div className="grid grid-cols-4 gap-1">
      {album.map((url, i) => <button key={i} className="min-h-11 overflow-hidden rounded-lg bg-gray-100" onClick={() => {
        lens.current?.point({ ...DEFAULT_VIEW, yaw: -i * Math.PI / 2, pitch: -.09 })
        try { setPhoto(snap()) } catch { setError(true) }
      }}><img src={url} alt={String(i * 90) + "°"} /></button>)}
    </div>}
    {panel === "photos" && corners.length > 0 && <div>
      <p className="mb-1 text-xs font-medium text-slate-600">{t("renderExperience.highCorners")}</p>
      <div className="grid grid-cols-4 gap-1">
        {corners.map((url, i) => <button key={i} aria-pressed={selected === i}
          className="relative min-h-11 overflow-hidden rounded-lg bg-gray-100 aria-pressed:ring-2 aria-pressed:ring-brand"
          onClick={() => { try { captureCorners(i); setError(false) } catch { setError(true) } }}>
          <img src={url} alt={t("renderExperience.highCorner", { n: i + 1 })} className="h-full w-full object-cover" />
          <span aria-hidden className="absolute bottom-0 left-0 rounded-tr-md bg-black/60 px-1.5 text-xs text-white">{i+1}</span>
        </button>)}
      </div>
    </div>}
    {(panel === "compare" || panel === "photos") && <>
      {lens && <button className={chip} onClick={() => { try { setPhoto(snap()) } catch { setError(true) } }}>{take}</button>}
      {panel === "compare" && <label className="block text-xs">
        {t("renderExperience.compareHint")}
        <input className="block min-h-11 w-full py-2" type="file" accept="image/*" onChange={e => {
          const file = e.target.files?.[0]
          if (file) setBefore(URL.createObjectURL(file))
        }} />
      </label>}
      <div className="relative overflow-hidden rounded-xl">
        <img src={photo} alt={t("renderExperience.after")} className="w-full" />
        {panel === "compare" && before && <>
          <img src={before} alt={t("renderExperience.before")} onError={() => setError(true)} className="absolute inset-0 h-full w-full object-cover" style={{ clipPath: "inset(0 " + (100-split) + "% 0 0)" }} />
          <div className="absolute inset-y-0 flex items-center border-l-2 border-white" style={{ left: split + "%" }}><span className="-translate-x-1/2 rounded-full bg-white p-2 text-gray-900">↔</span></div>
          <input aria-label={t("renderExperience.compare")} className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0 focus-visible:opacity-100" type="range" value={split} onChange={e => setSplit(Number(e.target.value))} />
        </>}
      </div>
      {panel === "photos" && <div className="flex gap-2">
        <a className={chip + " grid place-items-center"} href={photo} download="andoza.jpg">{save}</a>
        {typeof navigator.share === "function" && <button className={chip} onClick={send}>{share}</button>}
      </div>}
    </>}
    <Dialog.Root open={panel === "video"} onOpenChange={open => {
      if (!open && percent === null) { setPanel(""); setError(false) }
    }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[110] bg-black/80" />
        <Dialog.Content aria-describedby={undefined}
          className="fixed inset-0 z-[111] flex h-[100dvh] flex-col overflow-y-auto bg-slate-950 text-white outline-none"
          style={{ paddingTop:"env(safe-area-inset-top)", paddingBottom:"env(safe-area-inset-bottom)" }}>
          <div {...swipe} className="flex touch-none shrink-0 items-center justify-between px-4 py-1">
            <Dialog.Title className="flex items-center gap-2 text-base font-semibold"><Video size={20} aria-hidden />{t("renderExperience.video")}</Dialog.Title>
            <Dialog.Close disabled={percent !== null} aria-label={t("common.yopish")} className="grid h-11 w-11 place-items-center rounded-full bg-white/10"><X size={20} /></Dialog.Close>
          </div>
          <div className="relative min-h-36 flex-1 bg-black">
            <canvas aria-hidden className="absolute inset-0 h-full w-full object-contain" hidden={!!movie && percent === null}
              width={vertical ? 720 : 1280} height={vertical ? 1280 : 720}
              ref={attachPreview} />
            {movie && percent === null && <video controls playsInline autoPlay muted src={movie}
              className="absolute inset-0 h-full w-full object-contain" />}
          </div>
          <div className="mx-auto flex w-full max-w-xl shrink-0 flex-wrap items-center justify-center gap-2 px-3 py-3">
            {percent !== null ? <>
              <progress className="min-w-0 flex-1 accent-blue-500" value={percent} max={100} />
              <button className="min-h-11 rounded-xl bg-white/15 px-4" onClick={() => job.current?.abort()}>{percent}% · {t("renderExperience.cancel")}</button>
            </> : movie ? <>
              <button className="min-h-11 flex-1 rounded-xl bg-white/15 px-2 font-medium" onClick={() => setMovie("")}>{t("renderExperience.changeFormat")}</button>
              <a className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-2 font-semibold text-white" href={movie} download={"andoza." + ext}><Download size={18} />{save}</a>
            </> : <>
              {[true,false].map(v => <button key={String(v)} aria-pressed={vertical === v}
                className="flex min-h-11 items-center gap-1 rounded-xl bg-white/10 px-3 text-sm font-semibold aria-pressed:bg-white aria-pressed:text-slate-900"
                onClick={() => setVertical(v)}>{v ? <RectangleVertical size={18} /> : <RectangleHorizontal size={18} />}{v ? "9:16" : "16:9"}</button>)}
              <button className="min-h-11 flex-1 rounded-xl bg-brand px-3 text-sm font-semibold text-white" onClick={() => video(vertical)}>{t("renderExperience.makeVideo")}</button>
            </>}
            {error && <p role="alert" className="w-full text-center text-sm">{t("renderExperience.loadError")}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    {error && panel !== "video" && <p role="alert">{t("renderExperience.loadError")}</p>}
  </div>
}
