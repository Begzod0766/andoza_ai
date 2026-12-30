import { PanelHeader } from './PanelControls'
import { isOfferedFurniture } from "@/lib/catalogOffer";
import * as React from "react"
import { Check, ImagePlus } from "lucide-react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { BottomSheet } from "@/components/ui/BottomSheet"
import { Dialog } from "@/components/ui/Dialog"
import { useTranslation } from "react-i18next"
import i18n from "@/i18n"
import { aiDesign, aiDesignFromImage, aiDesignFromPin, findPinUrl, getRooms, looksLikePinUrl } from "@/lib/api"
import { conceptRefusal, getLatestAiConcepts, retryAiConceptVariant, startAiConcepts } from "@/lib/api"
import type { AiConceptVariant, ConceptKind, ConceptStyle } from "@/lib/api"
import { useAiConceptSet } from "@/hooks/useAiConceptSet"
import { AiConceptCards, AiConceptThumbs } from "./AiConceptCards"
import type { AiDesignAvoid } from "@/lib/api"
import { avoidOf } from "@/lib/aiDesignVariants"
import type { AiDesignPlan } from "@/lib/api"
import { isShopFloor } from "@/lib/api/ai"
import { FLOOR_PATTERN_DEFS } from "@/lib/floorGeometry"
import { ShopLine, Swatch } from "./AiShopLine"
import { SpacePlanner, PlannerEntry } from "./SpacePlanner"
export { ShopLine } from "./AiShopLine"
import { useRoomStore } from "@/store/roomStore"
import { ALL_PARTS, applyDesignPlan, restoreDesign, snapshotDesign } from "@/lib/aiDesign"
import type { AppliedCounts, DesignParts, DesignSnapshot } from "@/lib/aiDesign"
import { lightType } from "@/lib/lightCatalog"
import { DESIGN_PRESETS, presetPlan, roomSizeOf } from "@/lib/aiDesignPresets"
import { PresetCards } from "@/components/studio/PresetCards"
import { summaryWithout, summaryWithSwaps } from "@/lib/aiSummary"
import { ceilingDesign } from "@/lib/ceilingDesigns"
import { effectiveRoomType } from "@/lib/roomType"
import { applyToOtherRooms, previewOtherRooms, undoOtherRooms } from "@/lib/applyToRooms"
import type { RoomOutcome, RoomsUndo } from "@/lib/applyToRooms"
import type { DesignSource } from "@/lib/planForRoom"
import { RoomTypePicker } from "./RoomTypePicker"
import { useGuestGate } from "@/lib/guestGate"
import { track } from "@/lib/track"
import { trimLabel, trimProfileDef } from "@/lib/trimProfiles"

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"]
const MAX_IMAGE_BYTES = 10 * 1024 * 1024

interface AiBuilderSheetProps {
  open: boolean
  onOpenChange(open: boolean): void
  /** Saves the room. Given, a design is saved the moment it is applied; absent, the person is told to save. */
  onSave?: () => Promise<void>
  roomId: string
  /** The apartment the room is in: given, a design applied here can be applied to its other rooms too. */
  aptId?: string | null
  /** The room's kind (mehmonxona, yotoqxona...), so the pieces made for it are offered first. */
  roomType?: string
  /** A Pinterest pin to start from, e.g. one shared to the mobile app (`?ai_pin=`). */
  initialPinUrl?: string | null
}

/** The server answers errors as {"detail": "..."}; apiClient throws the raw body. */
function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : ""
  try {
    const detail = JSON.parse(raw)?.detail
    if (typeof detail === "string") return detail
  } catch {
    /* not JSON */
  }
  return i18n.t("ai.xato")
}

export function zoneLabel(zone: string): string {
  if (zone === "center") return i18n.t("ai.markaz")
  if (zone.startsWith("wall_")) return `${zone.slice(5)} ${i18n.t("ai.chetki_devor")}`
  if (zone.startsWith("corner_")) {
    const rest = zone.slice(7)
    // corner_<a>_<b>; the old four-wall spelling is corner_AB.
    const [a, b] = rest.includes("_") ? rest.split("_") : [rest.slice(0, 1), rest.slice(1)]
    return `${a}–${b} ${i18n.t("ai.burchak")}`
  }
  return zone
}

function PartRow({
  id, title, enabled, checked, onChange, children,
}: {
  id: keyof DesignParts; title: string; enabled: boolean; checked: boolean
  onChange(on: boolean): void; children: React.ReactNode
}) {
  return (
    <label
      htmlFor={`ai-part-${id}`}
      className={`flex items-start gap-3 rounded-xl border px-3 py-2.5 ${
        enabled ? "border-gray-200 bg-white" : "border-gray-100 bg-gray-50 opacity-50"
      }`}
    >
      <input
        id={`ai-part-${id}`}
        type="checkbox"
        checked={enabled && checked}
        disabled={!enabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-4 w-4 accent-[#3B63DE]"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-gray-900">{title}</span>
        <span className="mt-0.5 block text-xs leading-snug text-gray-600">{children}</span>
      </span>
    </label>
  )
}

/** "Zal (boshqa oynada o'zgartirilgan), ...": the rooms not written, each with why. */
function skippedList(outcomes: RoomOutcome[]): string {
  return outcomes
    .filter((o) => o.status !== "applied")
    .map((o) => i18n.t("ai.xona_sabab", { name: o.name, reason: i18n.t(o.status === "changed" ? "ai.rooms_changed" : "ai.rooms_failed") }))
    .join(", ")
}

/** "Yotoqxona (Kiyim shkafi), ...": the rooms written where some of their set found no place. */
function droppedList(outcomes: RoomOutcome[]): string {
  return outcomes
    .filter((o) => o.dropped?.length)
    .map((o) => i18n.t("ai.xona_sabab", { name: o.name, reason: o.dropped!.join(", ") }))
    .join(", ")
}

/**
 * The other rooms' undo after one more apply: a room written before keeps the state it had before the
 * first apply, with the guard our latest write gave it; a room this apply skipped keeps its entry.
 */
export function mergeRoomsUndo(before: RoomsUndo | null, written: RoomsUndo): RoomsUndo | null {
  const merged = [...(before ?? [])]
  for (const entry of written) {
    const at = merged.findIndex((u) => u.roomId === entry.roomId)
    if (at < 0) merged.push(entry)
    else merged[at] = { ...merged[at], writtenAt: entry.writtenAt }
  }
  return merged.length > 0 ? merged : null
}

// Keep polling, pending previews and undo scoped to one visit, including A → B → A.
export function AiBuilderSheet(props: AiBuilderSheetProps) {
  return <RoomAiBuilderSheet key={props.roomId} {...props} />
}

function RoomAiBuilderSheet({ open, onOpenChange, onSave, roomId, aptId, roomType: roomTypeProp, initialPinUrl }: AiBuilderSheetProps) {
  const { t } = useTranslation()
  const floorLabel = ({ type, pattern }: { type: string; pattern: string | null }) => {
    const label = FLOOR_PATTERN_DEFS.find(p => p.id === pattern)?.labelKey
    return [t(`studio.existing_finish.floor.${type}` as 'studio.existing_finish.floor.tile', { defaultValue: type }), label && t(label)].filter(Boolean).join(' · ')
  }
  const queryClient = useQueryClient()
  const { guest, gate, promptIfRequired } = useGuestGate()
  // The apartment's rooms, shared with the studio's own list (`useFlatRooms`).
  const { data: aptRooms } = useQuery({
    queryKey: ["apt-rooms", aptId],
    queryFn: () => getRooms(aptId!),
    enabled: !!aptId,
    staleTime: 5_000,
  })
  // The picker below changes the room's kind; the next request, preset or layout uses the new one.
  // Only while the store holds this room: during a room switch it still holds the one left behind.
  const pickedType = useRoomStore((s) => (s.roomId && s.roomId !== roomId ? null : s.roomType))
  const roomName = useRoomStore((s) => s.name)
  // The room's own kind, else the one the studio guessed, else the guess from its name.
  const roomType = effectiveRoomType(pickedType ?? roomTypeProp, roomName)
  const [prompt, setPrompt] = React.useState("")
  // An inspiration image, kept until the user removes it, so "Boshqa variant" asks again with it.
  const [selectedImage, setImage] = React.useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null)
  const [imageError, setImageError] = React.useState("")
  // A Pinterest pin link: the other inspiration source. One source at a time.
  const [selectedPin, setPinUrl] = React.useState<string | null>(initialPinUrl ?? null)
  const [pinInput, setPinInput] = React.useState("")
  // Three ways to a design, one at a time: a ready-made style, the user's own words, or a picture.
  // A picture or pin attached from anywhere (a pin pasted into the request box) shows its tab.
  const [tab, setTab] = React.useState<"styles" | "words" | "image">(initialPinUrl ? "image" : "styles")
  // A hidden attachment must never accompany a text request.
  const image = tab === "image" ? selectedImage : null
  const pinUrl = tab === "image" ? selectedPin : null
  const [preview, setPreview] = React.useState<AiDesignPlan | null>(null)
  const fileInput = React.useRef<HTMLInputElement>(null)
  const [running, setRunning] = React.useState(false)
  const [plan, setPlan] = React.useState<AiDesignPlan | null>(null)
  // The three variants with the pictures the AI drew (spec 2026-12-18): filled by polling while they run.
  const { set: concepts, replace: setConcepts } = useAiConceptSet()
  const [appliedKind, setAppliedKind] = React.useState<ConceptKind | null>(null)
  // «Bugungi 3 variantli dizaynlar tugadi»: the single design is given instead, and this says why.
  const [limitNote, setLimitNote] = React.useState("")
  // The server offers no three variants today (turned off): the style card's button is not shown.
  const [conceptsOff, setConceptsOff] = React.useState(false)
  // The fallback plan of a set already put in the room: not applied twice.
  const fallbackDone = React.useRef<string | null>(null)
  // A restored set can still be running. Its eventual fallback also needs an explicit tap.
  const [historyId, setHistoryId] = React.useState<string | null>(null)
  const hasHistory = !!concepts && concepts.id === historyId
  const latestAsked = React.useRef<string | null>(null)
  const startedHere = React.useRef(false)
  // The style card the shown set was asked from: «Boshqa variant» of it asks with that style again.
  const conceptStyle = React.useRef<ConceptStyle | null>(null)
  // The designs this same request already gave: "Boshqa variant" sends them, so the next one differs.
  const seen = React.useRef<{ key: string; avoid: AiDesignAvoid[] }>({ key: "", avoid: [] })
  const [parts, setParts] = React.useState<DesignParts>(ALL_PARTS)
  // What the user wants changed, chosen before a design: a style or an AI design touches only these.
  const [wanted, setWanted] = React.useState<DesignParts>(ALL_PARTS)
  const wantsSomething = wanted.walls || wanted.floor || wanted.lights || wanted.furniture
  const [error, setError] = React.useState("")
  const [noticeKey, setNoticeKey] = React.useState<"" | "ai.qollandi_saqlang" | "ai.saqlanmoqda" | "ai.qollandi_saqlandi" |
    "ai.qollandi_saqlanmadi" | "ai.qaytarildi" | "ai.qaytarildi_saqlandi" | "ai.qaytarildi_saqlanmadi">("")
  const notice = noticeKey ? t(noticeKey) : ""
  const dirty = useRoomStore(s => s.isDirty)
  // A successful background retry (or opening the other copy) retires the
  // failure. The header shows the actual save time.
  React.useEffect(() => {
    if (!dirty && (noticeKey === "ai.qollandi_saqlanmadi" || noticeKey === "ai.qaytarildi_saqlanmadi")) setNoticeKey("")
  }, [dirty, noticeKey])
  // What the last design really put in the room: what did not fit, what stood in for what, and what was
  // placed. It stays under the summary while the design does (the notice line moves on).
  const [applied, setApplied] = React.useState<AppliedCounts | null>(null)
  // The room as it was before this session's AI design: what "Qaytarish" goes back to, and what a new
  // variant starts from, so variants replace one another instead of piling up.
  const [undo, setUndo] = React.useState<DesignSnapshot | null>(null)
  const [planning, setPlanning] = React.useState(false)
  type Layout = Parameters<React.ComponentProps<typeof SpacePlanner>["apply"]>[0]
  const [arranged, setArranged] = React.useState<{ before: Layout; after: Layout } | null>(null)
  // Never restore a stale layout over a later manual edit or a newly added item.
  const layoutUndo = useRoomStore(s => arranged && s.furniture === arranged.after.furniture &&
    s.lights === arranged.after.lights && s.washers === arranged.after.washers ? arranged.before : null)
  const [barHidden, setBarHidden] = React.useState(false)
  // What the design in the room was made from: what the apartment's other rooms are designed from.
  const [source, setSource] = React.useState<DesignSource | null>(null)
  // The other rooms as they were before the first "Barcha xonalarga qo'llash", for "Qaytarish". Kept
  // across new designs of this room; cleared by a room switch, or once the other rooms are put back.
  const [roomsUndo, setRoomsUndo] = React.useState<RoomsUndo | null>(null)
  const [roomsNotice, setRoomsNotice] = React.useState("")
  const [confirmRooms, setConfirmRooms] = React.useState(false)
  const [roomsBusy, setRoomsBusy] = React.useState(false)
  // Furniture the user switched off. A plan that found no furniture for this room has the part off too,
  // but another room may well find some: only the user's own choice keeps it out of the others.
  const [furnitureOffByUser, setFurnitureOffByUser] = React.useState(false)
  // Set at once, where the busy state waits for a render: a second tap is not a second write.
  const roomsInFlight = React.useRef(false)
  // The room open now: a bulk result that lands after a switch belongs to the room it was made for.
  const roomIdRef = React.useRef<string | null>(roomId)
  React.useLayoutEffect(() => {
    roomIdRef.current = roomId
    return () => { roomIdRef.current = null }
  }, [roomId])

  // A late response can still call into the shared scene store after this sheet unmounts.
  function currentRoom() {
    const loaded = useRoomStore.getState().roomId
    return roomIdRef.current === roomId && (!loaded || loaded === roomId)
  }

  // Opening the panel on a room with a recent set shows it again: no request to the AI, no charge.
  React.useEffect(() => {
    if (!open || guest || concepts || latestAsked.current === roomId) return
    latestAsked.current = roomId
    const forRoom = roomId
    getLatestAiConcepts(roomId)
      .then((found) => {
        if (!found || roomIdRef.current !== forRoom) return
        if (startedHere.current || !found.id || typeof found.prompt !== "string") return
        setHistoryId(found.id)
        setConcepts(found)
      })
      .catch(() => undefined)
  }, [open, guest, concepts, roomId, setConcepts])
  const onSaveRef = React.useRef(onSave)
  onSaveRef.current = onSave
  // Saves go one after another: a second design applied while the first is still being saved must not be skipped.
  const saveChain = React.useRef<Promise<unknown>>(Promise.resolve())
  const catalogFurniture = useRoomStore((s) => s.catalogFurniture)
  const wallIds = useRoomStore((s) => s.geometry.walls.map((w) => w.id).join('|'))

  /** Saves the room; true when it did (the studio clears its unsaved mark only on success). */
  function persist(): Promise<boolean> {
    if (!onSaveRef.current) return Promise.resolve(false)
    const run = saveChain.current.then(() => currentRoom() ? onSaveRef.current?.() : undefined)
    saveChain.current = run.catch(() => undefined)
    return run.then(() => !useRoomStore.getState().isDirty, () => false)
  }

  /**
   * Puts a plan into the room, starting from how the room was before any AI design this session, and
   * saves it. The design is seen at once and kept; undoing it is one tap.
   */
  async function commit(next: AiDesignPlan, nextParts: DesignParts) {
    setArranged(null)
    const base = undo ?? snapshotDesign()
    if (undo) restoreDesign(undo)
    setUndo(base)
    setBarHidden(false)
    // The flat's rooms too, so a door a neighbour stores in the wall it shares with this room is kept clear.
    const applied = applyDesignPlan(next, nextParts, catalogFurniture, roomType, aptRooms ? { roomId, rooms: aptRooms } : undefined)
    setApplied(applied)
    // What did not fit is named under the summary, where it stays: not in the status line too.
    if (!onSaveRef.current) {
      setNoticeKey("ai.qollandi_saqlang")
      return
    }
    setNoticeKey("ai.saqlanmoqda")
    setNoticeKey((await persist()) ? "ai.qollandi_saqlandi" : "ai.qollandi_saqlanmadi")
  }

  React.useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

  const historicalPlan = hasHistory && concepts.status === "fallback" ? concepts.fallback_plan : null

  function pickImage(file: File | undefined) {
    if (!file) return
    if (!IMAGE_TYPES.includes(file.type)) { setImageError(t("ai.rasm_turi_xato")); return }
    if (file.size > MAX_IMAGE_BYTES) { setImageError(t("ai.rasm_hajmi_xato")); return }
    setImageError("")
    setPinUrl(null)
    setImage(file)
    setPreviewUrl(URL.createObjectURL(file))
    setTab("image")
  }

  function takePin(text: string) {
    removeImage()
    setImageError("")
    setPinInput("")
    setPinUrl(text.trim())
    setTab("image")
  }

  /** The link is taken when it is complete: pasted, or left with blur / Enter. Checking
   *  on every keystroke took "https://www.pinterest.c" mid-typing and kept it truncated. */
  function commitPinInput(text: string = pinInput) {
    if (!text.trim()) return
    if (looksLikePinUrl(text)) takePin(text)
    else setImageError(t("ai.pin_xato"))
  }

  function pastePin(e: React.ClipboardEvent<HTMLInputElement>) {
    e.preventDefault()
    const pasted = e.clipboardData.getData("text")
    const text = findPinUrl(pasted) ?? pasted
    setPinInput(text)
    commitPinInput(text)
  }

  /** A pin link pasted into the prompt box is meant as the source, not as words. */
  function pastePrompt(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const found = findPinUrl(e.clipboardData.getData("text"))
    if (!found) return
    e.preventDefault()
    takePin(found)
  }

  function removeImage() {
    setImage(null)
    setPreviewUrl(null)
    if (fileInput.current) fileInput.current.value = ""
  }

  // No new design while the other rooms are being written from this one.
  const conceptsRunning = concepts?.status === "running"
  // «Boshqa variant» only for the words that gave what is shown; new words are a new request, named so.
  const askingAgain = tab !== "image" && (
    (!!concepts && concepts.prompt.trim() === prompt.trim()) ||
    (!!plan && !concepts && seen.current.key === `${roomId}|${roomType ?? ""}|${prompt.trim()}`)
  )
  const canSend = !running && !conceptsRunning && !roomsBusy && wantsSomething && (tab === "image" ? !!(pinUrl || image) : prompt.trim().length >= 3)

  // Only an explicit refusal permits another request. A lost response may already have cost a try.
  async function startConcepts(text: string, style: ConceptStyle | null = null): Promise<"started" | "fallback" | "stop"> {
    // The same words as the set shown: «Boshqa variant», told to differ from it. New words: a new request.
    const again = !!concepts && concepts.prompt.trim() === text
    const asStyle = style ?? (again ? conceptStyle.current : null)
    try {
      const started = asStyle
        ? await startAiConcepts(roomId, text, roomType, again ? concepts?.id : undefined, asStyle)
        : await startAiConcepts(roomId, text, roomType, again ? concepts?.id : undefined)
      if (!currentRoom()) return "stop"
      conceptStyle.current = asStyle
      startedHere.current = true
      setHistoryId(null)
      setConcepts(started)
      setAppliedKind(null)
      return "started"
    } catch (err) {
      if (!currentRoom() || promptIfRequired(err)) return "stop"
      const refusal = conceptRefusal(err)
      if (refusal === "ai_concepts_limit") setLimitNote(t("ai.konsepsiya_limit"))
      if (refusal === "ai_concepts_off") setConceptsOff(true)
      if (refusal) return "fallback"
      setError(errorText(err))
      return "stop"
    }
  }

  /** A single plan (a picture, a pin, the fallback of a set, or no three variants today): shown and put in. */
  async function showSingle(next: AiDesignPlan) {
    if (!currentRoom()) return
    const nextParts = {
      walls: wanted.walls && !!next.walls.main, floor: wanted.floor && !!next.floor,
      lights: wanted.lights && next.lights.length > 0, furniture: wanted.furniture && next.furniture.length > 0,
    }
    setPlan(next)
    setParts(nextParts)
    newSource({ kind: "ai", plan: next, wallIds: wallIds ? wallIds.split("|") : [] })
    // The sheet covers and dims the room: close it to show the design.
    close()
    await commit(next, nextParts)
  }

  /** A card's «Qo'llash»: that variant replaces whatever variant is in the room. */
  async function applyVariant(variant: AiConceptVariant) {
    if (!variant.plan || roomsBusy || running || !wantsSomething) return
    setAppliedKind(variant.kind)
    await showSingle(variant.plan)
  }

  async function retryVariant(kind: ConceptKind) {
    if (!concepts) return
    setError("")
    try {
      const retried = await retryAiConceptVariant(concepts.id, kind)
      if (currentRoom()) setConcepts(retried)
    } catch (err) {
      if (currentRoom()) setError(errorText(err))
    }
  }

  // No picture could be drawn: the server made the single design instead, and it is shown as one.
  React.useEffect(() => {
    if (hasHistory || concepts?.status !== "fallback" || !concepts.fallback_plan || fallbackDone.current === concepts.id) return
    fallbackDone.current = concepts.id
    void showSingle(concepts.fallback_plan)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [concepts?.status, concepts?.id, hasHistory])

  async function generate(e?: React.FormEvent) {
    e?.preventDefault()
    if (!canSend) return
    // The AI designer is paid: a guest of the app is asked to sign up instead.
    if (gate("ai_design")) return
    setRunning(true)
    setError("")
    setNoticeKey("")
    track("ai_build_started", { source: pinUrl ? "pin" : image ? "image" : "text" })
    // Words alone: three variants with the pictures the AI draws, when the server offers them today.
    if (!pinUrl && !image) {
      const started = await startConcepts(prompt.trim())
      if (!currentRoom() || started !== "fallback") {
        setRunning(false)
        return
      }
    }
    let next: AiDesignPlan
    const key = `${roomId}|${roomType ?? ""}|${prompt.trim()}`
    const avoid = plan && seen.current.key === key ? seen.current.avoid : []
    try {
      next = pinUrl
        ? await aiDesignFromPin(roomId, pinUrl, prompt.trim(), roomType)
        : image
          ? await aiDesignFromImage(roomId, image, prompt.trim(), roomType)
          : avoid.length
            ? await aiDesign(roomId, prompt.trim(), roomType, avoid)
            : await aiDesign(roomId, prompt.trim(), roomType)
    } catch (err) {
      if (!currentRoom() || promptIfRequired(err)) return
      setPlan(null)
      setApplied(null)
      setError(errorText(err))
      return
    } finally {
      setRunning(false)
    }
    if (!currentRoom()) return
    if (pinUrl || image) {
      setPreview(next)
      return
    }
    seen.current = { key, avoid: [...avoid, avoidOf(next)].slice(-3) }
    setAppliedKind(null)
    await showSingle(next)
  }

  /**
   * A ready-made style: free and at once, no request, it works with the AI down (owner's choice C,
   * 2026-12-19). Three AI variants of it are asked for apart, with the button under the cards.
   */
  async function usePreset(id: string) {
    if (roomsBusy || running || conceptsRunning || !wantsSomething) return
    // The bed is picked to fit the room's size, read as the backend reads it for the AI.
    const roomSize = roomSizeOf(useRoomStore.getState().geometry)
    const next = presetPlan(id, catalogFurniture.filter(isOfferedFurniture), roomType, wallIds ? wallIds.split('|') : undefined, roomSize)
    if (!next) return
    setError("")
    const nextParts = { ...wanted, furniture: wanted.furniture && next.furniture.length > 0 }
    setPlan(next)
    setParts(nextParts)
    newSource({ kind: "preset", id })
    close()
    await commit(next, nextParts)
  }

  /** «✨ AI bilan 3 variant» under an applied style card: the paid three variants, with the style's name as the words. */
  async function presetConcepts(id: string) {
    const preset = DESIGN_PRESETS.find((p) => p.id === id)
    if (!preset || guest || running || conceptsRunning || roomsBusy || !wantsSomething) return
    const text = t(preset.labelKey)
    setRunning(true)
    setError("")
    // The card's description goes with its name: the server adds the preset's own palette.
    const started = await startConcepts(text, { id: preset.id, note: t(preset.summaryKey) })
    setRunning(false)
    if (started === "started" && currentRoom()) {
      // The cards and «Boshqa variant» live on the words tab, with the style's name as the request.
      setPrompt(text)
      setTab("words")
    }
  }

  /**
   * A new design for this room. The other rooms keep what the last "Barcha xonalarga qo'llash" gave
   * them, and their undo stays: one "Qaytarish" still puts every room back as it was before.
   */
  function newSource(next: DesignSource) {
    setSource(next)
    setFurnitureOffByUser(!wanted.furniture)
    setRoomsNotice("")
  }

  /** After rooms were written: the apartment's list, and each room written, are read again. */
  function refreshRooms(outcomes: RoomOutcome[]) {
    void queryClient.invalidateQueries({ queryKey: ["apt-rooms", aptId] })
    for (const o of outcomes) {
      if (o.status !== "applied") continue
      void queryClient.invalidateQueries({ queryKey: ["room", o.roomId] })
      void queryClient.invalidateQueries({ queryKey: ["studio-nav-total", o.roomId] })
    }
  }

  /** Puts the design into every other room of the apartment; what was skipped is named, with why. */
  async function applyToAllRooms() {
    if (!aptId || !source || roomsInFlight.current) return
    roomsInFlight.current = true
    setRoomsBusy(true)
    const forRoom = roomId
    try {
      const { outcomes, undo: written } = await applyToOtherRooms({
        aptId, currentRoomId: roomId, source, parts: roomsParts, catalog: catalogFurniture,
      })
      refreshRooms(outcomes)
      if (roomIdRef.current !== forRoom) return
      setRoomsUndo((before) => mergeRoomsUndo(before, written))
      const count = outcomes.filter((o) => o.status === "applied").length
      const skipped = skippedList(outcomes)
      const dropped = droppedList(outcomes)
      setRoomsNotice([
        count > 0 && t("ai.xonalarga_qollandi", { count }),
        dropped && t("ai.joy_yetmadi_royxat", { list: dropped }),
        skipped && t("ai.xonalar_otkazildi", { list: skipped }),
      ].filter(Boolean).join(" "))
    } catch {
      if (roomIdRef.current === forRoom) setRoomsNotice(t("ai.xonalar_xato"))
    } finally {
      roomsInFlight.current = false
      setRoomsBusy(false)
      setConfirmRooms(false)
    }
  }

  /** Switching a part on or off shows the change at once, and keeps it saved. */
  function changeParts(next: DesignParts) {
    setParts(next)
    if (next.furniture !== parts.furniture) setFurnitureOffByUser(!next.furniture)
    if (plan && undo) void commit(plan, next)
  }

  async function revert() {
    if (!undo || roomsInFlight.current) return
    setArranged(null)
    restoreDesign(undo)
    setUndo(null)
    setAppliedKind(null)
    setPlan(null)
    setApplied(null)
    setSource(null)
    // The other rooms go back alongside this one's save; what was said of them no longer holds.
    setRoomsNotice("")
    const others = roomsUndo ? revertOtherRooms(roomsUndo) : null
    setRoomsUndo(null)
    if (!onSaveRef.current) setNoticeKey("ai.qaytarildi")
    else {
      setNoticeKey("ai.saqlanmoqda")
      setNoticeKey((await persist()) ? "ai.qaytarildi_saqlandi" : "ai.qaytarildi_saqlanmadi")
    }
    await others
  }

  /** Puts the other rooms back; a room changed since is left as it is, and named. */
  async function revertOtherRooms(written: RoomsUndo) {
    roomsInFlight.current = true
    setRoomsBusy(true)
    const forRoom = roomId
    try {
      const outcomes = await undoOtherRooms(written)
      refreshRooms(outcomes)
      if (roomIdRef.current !== forRoom) return
      const count = outcomes.filter((o) => o.status === "applied").length
      const skipped = skippedList(outcomes)
      setRoomsNotice([count > 0 && t("ai.xonalar_qaytarildi", { count }), skipped && t("ai.xonalar_qaytarilmadi", { list: skipped })].filter(Boolean).join(" "))
    } finally {
      roomsInFlight.current = false
      setRoomsBusy(false)
    }
  }

  async function arrange(layout: Layout, reverting = false) {
    if (!currentRoom()) return
    const { furniture, washers, lights } = useRoomStore.getState()
    setArranged(reverting ? null : { before: { furniture, washers, lights }, after: layout })
    setBarHidden(false)
    useRoomStore.setState({ ...layout, isDirty: true })
    close()
    if (!onSaveRef.current) return setNoticeKey(reverting ? "ai.qaytarildi" : "ai.qollandi_saqlang")
    setNoticeKey("ai.saqlanmoqda")
    const saved = await persist()
    setNoticeKey(reverting ? (saved ? "ai.qaytarildi_saqlandi" : "ai.qaytarildi_saqlanmadi") : (saved ? "ai.qollandi_saqlandi" : "ai.qollandi_saqlanmadi"))
  }
  function close() {
    setPlanning(false)
    onOpenChange(false)
  }

  const countedNames = (list: Array<{ name: string; count: number }>) =>
    list.map(({ name, count }) => t("ai.dropped_item", { name, count })).join(", ")
  // The furniture as placed, once it is in the room; the plan's own list while it is switched off.
  const furnitureLine = applied && parts.furniture
    ? countedNames(applied.placed)
    : plan?.furniture.map((f) => f.zone ? `${f.name} (${zoneLabel(f.zone)})` : f.name).join(", ")
  // The lights as put in, once they are: a floor lamp with nowhere clear to stand is not among them.
  const lightNames = (applied && parts.lights ? applied.placedLights : plan?.lights ?? [])
    .map((l) => `${t(lightType(l.type).nameKey)} (${zoneLabel(l.zone)})`)
  // What was left out: the pieces, then the lights by their type's name.
  const leftOut = applied
    ? [...applied.dropped, ...applied.droppedLights.map((l) => ({ name: t(lightType(l.type).nameKey), count: l.count, role: l.type }))]
    : []
  const main = plan?.walls.main
  // The ceiling and the cornice the plan sets; an AI plan may name only some of them (or only the
  // skirting, which is not listed), and then nothing or less is shown.
  const trim = plan?.trim
  const trimLine = trim
    ? [
        trim.ceiling && `${t("ai.shift_label")}: ${t(ceilingDesign(trim.ceiling.design).labelKey)}`,
        trim.cornice === undefined
          ? null
          : trim.cornice
            ? `${t("ai.galtel_label")} ${trimLabel(trimProfileDef(trim.cornice.id, "cornice"))}`
            : t("ai.galtel_yoq"),
      ].filter(Boolean).join(", ")
    : ""

  // The parts the other rooms get: this room's, but furniture unless the user switched it off.
  const roomsParts: DesignParts = { ...parts, furniture: !furnitureOffByUser }
  // Offered once a design is in the room, in an apartment of 2 rooms or more.
  const canApplyToRooms = !!aptId && !!source && !!undo && (aptRooms?.length ?? 0) >= 2
  const roomsPreview = React.useMemo(
    () => (confirmRooms && source ? previewOtherRooms((aptRooms ?? []).filter((r) => r.id !== roomId), source, catalogFurniture) : []),
    [confirmRooms, source, aptRooms, roomId, catalogFurniture],
  )

  const requestClose = () => {
    if (!running && !conceptsRunning && !roomsBusy) close()
  }
  const body = planning && open
    ? <SpacePlanner back={() => setPlanning(false)} close={close} apply={layout => void arrange(layout)} /> : (
      <div className="mx-auto flex h-full w-full max-w-2xl flex-col gap-3 overflow-y-auto px-4 pb-4">
        <PanelHeader className="sticky top-0 z-10 border-b border-slate-100"
          title={t("ai.builder_title")} close={requestClose} disabled={running || conceptsRunning || roomsBusy} />
        <PlannerEntry disabled={running || conceptsRunning || roomsBusy} onClick={() => setPlanning(true)} />
        <RoomTypePicker roomId={roomId} fallback={roomTypeProp} disabled={running} preselectGuess />
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-gray-500">{t("ai.nimani_ozgartirsin")}</p>
          <div className="flex flex-wrap gap-1.5">
            {([["walls", t("ai.qism_devor")], ["floor", t("ai.qism_pol")], ["lights", t("ai.qism_chiroq")], ["furniture", t("ai.qism_mebel")]] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={wanted[id]}
                disabled={running || (conceptsRunning && !hasHistory)}
                onClick={() => setWanted((w) => ({ ...w, [id]: !w[id] }))}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60 ${
                  wanted[id] ? "border-[#3B63DE] bg-[#3B63DE]/10 text-[#2F55D4]" : "border-gray-200 bg-white text-gray-500"
                }`}
              >
                {wanted[id] && <Check size={12} aria-hidden="true" />}
                {label}
              </button>
            ))}
          </div>
          {!wantsSomething && <p role="status" className="text-xs text-amber-700">{t("ai.kamida_bitta_qism")}</p>}
        </div>
        <div role="tablist" aria-label={t("ai.tab_list")} className="flex gap-1 rounded-full bg-gray-100 p-1">
          {([["styles", t("ai.tab_styles")], ["words", t("ai.tab_words")], ["image", t("ai.tab_image")]] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`ai-tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`ai-panel-${id}`}
              onClick={() => setTab(id)}
              className={`flex-1 rounded-full px-2 py-1.5 text-xs font-semibold transition ${
                tab === id ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id="ai-panel-styles" aria-labelledby="ai-tab-styles" hidden={tab !== "styles"} className="space-y-1.5">
          <p className="text-xs font-semibold text-gray-500">{t("ai.tayyor_uslublar")}</p>
          <PresetCards onPick={(id) => void usePreset(id)} selected={source?.kind === "preset" ? source.id : null} disabled={roomsBusy || !wantsSomething} />
          {source?.kind === "preset" && !guest && !conceptsOff && (
            <div className="space-y-1 pt-1">
              <button
                type="button"
                disabled={!!limitNote || running || conceptsRunning || roomsBusy || !wantsSomething}
                onClick={() => void presetConcepts(source.id)}
                className="w-full rounded-full border border-[#3B63DE]/30 bg-[#3B63DE]/10 px-4 py-2 text-sm font-semibold text-[#2F55D4] hover:bg-[#3B63DE]/20 disabled:opacity-60"
              >
                {t("ai.konsepsiya_uslubdan")}
              </button>
              {limitNote && <p className="text-xs text-amber-700">{limitNote}</p>}
            </div>
          )}
        </div>

        <form
          onSubmit={generate}
          role="tabpanel"
          id={tab === "image" ? "ai-panel-image" : "ai-panel-words"}
          aria-labelledby={tab === "image" ? "ai-tab-image" : "ai-tab-words"}
          hidden={tab === "styles"}
          className="space-y-2"
        >
          <div hidden={tab !== "image"} className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                ref={fileInput}
                type="file"
                accept={IMAGE_TYPES.join(",")}
                aria-label={t("ai.rasm_input")}
                className="hidden"
                onChange={(e) => pickImage(e.target.files?.[0])}
              />
              <button
                type="button"
                disabled={running}
                onClick={() => fileInput.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-[#3B63DE] hover:text-[#3B63DE] disabled:opacity-60"
              >
                <ImagePlus size={14} aria-hidden="true" />
                {t("ai.rasm_qoshish")}
              </button>
              {previewUrl && (
                <div className="relative">
                  <img src={previewUrl} alt={t("ai.rasm_preview")} className="h-12 w-12 rounded-xl object-cover" />
                  <button
                    type="button"
                    aria-label={t("ai.rasm_olib_tashlash")}
                    onClick={removeImage}
                    disabled={running}
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-gray-900 text-[10px] text-white"
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>
            {pinUrl ? (
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[#E60023]/10 px-3 py-1.5 text-xs font-semibold text-[#B8001C]">{t("ai.pin_chip")}</span>
                <button
                  type="button"
                  aria-label={t("ai.pin_olib_tashlash")}
                  onClick={() => setPinUrl(null)}
                  disabled={running}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-900 text-[10px] text-white"
                >
                  ✕
                </button>
              </div>
            ) : (
              <input
                type="url"
                value={pinInput}
                onChange={(e) => { setPinInput(e.target.value); setImageError("") }}
                onPaste={pastePin}
                onBlur={() => commitPinInput()}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitPinInput() } }}
                placeholder={t("ai.pin_placeholder")}
                aria-label={t("ai.pin_label")}
                disabled={running}
                className="w-full rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#3B63DE]/40"
              />
            )}
          </div>
          {tab === "image" && imageError && <p role="alert" className="text-xs text-red-600">{imageError}</p>}
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onPaste={pastePrompt}
            placeholder={tab === "image" ? t("ai.rasm_placeholder") : t("ai.builder_placeholder")}
            disabled={running}
            rows={3}
            maxLength={500}
            aria-label={t("ai.dizayn_tavsifi")}
            className="w-full resize-none rounded-2xl bg-soft px-3 py-2 text-sm shadow-soft-pressed focus:outline-none focus:shadow-soft-pressed-deep disabled:opacity-60"
          />
          <p hidden={tab !== "words"} className="pt-1 text-xs font-semibold text-gray-500">{t("ai.ai_namunalari")}</p>
          <div hidden={tab !== "words"} data-part="examples" className={`${tab === "words" ? "flex" : "hidden"} flex-wrap gap-1.5`}>
            {hasHistory && concepts.prompt && prompt !== concepts.prompt && (
              <button type="button" disabled={running} onClick={() => setPrompt(concepts.prompt)}
                className="max-w-full truncate rounded-full border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                {concepts.prompt}
              </button>
            )}
            {t("ai.dizayner_misollar", { returnObjects: true }).map((example) => (
              <button
                key={example}
                type="button"
                disabled={running}
                onClick={() => setPrompt(example)}
                className="rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-700 hover:border-[#3B63DE] hover:text-[#3B63DE] disabled:opacity-60"
              >
                {example}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={!canSend}
            className="w-full rounded-full bg-gradient-to-br from-[#6C87F2] to-[#3B63DE] py-3 text-sm font-semibold text-white shadow-soft-accent transition-[box-shadow,transform] duration-200 ease-out hover:-translate-y-[1px] active:scale-[0.97] disabled:opacity-60 disabled:hover:translate-y-0"
          >
            {running || conceptsRunning ? t("ai.oylayapti") : askingAgain ? t("ai.boshqa_variant") : pinUrl ? t("ai.pindan_yarat") : tab === "image" ? t("ai.rasmdan_yarat") : concepts ? t("ai.uch_variant_yarat") : t("ai.dizayn_yarat")}
          </button>
        </form>

        {limitNote && <p role="status" className="text-xs text-amber-700">{limitNote}</p>}

        {historicalPlan && tab !== "image" && (
          <article aria-label={historicalPlan.title} className="space-y-2 rounded-2xl bg-blue-50 p-4">
            <h3 className="text-base font-bold text-gray-900">{historicalPlan.title}</h3>
            <p className="text-sm text-gray-700">{historicalPlan.summary}</p>
            <button type="button" disabled={!wantsSomething || running || roomsBusy}
              onClick={() => { setHistoryId(null); fallbackDone.current = historyId; void showSingle(historicalPlan) }}
              className="min-h-11 w-full rounded-full bg-blue-600 text-sm font-semibold text-white disabled:opacity-60">
              {t("ai.konsepsiya_qollash")}
            </button>
          </article>
        )}
        {concepts && concepts.status !== "fallback" && tab !== "image" && (
          <AiConceptCards set={concepts} appliedKind={appliedKind} onApply={(v) => void applyVariant(v)} onRetry={(k) => void retryVariant(k)} disabled={roomsBusy || running || !wantsSomething} />
        )}

        {error && !running && (
          <div role="alert" className="space-y-1">
            <p className="text-sm text-red-600">{error}</p>
            <p className="text-xs text-gray-600">{t("ai.ai_ishlamadi_uslub")}</p>
          </div>
        )}

        {plan && !running && (
          <section className="space-y-3" aria-label={plan.title}>
            <div className="rounded-2xl bg-blue-50 px-4 py-3">
              <h3 className="text-base font-bold text-gray-900">{plan.title}</h3>
              {/* Told before the layout: a sentence about a piece that did not fit would describe a room that is not there. */}
              <p className="mt-1 text-sm leading-snug text-gray-700">{applied ? summaryWithSwaps(summaryWithout(plan.summary, leftOut, [...applied.placed.map((p) => p.name), ...applied.swapped.map((s) => s.from)]), applied.swapped) : plan.summary}</p>
              {plan.image_notes && <p className="mt-2 text-xs leading-snug text-gray-600">{plan.image_notes}</p>}
              {applied && applied.ownLightsKept.length > 0 && (
                <p className="mt-2 text-xs leading-snug text-gray-600">
                  {t("ai.oz_chirogingiz_qoldi", { list: applied.ownLightsKept.map((l) => t(lightType(l.type).nameKey)).join(", ") })}
                </p>
              )}
              {applied?.missingBed && <p className="mt-2 text-sm font-medium text-amber-800">{t("ai.karavot_yoq")}</p>}
              {leftOut.length > 0 && (
                <p className="mt-2 text-xs leading-snug text-amber-800">{t("ai.joy_yetmadi_royxat", { list: countedNames(leftOut) })}</p>
              )}
              {applied?.swapped.map(({ from, to, count }) => (
                <p key={`${from}|${to}`} className="mt-1 text-xs leading-snug text-gray-600">
                  {t("ai.orniga_qoyildi", { from: t("ai.dropped_item", { name: from, count }), to })}
                </p>
              ))}
              {plan.pin_image_url && (
                <img src={plan.pin_image_url} alt={t("ai.pin_asosida")} title={t("ai.pin_asosida")} className="mt-2 h-20 rounded-xl object-cover" />
              )}
            </div>

            <PartRow id="walls" title={plan.trim ? t("ai.qism_devor_shift") : t("ai.qism_devor")} enabled={!!main} checked={parts.walls} onChange={(on) => changeParts({ ...parts, walls: on })}>
              {main?.type === "paint" && <Swatch color={main.color} label={main.color} />}
              {main?.type === "paint" && main.name && (
                <ShopLine name={main.name} storeName={main.store_name} price={main.price_uzs} unit={main.unit} imageUrl={main.image_url} color={main.color} />
              )}
              {main?.type === "shop_oboy" && (
                <ShopLine name={main.name} storeName={main.store_name} price={main.price_uzs} unit="rulon" imageUrl={main.url} />
              )}
              {main?.type === "oboy" && (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span>{t("studio.radial.oboy")}: {main.pattern}</span>
                  <Swatch color={main.base_color} />
                  <Swatch color={main.accent_color} />
                </span>
              )}
              {plan.walls.accent && (
                <span className="ml-3 inline-flex items-center gap-1.5">
                  {plan.walls.accent.wall} {t("ai.chetki_devor")}: <Swatch color={plan.walls.accent.color} label={plan.walls.accent.color} />
                </span>
              )}
              {trimLine && <span className="mt-1 block text-xs text-gray-600">{trimLine}</span>}
            </PartRow>

            <PartRow id="floor" title={t("ai.qism_pol")} enabled={!!plan.floor} checked={parts.floor} onChange={(on) => changeParts({ ...parts, floor: on })}>
              {isShopFloor(plan.floor) && (
                <ShopLine name={plan.floor.name} storeName={plan.floor.store_name} price={plan.floor.price_uzs} unit={plan.floor.unit} imageUrl={plan.floor.image_url} />
              )}
              {plan.floor && !isShopFloor(plan.floor) && (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span>{floorLabel(plan.floor)}</span>
                  {plan.floor.tint && <Swatch color={plan.floor.tint} />}
                </span>
              )}
            </PartRow>

            <PartRow id="lights" title={t("ai.qism_chiroq")} enabled={lightNames.length > 0} checked={parts.lights} onChange={(on) => changeParts({ ...parts, lights: on })}>
              {lightNames.join(", ")}
            </PartRow>

            <PartRow id="furniture" title={t("ai.qism_mebel")} enabled={plan.furniture.length > 0} checked={parts.furniture} onChange={(on) => changeParts({ ...parts, furniture: on })}>
              {furnitureLine}
            </PartRow>

            {plan.furniture.length === 0 && <p className="text-[11px] leading-snug text-gray-500">{t("ai.mebel_topilmadi")}</p>}
            <p className="text-[11px] leading-snug text-gray-500">{t("ai.izoh_qoshimcha")}</p>

            {canApplyToRooms && (
              <button
                type="button"
                disabled={roomsBusy}
                onClick={() => setConfirmRooms(true)}
                className="w-full rounded-full bg-[#3B63DE]/10 py-2.5 text-sm font-semibold text-[#2F55D4] hover:bg-[#3B63DE]/20 disabled:opacity-60"
              >
                {roomsBusy ? t("ai.qollanmoqda") : t("ai.barcha_xonalarga")}
              </button>
            )}

            {undo && (
              <button
                type="button"
                disabled={roomsBusy}
                onClick={() => void revert()}
                className="w-full rounded-full border-2 border-gray-300 py-2.5 text-sm font-semibold text-gray-700 hover:border-[#3B63DE] disabled:opacity-60"
              >
                {t("ai.qaytarish")}
              </button>
            )}
          </section>
        )}

        {notice && <p role="status" className="text-sm font-medium text-green-700">{notice}</p>}
        {roomsNotice && <p role="status" className="text-sm font-medium text-gray-700">{roomsNotice}</p>}
      </div>
  )

  return (
    <>
    <BottomSheet open={open} onOpenChange={requestClose} title={t("ai.builder_title")} defaultSnap="full">{body}</BottomSheet>

    {/* With the sheet closed the design is on screen; this says what was done and keeps undo within reach.
        Once undone, it stays while it has the other rooms to tell of. */}
    {!open && (layoutUndo || undo || roomsNotice || roomsBusy) && !barHidden && (
      <div
        role="status"
        className="fixed bottom-24 left-1/2 z-30 flex w-[calc(100vw-1.5rem)] max-w-md -translate-x-1/2 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-2xl border border-gray-200 bg-white px-3 py-2 shadow-lg"
      >
        {/* The message is what says whether it was saved: it wraps rather than being cut, and on a narrow
            screen the buttons drop to a row of their own. */}
        <div className="min-w-0 flex-1 basis-[11rem]">
          {(layoutUndo || undo) && <p className="truncate text-sm font-bold text-gray-900">{layoutUndo ? t("planner.title") : plan?.title ?? t("ai.qollandi_sarlavha")}</p>}
          <p className="text-xs leading-snug text-gray-600">{notice}</p>
          {undo && applied?.missingBed && <p className="text-xs font-medium leading-snug text-amber-800">{t("ai.karavot_yoq")}</p>}
          {limitNote && <p className="text-xs leading-snug text-amber-700">{limitNote}</p>}
          {roomsNotice && <p className="text-xs leading-snug text-gray-600">{roomsNotice}</p>}
        </div>
        {!layoutUndo && undo && concepts && appliedKind && (
          <AiConceptThumbs set={concepts} appliedKind={appliedKind} onApply={(v) => void applyVariant(v)} disabled={roomsBusy || running || !wantsSomething} />
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
        {canApplyToRooms && (
          <button type="button" disabled={roomsBusy} onClick={() => setConfirmRooms(true)} className="rounded-full bg-[#3B63DE]/10 px-3 py-1.5 text-xs font-semibold text-[#2F55D4] hover:bg-[#3B63DE]/20 disabled:opacity-60">
            {roomsBusy ? t("ai.qollanmoqda") : t("ai.barcha_xonalarga")}
          </button>
        )}
        {(layoutUndo || undo) && (
          <button type="button" disabled={roomsBusy} onClick={() => layoutUndo ? void arrange(layoutUndo, true) : void revert()} className="rounded-full px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-60">
            {t("ai.qaytarish")}
          </button>
        )}
        <button type="button" onClick={() => onOpenChange(true)} className="rounded-full bg-[#3B63DE]/10 px-3 py-1.5 text-xs font-semibold text-[#2F55D4] hover:bg-[#3B63DE]/20">
          {t("ai.batafsil")}
        </button>
        <button type="button" onClick={() => setBarHidden(true)} aria-label={t("common.yopish")} className="px-1 text-gray-400 hover:text-gray-700">✕</button>
        </div>
      </div>
    )}

    {preview && (
      <Dialog swipeToClose open={open} onOpenChange={(next) => { if (!next) setPreview(null) }}
        title={preview.title} description={preview.summary} className="break-words">
        <div className="space-y-3 text-sm">
          {(preview.pin_image_url || previewUrl) && (
            <img src={preview.pin_image_url || previewUrl || undefined} alt={t(preview.pin_image_url ? "ai.pin_asosida" : "ai.rasm_preview")}
              className="mx-auto max-h-36 rounded-xl object-contain" />
          )}
          {preview.image_notes && <p>{preview.image_notes}</p>}
          {wanted.walls && preview.walls.main && (
            <div className="flex flex-wrap items-center gap-2">{t("ai.qism_devor")}
              {preview.walls.main.type === "paint" ? <Swatch color={preview.walls.main.color} label={preview.walls.main.name || preview.walls.main.color} />
                : preview.walls.main.type === "shop_oboy" ? preview.walls.main.name : <Swatch color={preview.walls.main.base_color} />}
              {preview.walls.accent && <Swatch color={preview.walls.accent.color} />}
            </div>
          )}
          {wanted.floor && preview.floor && <div className="flex items-center gap-2">{t("ai.qism_pol")}
            {isShopFloor(preview.floor) ? preview.floor.name : <>{floorLabel(preview.floor)} {preview.floor.tint && <Swatch color={preview.floor.tint} />}</>}
          </div>}
          {wanted.lights && preview.lights.length > 0 && <p>{t("ai.qism_chiroq")}: {preview.lights.map(l => t(lightType(l.type).nameKey)).join(", ")}</p>}
          {wanted.furniture && preview.furniture.length > 0 && <p>{t("ai.qism_mebel")}: {preview.furniture.map(f => f.name).join(", ")}</p>}
          <div className="flex gap-2 pt-2">
            <button type="button" className="min-h-11 flex-1 rounded-full border border-line" onClick={() => setPreview(null)}>{t("common.bekor")}</button>
            <button type="button" className="min-h-11 flex-1 rounded-full bg-[#3B63DE] font-semibold text-white" disabled={roomsBusy || !wantsSomething}
              onClick={() => {
                setPreview(null)
                setAppliedKind(null)
                void showSingle(preview)
              }}>{t("ai.konsepsiya_qollash")}</button>
          </div>
        </div>
      </Dialog>
    )}

    {/* What each other room would get, before anything is written. */}
    <Dialog
      open={confirmRooms}
      onOpenChange={(next) => { if (!roomsBusy) setConfirmRooms(next) }}
      title={t("ai.barcha_xonalarga")}
      description={t("ai.barcha_xonalarga_izoh")}
    >
      <ul className="space-y-2">
        {roomsPreview.map((room) => (
          <li key={room.roomId} className="rounded-xl border border-line px-3 py-2">
            <p className="text-sm font-semibold">{room.name}</p>
            <p className="text-xs leading-snug text-ink-muted">
              {room.skipped === "no_walls"
                ? t("ai.xona_chizilmagan")
                : room.skipped === "failed"
                  ? t("ai.xona_hisoblanmadi")
                  : `${t(`rooms.type.${room.roomType}` as "rooms.type.mehmonxona")}${room.guessed ? ` ${t("ai.xona_taxmin")}` : ""}${
                      // With furniture switched off, none is put in: the list names none.
                      !roomsParts.furniture ? "" : `: ${room.furnitureNames.length > 0 ? room.furnitureNames.join(", ") : t("ai.xona_mebel_yoq")}`
                    }`}
            </p>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          disabled={roomsBusy}
          onClick={() => setConfirmRooms(false)}
          className="rounded-full px-4 py-2 text-sm font-semibold text-ink-muted hover:bg-black/5 disabled:opacity-60"
        >
          {t("common.bekor")}
        </button>
        <button
          type="button"
          disabled={roomsBusy}
          onClick={() => void applyToAllRooms()}
          className="rounded-full bg-gradient-to-br from-[#6C87F2] to-[#3B63DE] px-5 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          {roomsBusy ? t("ai.qollanmoqda") : t("ai.qollash")}
        </button>
      </div>
    </Dialog>
    </>
  )
}
