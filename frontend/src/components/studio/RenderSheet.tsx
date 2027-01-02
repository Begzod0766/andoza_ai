import { withFlatOpenings } from "@/lib/layoutOpenings"
import type { Room } from "@/lib/api"
import { renderSnapshot } from "@/lib/renderSnapshot"
import { useRenderSource } from "./useRenderSource"
import { roomWalk } from "@/lib/renderWalk"
import { useDismissSwipe } from "@/components/studio/StudioDismiss"
import { RenderLink } from "@/components/studio/RenderLink"
import { RenderProducts, productPins } from "./RenderProducts"
import { RenderTools, chip } from "./RenderTools"
import type { Lens } from "@/lib/renderMedia"
import { useEffect, useMemo, useRef, useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { useTranslation } from "react-i18next";
import { SavedRenderGrid } from "./SavedRenderGrid"
import { track } from "@/lib/track"
import { createRender, createRelight, createUpscale, listRenders, waitForRender, errorMessage, LIGHTING_MOODS } from "@/lib/api"
import type { SavedRender } from "@/lib/api"
import { panoramaJpeg } from "@/lib/panoramaSnap"
import { PanoramaViewer } from "./PanoramaViewer"
import { AiEstimateNote } from "./AiEstimateNote"
import { useGuestGate } from "@/lib/guestGate"
import type { LightingMood } from "@/lib/api"
import { buildRenderPrompt, hasFurniture, promptSceneFromStore, textureUrls } from "@/lib/renderPrompt"
import { sampleTextureProfiles, type TextureProfile } from "@/lib/textureColour"
import { shownFurniture } from "@/lib/shownFurniture"
import { useRoomStore } from "@/store/roomStore"
import { hasDaylight, moodsFor } from "@/lib/daylight"

type Phase = "idle" | "capturing" | "rendering" | "relighting" | "upscaling" | "done" | "error"

/** One picture the sheet can show: the render itself, or a relit copy of it. */
interface Version { source?: Blob; sourceId?: string; url: string; key: string; lighting?: LightingMood; /** A 2:1 panorama, to be looked around in rather than looked at. */ panorama?: boolean; /** The 4K copy (3840 px), not the first render. */ upscaled?: boolean }

/** Same origin the API lives on — a stored render comes back relative to it in local dev. */
function absolute(url: string): string {
  if (/^https?:\/\//.test(url)) return url
  const base = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000/api/v1"
  return new URL(url, new URL(base, window.location.href).origin).toString()
}

function Sparkle({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
      <path d="M19 15l.7 1.8L21.5 17.5l-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z" />
    </svg>
  )
}

/**
 * "Render": turns a 360° panorama of the room into a photorealistic one.
 * The explicit render button queues the selected capture and polls the job. The
 * card keeps the last result until the user renders again.
 *
 * A centred card on a wide screen, a bottom sheet on a phone. It is not the
 * shared BottomSheet: that one is a full-width, 90vh slab, which for a prompt
 * box and one picture was mostly empty white. Its z-index (80/70) sits above
 * the studio's own overlays, including the ⋮ menu and the edge arrows.
 */
export function RenderSheet({
  open, onOpenChange, roomId, onExplore, still, mode = "render", canRender = true, initialSaved, roomType, roomName, flatRooms,
}: {
  open: boolean
  onOpenChange(open: boolean): void
  /** The room being rendered: its pictures are saved against it and listed back. */
  roomId?: string
  /** "render" previews a capture until confirmed; "gallery" only shows
   *  the saved pictures, newest first, so looking at one costs no new render. */
  mode?: "render" | "gallery"
  /** A new render needs the 360 camera; without it the gallery says so instead. */
  still?: Blob | null
  onExplore?: (mode: "walk" | "top") => void
  canRender?: boolean
  /** The room's saved pictures as the page already has them (the count on its
   *  "My renders" button comes from this list), so the gallery has something
   *  to show before its own fetch comes back. */
  initialSaved?: SavedRender[]
  /** The room's kind and name, for the prompt written from the scene (lib/renderPrompt). */
  roomType?: string | null
  roomName?: string
  flatRooms?: readonly Room[]
}) {
  const [preserve, setPreserve] = useState(true)
  const [original, setOriginal] = useState("")
  const [preview, setPreview] = useState("")
  useEffect(() => {
    if (!still) { setPreview(""); return }
    const url = URL.createObjectURL(still)
    setPreview(url)
    setPhase("idle")
    setVersions([])
    setActive(0)
    return () => URL.revokeObjectURL(url)
  }, [still])
  const [products, setProducts] = useState(false)
  const [selected, pick] = useState("")
  const pins = products && open ? productPins() : undefined
  useEffect(() => { if (!open) { setProducts(false); pick("") } }, [open])
  const lens = useRef<Lens | null>(null)
  const { t } = useTranslation()
  // A guest of the app is asked to sign up instead of rendering (renders are paid).
  const { gate, promptIfRequired } = useGuestGate()
  const [prompt, setPrompt] = useState("")
  // True while the box holds the description written from the scene, not the user's own words.
  const [generated, setGenerated] = useState(false)
  // The user typed in the box: their text is sent as it is and never written over.
  const userEdited = useRef(false)
  // No furniture in the room: the render will be of an empty room (spec 2026-12-12, part 3).
  const [emptyRoom, setEmptyRoom] = useState(false)
  // The description is written for the user and rarely touched, so its box
  // stays folded away until asked for — the panorama gets the room instead.
  const [editPrompt, setEditPrompt] = useState(false)
  const [phase, setPhase] = useState<Phase>("idle")
  const [versions, setVersions] = useState<Version[]>([])
  const [active, setActive] = useState(0)
  const [error, setError] = useState("")
  // A relight that fails must not throw away the render underneath it.
  const [relightError, setRelightError] = useState("")
  const abortRef = useRef<AbortController | null>(null)
  // Every picture saved for this room, newest first.
  const [fetched, setSaved] = useState<SavedRender[] | null>(null)
  const saved = fetched ?? initialSaved ?? []
  /** Set when the sheet opens as the gallery and cleared once the newest
   *  picture is on screen: the list it is shown from may still be on its way. */
  const galleryWantsNewest = useRef(false)

  // Stop polling if the page goes away mid-render.
  useEffect(() => () => abortRef.current?.abort(), [])

  /** The prompt written from the room as it is now (lib/renderPrompt), and whether it has furniture. */
  /** The photo coverings' profiles once read, so an emptied box is refilled with them too. */
  const profilesRef = useRef<Record<string, TextureProfile>>({})
  // Use the visible openings for both the automatic description and daylight.
  // Never persist a neighbour's door in this room or bill it twice.
  const geometry = useRoomStore(s => s.geometry)
  const layoutPos = useRoomStore(s => s.layoutPos)
  const activeId = useRoomStore(s => s.roomId)
  const displayed = useRoomStore(s => open ? shownFurniture(s) : null)
  const models = useRoomStore(s => open ? s.userFurniture : null)
  const visibleGeometry = useMemo(() =>
    open && roomId && roomId === activeId && flatRooms?.length
      ? withFlatOpenings(geometry, roomId, flatRooms, layoutPos)
      : geometry, [open, roomId, activeId, flatRooms, geometry, layoutPos])
  function visibleScene() {
    return promptSceneFromStore({ ...useRoomStore.getState(), geometry: visibleGeometry }, { roomType, roomName })
  }
  function sceneNow() {
    const scene = visibleScene()
    return { text: buildRenderPrompt({ ...scene, textureProfiles: profilesRef.current }), furnished: hasFurniture(scene) }
  }

  // Each opening writes the prompt from the room as it is now — so the service is told what is
  // really there instead of guessing from the panorama (render review 2026-12-12) — unless the user
  // has written their own, which is kept as it is.
  useEffect(() => {
    if (!open) return
    const { text, furnished } = sceneNow()
    setEmptyRoom(!furnished)
    if (userEdited.current) return
    setPrompt(text)
    setGenerated(true)
    // A papered wall's colour and drawing are in its photo, not its tint: read them, then write the
    // prompt again with them — unless the user has started editing in the meantime.
    const scene = visibleScene()
    const urls = textureUrls(scene)
    if (!urls.length) return
    let live = true
    void sampleTextureProfiles(urls).then((textureProfiles) => {
      profilesRef.current = { ...profilesRef.current, ...textureProfiles }
      if (!live || userEdited.current || !Object.keys(textureProfiles).length) return
      setPrompt(buildRenderPrompt({ ...scene, textureProfiles }))
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sceneNow reads the current store synchronously
  }, [open, roomId, flatRooms, roomName, roomType, visibleGeometry, displayed, models])

  // Every opening of the gallery starts on the newest picture. The sheet stays
  // mounted between openings, so whatever the last one left behind — a failed
  // render's error, an empty frame — would otherwise still be what it shows:
  // "My renders (3)" opened on "The result will appear here" (QA 2026-11-05
  // re-check R4). The page's own list is used at once when it has one.
  useEffect(() => {
    if (!open || mode !== "gallery") return
    galleryWantsNewest.current = true
    const newest = saved[0]
    if (newest && showSaved(newest)) galleryWantsNewest.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on opening only
  }, [open, mode])

  // The saved pictures: loaded when the sheet opens and again after each new
  // one lands (the task records it just before the job reports done).
  useEffect(() => {
    if (!open || !roomId || phase === "capturing" || phase === "rendering" || phase === "relighting" || phase === "upscaling") return
    let stale = false
    listRenders(roomId).then((rows) => {
      if (stale) return
      setSaved(rows)
      // The gallery opens on the newest picture rather than an empty frame.
      if (mode === "gallery" && galleryWantsNewest.current && rows[0] && showSaved(rows[0])) {
        galleryWantsNewest.current = false
      }
    }).catch(() => {})
    return () => { stale = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- showSaved only sets state
  }, [open, roomId, phase, mode])

  /** Show a picture from the saved list; it can be relit or made 4K like a fresh one.
   *  False when a job is running and the picture was not shown. */
  function showSaved(row: SavedRender): boolean {
    if (phase === "capturing" || phase === "rendering" || phase === "relighting" || phase === "upscaling") return false
    setError("")
    setRelightError("")
    setProducts(false)
    pick("")
    setVersions([{
      sourceId: row.has_source ? row.id : undefined,
      url: absolute(row.url), key: row.key, panorama: row.panorama, upscaled: row.kind === "upscale",
      lighting: (row.lighting as LightingMood | null) ?? undefined,
    }])
    setActive(0)
    setPhase("done")
    return true
  }

  // Opening the sheet starts nothing: a render costs a credit, and the 360 camera's button that opened it
  // was easy to touch by accident (mobile QA 2026-11-21, #365: a render nobody asked for). Its own
  // "Render" button starts one.

  async function start() {
    if (phase === "capturing" || phase === "rendering") return
    if (gate("render")) {
      onOpenChange(false)
      return
    }
    setError("")
    setRelightError("")
    setVersions([])
    setActive(0)
    setPhase("capturing")
    const snapshot = renderSnapshot(preserve, roomType)
    const panorama = !still
    const blob = still ?? await panoramaJpeg()
    if (!blob) {
      setError(t("render.panorama_olinmadi"))
      setPhase("error")
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    try {
      setPhase("rendering")
      track("render_started")
      // The user's own words as they are; an emptied box falls back to the scene's prompt, which
      // also spares the paid description step on the server.
      let sent = prompt
      if (!userEdited.current || !sent.trim()) {
        sent = sceneNow().text
        userEdited.current = false
        setPrompt(sent)
        setGenerated(true)
      }
      const { job_id } = await createRender(blob, still ? ("Preserve this exact camera angle, framing and layout. " + sent).slice(0, 2000) : sent, roomId, snapshot)
      const outcome = await waitForRender(job_id, controller.signal)
      const native4k = preserve && panorama && ((blob as Blob & { captureWidth?: number }).captureWidth ?? 0) >= 3840
      const first: Version = { upscaled: native4k, source: blob, url: absolute(outcome.url), key: outcome.key, panorama }
      setVersions([first])
      setActive(0)
      setPhase("done")
      // A 360° picture spreads its pixels over the whole room, so the first
      // render is too soft to look around in. The 4K copy is made at once and
      // takes its place — the user can already turn the first one meanwhile.
      if (panorama && !native4k) void upscale(first, 1)
    } catch (err) {
      if (controller.signal.aborted) return
      if (promptIfRequired(err)) {
        setPhase("idle")
        onOpenChange(false)
        return
      }
      setError(errorMessage(err))
      setPhase("error")
    }
  }

  async function relight(mood: LightingMood) {
    const base = versions[active]
    if (!base || phase === "relighting" || phase === "upscaling") return
    if (base.lighting === mood) return
    const existing = versions.findIndex(v => v.lighting === mood)
    if (existing >= 0) { setActive(existing); return }
    if (gate("render")) return
    setRelightError("")
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setPhase("relighting")
    try {
      const { job_id } = await createRelight(base.key, mood)
      const outcome = await waitForRender(job_id, controller.signal)
      const next: Version = {
        url: absolute(outcome.url), key: outcome.key, lighting: mood,
        source: base.source, sourceId: base.sourceId, panorama: base.panorama, // a relit panorama is still a panorama
      }
      setVersions((v) => [...v, next])
      setActive(versions.length)
    } catch (err) {
      if (controller.signal.aborted) return
      if (promptIfRequired(err)) return
      setRelightError(errorMessage(err))
    } finally {
      if (!controller.signal.aborted) setPhase("done")
    }
  }

  /** A 4K copy of a picture — sharper to zoom into, and what a panorama wants.
   *  By default the one being shown; `start` passes the render it has just made
   *  (and how many versions exist) because state has not caught up with it yet.
   *  Never wire this straight to onClick: React would pass the event as `base`. */
  async function upscale(base: Version | undefined = versions[active], count: number = versions.length) {
    if (!base || base.upscaled || phase === "relighting" || phase === "upscaling") return
    if (gate("render")) return
    setRelightError("")
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setPhase("upscaling")
    try {
      const { job_id } = await createUpscale(base.key)
      const outcome = await waitForRender(job_id, controller.signal)
      const next: Version = {
        url: absolute(outcome.url), key: outcome.key, lighting: base.lighting,
        source: base.source, sourceId: base.sourceId, panorama: base.panorama, upscaled: true,
      }
      setVersions((v) => [...v, next])
      setActive(count)
    } catch (err) {
      if (controller.signal.aborted) return
      if (promptIfRequired(err)) return
      setRelightError(errorMessage(err))
    } finally {
      if (!controller.signal.aborted) setPhase("done")
    }
  }

  const current = versions[active]
  const followingUp = phase === "relighting" || phase === "upscaling" // a change to a finished render
  const busy = phase === "capturing" || phase === "rendering" || followingUp
  const done = !!current && (phase === "done" || followingUp)
  // A room with no window or balcony door gets no sun moods: relit with one, it came back with
  // window-shaped sun patches on its walls (prod 2026-12-21).
  const daylight = hasDaylight(visibleGeometry.walls)
  const moods = moodsFor(LIGHTING_MOODS, daylight)

  const dismiss = () => { if (!busy) onOpenChange(false) }
  const source = useRenderSource(open && done && !busy ? current.url : "", current?.source, current?.sourceId)
  const showingSource = !!source?.url && original === current?.key
  const display = showingSource ? source.url : current?.url
  const scroll = useRef<HTMLDivElement>(null)
  const grid = saved.length > 0 && <SavedRenderGrid rows={saved} current={current?.key} disabled={busy}
    imageUrl={absolute} select={row => {
      if (showSaved(row) && scroll.current) {
        setOriginal("")
        scroll.current.scrollTop = 0
      }
    }} />
  const swipe = useDismissSwipe(dismiss)
  return (
    <Dialog.Root open={open} onOpenChange={next => next ? onOpenChange(true) : dismiss()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-sm" />
        <Dialog.Content
          className={[
            "fixed z-[80] bg-white shadow-2xl outline-none flex flex-col",
            // phone: bottom sheet
            "studio-panel inset-x-0 bottom-0 max-h-[94dvh] rounded-t-[28px]",
            // wide: centred card. Centred with auto margins, not a translate: a
            // transformed ancestor would become the containing block of the
            // panorama's full-screen mode (position: fixed) and shrink it to the card.
            "sm:inset-0 sm:m-auto sm:h-fit",
            "sm:w-[min(94vw,740px)] sm:rounded-[28px]",
          ].join(" ")}
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <div {...swipe} className="touch-none flex items-start justify-between gap-3 shrink-0 px-4 pt-4">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-brand/10 text-brand">
                <Sparkle />
              </span>
              <div>
                <Dialog.Title className="text-base font-semibold text-gray-900">{t("render.sarlavha")}</Dialog.Title>
                <Dialog.Description className={done ? "sr-only" : "mt-0.5 text-sm leading-snug text-gray-500"}>
                  {still ? t("renderExperience.shotHint") : t("render.izoh")}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close disabled={busy}
              aria-label={t("common.yopish")}
              className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </Dialog.Close>
          </div>

          <div ref={scroll} className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 pb-5 pt-2 sm:px-5">
            {/* Only while there is nothing to look at yet — once the picture is
                there, the room it takes is better spent on the picture. */}
            {!done && !still && <p className="text-xs text-gray-400">{t("render.panorama_izoh")}</p>}

            {/* Where the picture goes — present from the start so the card does not jump.
                On a phone it is the main thing on the card, so it is tall; a wide
                card keeps the 16:10 frame. */}
            <div className={`relative shrink-0 w-full overflow-hidden rounded-2xl bg-gray-50 ring-1 ring-inset ring-gray-200 ${!done && !preview && !busy && phase === "idle" && saved.length
              ? "h-20"
              : "h-[45dvh] min-h-[260px] sm:aspect-[16/10] sm:h-auto sm:max-h-[54dvh]"}`}>
              {done ? (
                <>
                  {current.panorama ? (
                    <PanoramaViewer pins={pins} pick={pick} lens={lens} key={current.key} src={display} alt={t("render.viewer.nom")} className="h-full w-full" />
                  ) : (
                    <img src={display} alt={t("render.sarlavha")} className="h-full w-full object-contain" />
                  )}
                  {phase === "relighting" && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/70 backdrop-blur-[2px]">
                      <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-brand/20 border-t-brand" aria-hidden />
                      <p className="text-sm font-medium text-gray-700" role="status">{t("render.yoritilmoqda")}</p>
                    </div>
                  )}
                  {/* The 4K copy is made while the first render is already on
                      screen, so this is a small badge, not a cover: the user
                      keeps looking around. */}
                  {phase === "upscaling" && (
                    <div
                      role="status"
                      className="pointer-events-none absolute left-2 top-10 flex items-center gap-2 rounded-full bg-black/55 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm"
                    >
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden />
                      {t("render.oshirilmoqda")}
                    </div>
                  )}
                </>
              ) : busy ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-gray-50 to-gray-100">
                  <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-brand/20 border-t-brand" aria-hidden />
                  <p className="text-sm font-medium text-gray-600" role="status">
                    {phase === "capturing" ? t("render.tayyorlanmoqda") : t("render.jarayonda")}
                  </p>
                  <p className="text-xs text-gray-400">{t("render.vaqt")}</p>
                </div>
              ) : phase === "error" ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-red-50 px-8 text-center">
                  <p role="alert" className="text-sm font-medium text-red-700">
                    {t("render.xato")}: {error}
                  </p>
                </div>
              ) : preview ? <img src={preview} className="h-full w-full object-contain" alt="3D" /> : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-gray-400">
                  <Sparkle className="h-7 w-7" />
                  <p className="text-sm">{t("render.natija_joyi")}</p>
                </div>
              )}
            </div>

            {source && <div className="space-y-2">
              {source.url && <div className="grid grid-cols-2 gap-1 rounded-2xl bg-gray-100 p-1">
                {[false, true].map(before => <button key={String(before)} type="button"
                  aria-pressed={showingSource === before}
                  onClick={() => setOriginal(before ? current.key : "")}
                  className="min-h-11 rounded-xl px-2 text-sm font-semibold aria-pressed:bg-brand aria-pressed:text-white">
                  {t(before ? "renderExperience.source3d" : "renderExperience.output")}
                </button>)}
              </div>}
              <p role="status" className="text-xs text-gray-600">{t("renderExperience." + source.status, { defaultValue: "" })}</p>
            </div>}
            {done && !showingSource && <AiEstimateNote variant="line" className="-mt-2" />}

            {preview && !done && !busy && <a href={preview} download="andoza-3d.jpg" className={chip + " grid place-items-center"}>{t("renderExperience.saveShot")}</a>}
            {mode === "gallery" && grid}
            {done && !busy && <>
              <RenderTools cornerRoom={roomWalk} key={display} src={display} lens={current.panorama ? lens : undefined} />
              <div className="flex gap-2">
                {current.panorama && <RenderWalk key={display} src={display} />}
                {onExplore && <button className={chip + " flex-1"} aria-pressed={products} onClick={() => { setProducts(!products); pick("") }}>{t("renderExperience.items")}</button>}
              </div>
              {onExplore && <details>
                <summary className="cursor-pointer py-3 text-sm font-semibold text-gray-800">{t("renderExperience.model")}</summary>
                <div className="flex gap-2">
                  <button className={chip} onClick={() => onExplore("walk")}>{t("renderExperience.walkModel")}</button>
                  <button className={chip} onClick={() => onExplore("top")}>{t("renderExperience.top")}</button>
                </div>
              </details>}
              {pins && (pins.length ? <RenderProducts key={selected} pins={pins} selected={selected} pick={pick} roomId={roomId} edited={() => onOpenChange(false)} /> : <p>{t("renderExperience.empty")}</p>)}
              {!showingSource && <RenderLink key={"link" + current.key} renderKey={current.key} room={roomId} />}
            </>}
            {done && versions.length > 1 && (
              <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label={t("render.sarlavha")}>
                {versions.map((v, i) => (
                  <button
                    key={v.key}
                    role="tab"
                    aria-selected={i === active}
                    onClick={() => setActive(i)}
                    disabled={followingUp}
                    className={`shrink-0 overflow-hidden rounded-xl text-left ring-2 transition ${
                      i === active ? "ring-brand" : "ring-transparent opacity-80 hover:opacity-100"
                    }`}
                  >
                    <img src={v.url} alt="" className="h-14 w-20 object-cover" />
                    <span className="block bg-gray-50 px-2 py-0.5 text-[10px] font-medium text-gray-600">{v.upscaled ? "4K" : v.lighting ? t(`render.yorugliq.${v.lighting}`, { defaultValue: v.lighting }) : t("render.asl")}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Lighting and quality. The first render is
                made 4K on its own (see `start`), so the 4K chip here is only
                for a relit picture, which is not. */}
            {done && !showingSource && (
              <details className="border-t border-gray-100">
                <summary className="cursor-pointer py-3 text-sm font-semibold text-gray-800">{t("render.yoritish")} · 4K</summary>
                <p className="mb-2 text-xs text-gray-600">{t("renderExperience.lighting")}</p>
                <div role="group" aria-label={t("render.yoritish")} className="flex flex-wrap gap-2 pb-1">
                  {moods.map((mood) => (
                    <button
                      key={mood}
                      onClick={() => relight(mood)}
                      disabled={busy}
                      aria-pressed={current?.lighting === mood}
                      className={`min-h-11 shrink-0 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition disabled:opacity-50 ${
                        current?.lighting === mood
                          ? "bg-brand text-white"
                          : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                      }`}
                    >
                      {t(`render.yorugliq.${mood}`)}
                    </button>
                  ))}
                  <button
                    onClick={() => void upscale()}
                    disabled={busy || !!current?.upscaled}
                    className="min-h-11 shrink-0 whitespace-nowrap rounded-full border border-gray-200 px-3.5 text-xs font-semibold text-gray-700 transition hover:bg-gray-100 disabled:opacity-50"
                  >
                    {current?.upscaled ? "4K ✓" : t("render.to4k")}
                  </button>
                </div>
                {relightError && <p role="alert" className="mt-2 text-xs text-red-600">{relightError}</p>}
              </details>
            )}

            {mode !== "gallery" && grid}

            {canRender && !busy && <label className="flex min-h-11 items-center gap-3 rounded-xl bg-gray-50 p-3">
              <input type="checkbox" checked={preserve} onChange={e => setPreserve(e.target.checked)} className="h-5 w-5 shrink-0 accent-brand" />
              <span className="text-sm font-semibold">{t("renderExperience.preserve")}
                <span className="block text-xs font-normal text-gray-600">{t(preserve ? "renderExperience.keepHint" : "renderExperience.redrawHint")}</span>
              </span>
            </label>}
            {(!done || canRender) && <div>
              <button
                type="button"
                onClick={() => setEditPrompt((v) => !v)}
                aria-expanded={editPrompt}
                className="flex min-h-11 items-center gap-1 text-xs font-medium text-gray-500 transition-colors hover:text-gray-700"
              >
                <svg
                  width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden
                  className={`transition-transform ${editPrompt ? "rotate-90" : ""}`}
                >
                  <path d="M9 6l6 6-6 6" />
                </svg>
                {t("render.tavsifni_tahrirlash")}
              </button>
              {editPrompt && (
                <div className="mt-2 flex flex-col gap-2">
                  <textarea
                    value={prompt}
                    onChange={(e) => { setPrompt(e.target.value); setGenerated(false); userEdited.current = true }}
                    placeholder={t("render.placeholder")}
                    aria-label={t("render.placeholder")}
                    maxLength={2000}
                    rows={prompt.length > 120 ? 4 : 2}
                    disabled={busy}
                    className="w-full resize-none rounded-2xl border border-transparent bg-gray-100 px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 transition focus:border-brand/40 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand/10 disabled:opacity-60"
                  />
                  {generated && prompt && (
                    <p className="text-xs text-gray-400">{t("render.avtomatik_tavsif")}</p>
                  )}
                </div>
              )}
              {/* Folded, the box still shows what will be sent: the description is written
                  from the room, and the user can see it is there before opening it. */}
              {!editPrompt && prompt && (
                <p className="mt-1 line-clamp-2 text-xs text-gray-400" data-testid="render-prompt-preview">{prompt}</p>
              )}
            </div>}

            {mode === "render" && emptyRoom && !busy && (
              <p role="note" className="-mb-1 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                {t("render.bosh_xona")}
              </p>
            )}

            <div className="flex gap-3">
              {done && (
                <a
                  href={display}
                  download={showingSource ? "studio.jpg" : "render.jpg"}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-[48px] flex-1 items-center justify-center rounded-full border border-gray-200 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
                >
                  {t("render.yuklab_olish")}
                </a>
              )}
              {(!done || canRender) && <button
                onClick={start}
                disabled={busy || !canRender}
                className="min-h-[48px] flex-1 rounded-full bg-brand text-sm font-semibold text-white shadow-sm transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
              >
                {phase === "capturing" || phase === "rendering" ? t("render.jarayonda") : mode === "gallery" ? t("render.yangi") : done ? t("render.qayta") : t("render.boshlash")}
              </button>}
            </div>
            {!done && !canRender && <p className="-mt-1 text-center text-xs text-gray-400">{t("render.kamera_kerak")}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function RenderWalk({ src }: { src: string }) {
  const { t } = useTranslation()
  const [walk, setWalk] = useState<ReturnType<typeof roomWalk> | null>(null)
  const title = t("renderExperience.walkRender")
  const swipe = useDismissSwipe(() => setWalk(null))
  return <Dialog.Root open={!!walk} onOpenChange={open => setWalk(open ? roomWalk() : null)}>
    <Dialog.Trigger className={chip + " flex-1"}>{title}</Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[110] bg-black" />
      <Dialog.Content className="fixed inset-0 z-[111] flex flex-col bg-slate-950 text-white"
        style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div {...swipe} className="flex touch-none items-center justify-between px-4 py-2">
          <div>
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Description className="text-xs text-slate-300">{t("renderExperience.walkHint")}</Dialog.Description>
          </div>
          <Dialog.Close aria-label={t("common.yopish")} className="size-11 shrink-0 rounded-full bg-white/10">✕</Dialog.Close>
        </div>
        {walk && <PanoramaViewer walk={walk} src={src} alt={title} className="min-h-0 flex-1" />}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
