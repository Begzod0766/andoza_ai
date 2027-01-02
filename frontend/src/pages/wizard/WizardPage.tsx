import { adoptBlankDraft, finishDraft, readingDraft, dropDraft, useWizardRoom, type WizardRoom } from './useWizardRoom'
import { useAuthStore } from "@/store/authStore"
import { SaveFailedNote, WizardResults, type SaveFailure } from './WizardResults'
import { AddElementSheet } from './AddElementSheet'
import { wallTaken } from './openingSizes'
import { useAppThemeAttribute } from '@/hooks/useAppThemeAttribute'
import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { useRoomStore } from '@/store/roomStore'
import { keepShelf } from '@/store/keepShelf'
import type { RoomGeometry, Wall, WallElement } from '@/store/roomStore'
import { IsometricRoomPreview } from '@/components/wizard/IsometricRoomPreview'
import { WallElevationPreview } from '@/components/wizard/WallElevationPreview'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { createApartment, createRoom, createDraftRoom, getDraftRoom, updateDraftRoom, mergeRoomState } from '@/lib/api'
import { ApiError } from '@/lib/api/client'
import { wallElementsToApiPositions } from '@/lib/wallPositions'
import type { RoomStore } from '@/store/roomStoreTypes'
import { cn, formatDecimal } from '@/lib/utils'
import { Button } from '@/components/ui/Button'
import { Panel } from '@/components/ui/Panel'
import type { TFunction } from 'i18next'
import { RoomTypePicker } from '@/components/studio/RoomTypePicker'
import { guessRoomType } from '@/lib/roomType'
import { newRoomStudioPath } from '@/lib/phases'
import { sizeForType } from '@/lib/roomTypeSize'

// ─── Constants ────────────────────────────────────────────────────────────────

// TOTAL_STEPS is dynamic: geometry.walls.length + 2 (ceiling + N walls + results)

const CEILING_PRESETS = [2.5, 2.7, 3.0, 3.2]

// ─── Step transition variants ─────────────────────────────────────────────────

const stepVariants = {
  enter: (dir: number) => ({
    x: dir > 0 ? 40 : -40,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
  },
  exit: (dir: number) => ({
    x: dir > 0 ? -40 : 40,
    opacity: 0,
  }),
}

const stepTransition = { duration: 0.25, ease: [0.25, 0.46, 0.45, 0.94] }

// ─── Wall step label ──────────────────────────────────────────────────────────

function wallStepLabel(t: TFunction, wall: { id: string }, idx: number): string {
  const defaultIds = ['A', 'B', 'C', 'D']
  return t('wizard.devor_nomi', { id: defaultIds[idx] ?? wall.id })
}

// ─── Element chip ─────────────────────────────────────────────────────────────

interface ElementChipProps {
  element: WallElement
  wallLengthMm: number
  onRemove(): void
  onPositionChange(positionMm: number): void
}

function ElementChip({ element, wallLengthMm, onRemove, onPositionChange }: ElementChipProps) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = React.useState(false)

  const labelMap = { eshik: t('wizard.eshik'), deraza: t('wizard.deraza'), balkon: t('wizard.balkon') } as const

  // Resolve display position (centered when 0)
  const resolvedPos = element.position > 0
    ? element.position
    : Math.max(0, Math.round((wallLengthMm - element.width) / 2))

  const leftM = resolvedPos / 1000
  const rightM = (wallLengthMm - resolvedPos - element.width) / 1000
  const maxPos = wallLengthMm - element.width

  function handleLeft(raw: string) {
    const v = parseFloat(raw)
    if (!isNaN(v)) {
      const mm = Math.round(Math.max(0, Math.min(v * 1000, maxPos)))
      onPositionChange(mm)
    }
  }

  return (
    <div className="rounded-2xl border border-line bg-card-soft overflow-hidden">
      {/* Header row */}
      <div className="flex items-center gap-1 px-3 py-1.5">
        <button
          onClick={() => setExpanded((e) => !e)}
          className="flex-1 text-left text-xs font-medium text-ink flex items-center gap-1.5"
        >
          <span className={`text-[10px] transition-transform ${expanded ? 'rotate-90' : ''}`}>▶</span>
          {labelMap[element.type]} {formatDecimal(element.width / 1000, 2)}×{formatDecimal(element.height / 1000, 2)}{t('wizard.metr')}
        </button>
        <button onClick={onRemove} aria-label={t('common.ochirish')} className="text-ink-muted hover:text-red-400 transition-colors text-xs leading-none">✕</button>
      </div>

      {/* Position controls */}
      {expanded && (
        <div className="px-3 pb-3 space-y-2 border-t border-line">
          <p className="text-[10px] text-ink-muted pt-2">{t('wizard.joylashuv')}</p>

          {/* Slider */}
          <input
            type="range"
            min={0}
            max={maxPos}
            step={10}
            value={resolvedPos}
            onChange={(e) => onPositionChange(parseInt(e.target.value))}
            className="w-full accent-brand"
          />

          {/* Left / right dimension inputs */}
          <div className="flex items-center gap-2 text-xs">
            <label className="flex-1">
              <span className="text-ink-muted block mb-0.5">{t('wizard.sol_m')}</span>
              <input
                type="number"
                value={leftM.toFixed(2)}
                min={0}
                max={(wallLengthMm - element.width) / 1000}
                step={0.05}
                onChange={(e) => handleLeft(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 px-2 py-1 focus:outline-none focus:ring-2 focus:ring-brand"
              />
            </label>
            <div className="text-center text-ink-muted pt-4">{formatDecimal(element.width / 1000, 2)}{t('wizard.metr')}</div>
            <label className="flex-1">
              <span className="text-ink-muted block mb-0.5">{t('wizard.ong_m')}</span>
              <input
                type="number"
                readOnly
                value={Math.max(0, rightM).toFixed(2)}
                className="w-full rounded-lg border border-line bg-card px-2 py-1 text-ink-muted"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Step 0: Ceiling height ───────────────────────────────────────────────────

interface Step0Props {
  ceilingHeight: number
  onChange(h: number): void
  onNext(): void
  /** Whether the typed height can be used; the page holds "Keyingi" back
   *  while it cannot, instead of going on with the previous height. */
  onValidChange(valid: boolean): void
}

function Step0({ ceilingHeight, onChange, onNext, onValidChange }: Step0Props) {
  const { t } = useTranslation()
  // What is being typed, and the height it was typed over or set. With any other height in the store the box shows that
  // one: the store is emptied of the last room after this step is first drawn, and the box kept its 3.10 (710-5).
  const [typed, setTyped] = React.useState<{ raw: string; height: number } | null>(null)
  const own = typed?.height === ceilingHeight ? typed.raw : null
  const inputVal = own ?? (ceilingHeight / 1000).toFixed(2)
  const usable = (raw: string) => parseFloat(raw) >= 2.0 && parseFloat(raw) <= 4.0
  const valid = own === null || usable(own)
  React.useEffect(() => onValidChange(valid), [valid, onValidChange])

  function handlePreset(v: number) {
    onChange(Math.round(v * 1000))
    setTyped(null)
    onNext()
  }

  function handleInput(raw: string) {
    const height = usable(raw) ? Math.round(parseFloat(raw) * 1000) : ceilingHeight
    setTyped({ raw, height })
    if (height !== ceilingHeight) onChange(height)
  }

  return (
    <div className="space-y-5">
      <RoomTypePicker themed />

      <div>
        <h1 className="text-2xl font-extrabold text-ink">{t('wizard.shift_balandligi')}</h1>
        <p className="text-sm text-muted mt-1">{t('wizard.shift_izoh')}</p>
      </div>

      {/* Preset chips */}
      <div className="flex gap-2 flex-wrap">
        {CEILING_PRESETS.map((v) => (
          <button
            key={v}
            onClick={() => handlePreset(v)}
            className={cn(
              'rounded-full px-5 py-2.5 text-sm font-bold border transition-all',
              Math.round(v * 1000) === ceilingHeight
                ? 'border-transparent bg-gradient-to-br from-[#5B84F5] to-[#3D5FD6] text-white shadow-glow'
                : 'border-line bg-card-soft text-ink hover:border-[#5B84F5]/60',
            )}
          >
            {formatDecimal(v, 1)} {t('wizard.metr')}
          </button>
        ))}
      </div>

      {/* Numeric input */}
      <label className="block">
        <span className="text-sm font-medium text-ink">{t('wizard.aniq_qiymat')}</span>
        <input
          type="number"
          value={inputVal}
          min={2.0}
          max={4.0}
          step={0.01}
          onChange={(e) => handleInput(e.target.value)}
          className="mt-1 block w-full rounded-xl border border-line bg-card-soft px-3 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand"
        />
        {(parseFloat(inputVal) < 2.0 || parseFloat(inputVal) > 4.0) && !isNaN(parseFloat(inputVal)) && (
          <p className="mt-1 text-xs text-red-400">{t('wizard.shift_xato')}</p>
        )}
      </label>
    </div>
  )
}

// ─── Steps 1–4: Wall input ────────────────────────────────────────────────────

interface WallStepProps {
  wallIndex: number
  wall: Wall
  /** The wall across from this one in a plain rectangle (C ↔ A, D ↔ B), or null. */
  oppositeWall: Wall | null
  ceilingHeight: number
  onLengthChange(wallId: string, mm: number): void
  onAddElement(wallId: string, el: Omit<WallElement, 'id'>): void
  onRemoveElement(wallId: string, elId: string): void
  onMoveElement(wallId: string, elId: string, positionMm: number): void
  onSwapElements(wallId: string): void
}

function WallStep({
  wallIndex,
  wall,
  oppositeWall,
  ceilingHeight,
  onLengthChange,
  onAddElement,
  onRemoveElement,
  onMoveElement,
  onSwapElements,
}: WallStepProps) {
  const { t } = useTranslation()
  const [sheetOpen, setSheetOpen] = React.useState(false)
  // A rectangle's opposite walls are equal, so C and D start as "same as A / B": nothing to
  // type, only «Keyingi» (or a door). Unticked, the length is the user's own.
  const [copyA, setCopyA] = React.useState(() => !!oppositeWall && wall.length === oppositeWall.length)
  const linked = !!oppositeWall && copyA
  // While linked, it follows the opposite wall — also if that one is changed later.
  React.useEffect(() => {
    if (linked && oppositeWall && wall.length !== oppositeWall.length) onLengthChange(wall.id, oppositeWall.length)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked, oppositeWall?.length, wall.length])
  const lenM = wall.length / 1000
  const label = wallStepLabel(t, wall, wallIndex)

  function handleSlider(v: number) {
    onLengthChange(wall.id, Math.round(v * 1000))
  }

  function handleInput(raw: string) {
    const v = parseFloat(raw)
    if (!isNaN(v) && v >= 1 && v <= 12) {
      onLengthChange(wall.id, Math.round(v * 1000))
    }
  }

  function handleCopyA(checked: boolean) {
    setCopyA(checked)
    if (checked && oppositeWall) {
      onLengthChange(wall.id, oppositeWall.length)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-extrabold text-ink">{label}</h2>
        <p className="text-sm text-muted mt-0.5">
          {linked && oppositeWall
            ? t('wizard.uzunligi_olindi', { wall: oppositeWall.id })
            : t('wizard.uzunligini_kiriting')}
        </p>
      </div>

      <div className="rounded-2xl bg-[#F4F6FB] p-2">
        <WallElevationPreview
          wall={wall}
          ceilingHeight={ceilingHeight}
          wallLabel={label}
        />
      </div>

      {/* Length slider + input */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-ink">{t('wizard.uzunlik')}</span>
          <div className="flex items-center gap-1">
            <input
              type="number"
              value={lenM.toFixed(1)}
              min={1}
              max={12}
              step={0.1}
              disabled={linked}
              onChange={(e) => handleInput(e.target.value)}
              className="w-16 rounded-lg border border-line bg-card-soft px-2 py-1 text-sm text-right text-ink focus:outline-none focus:ring-2 focus:ring-brand disabled:opacity-50"
            />
            <span className="text-sm text-muted">{t('wizard.metr')}</span>
          </div>
        </div>
        <input
          type="range"
          min={1}
          max={12}
          step={0.1}
          value={lenM}
          disabled={linked}
          onChange={(e) => handleSlider(parseFloat(e.target.value))}
          className="w-full accent-brand disabled:opacity-50"
        />
      </div>

      {/* Same as the opposite wall (C ↔ A, D ↔ B) */}
      {oppositeWall && (
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={copyA}
            onChange={(e) => handleCopyA(e.target.checked)}
            className="w-4 h-4 accent-brand rounded"
          />
          <span className="text-sm text-ink">{t('wizard.devor_bilan_bir_xil', { wall: oppositeWall.id, length: formatDecimal(oppositeWall.length / 1000, 1) })}</span>
        </label>
      )}

      {/* Element chips */}
      {wall.elements.length > 0 && (
        <div className="flex flex-col gap-2">
          {wall.elements.map((el) => (
            <ElementChip
              key={el.id}
              element={el}
              wallLengthMm={wall.length}
              onRemove={() => onRemoveElement(wall.id, el.id)}
              onPositionChange={(mm) => onMoveElement(wall.id, el.id, mm)}
            />
          ))}
          {wall.elements.length === 2 && (
            <button
              type="button"
              onClick={() => onSwapElements(wall.id)}
              className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-line py-2 text-xs text-ink-muted hover:border-brand hover:text-brand transition-colors"
            >
              {t('wizard.almashtirish')}
            </button>
          )}
        </div>
      )}

      {/* Made shorter after they were put in it, or measured so by a scan. */}
      {!wallTaken(wall, ceilingHeight) && <p role="status" className="text-xs text-red-400">{t('wizard.devorda_xato')}</p>}

      {/* Add element button */}
      <button
        onClick={() => setSheetOpen(true)}
        className="flex items-center gap-2 rounded-full bg-card-soft px-4 py-2.5 text-sm font-bold text-accent transition-colors hover:bg-card-soft/70"
      >
        <span className="text-lg leading-none">+</span>
        {t('wizard.eshik_deraza_qoshish')}
      </button>

      <BottomSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={t('wizard.element_qoshish')}
        defaultSnap="half"
      >
        <AddElementSheet
          wall={wall}
          ceilingHeight={ceilingHeight}
          onAdd={(el) => onAddElement(wall.id, el)}
          onClose={() => setSheetOpen(false)}
        />
      </BottomSheet>
    </div>
  )
}

// ─── WizardPage ───────────────────────────────────────────────────────────────

export default function WizardPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const {
    draftId,
    ceilingHeight,
    geometry,
    roomId,
    wizardStep,
    designState,
    setDraftId,
    setCeilingHeight,
    setWallLength,
    addElement,
    removeElement,
    updateElement,
    swapElements,
    setWizardStep,
    loadDraftState,
    resetRoom,
    resetDesignState,
    roomType,
  } = useRoomStore()

  // The wizard sits outside AppShell, which is what normally applies the theme;
  // without this a fresh load of /wizard ignores a night choice.
  useAppThemeAttribute()

  const [searchParams] = useSearchParams()
  const existingApartmentId = searchParams.get('apartmentId') ?? null
  // Hand-drawn rooms (DrawRoomPage) already have exact wall lengths from the
  // drawing — asking the user to re-confirm each one is redundant. For this
  // entry path only, ceiling height is the one remaining real question;
  // confirming it saves the room and goes straight into its 3D view instead
  // of stepping through geometry.walls.length wall-review screens + results.
  const isFromDraw = searchParams.get('from') === 'draw'
  // A drawn or LiDAR-scanned room is handed over in the store; every other way in starts a new room.
  const isHandoff = isFromDraw || searchParams.get('from') === 'scan'
  /** This very hand-over, also after a reload of the page. */
  const { key: visit } = useLocation()

  const [step, setStep] = React.useState(0)
  const [dir, setDir] = React.useState(1)
  const [saving, setSaving] = React.useState(false)
  const [saveFailed, setSaveFailed] = React.useState<SaveFailure>(false)
  const [ceilingValid, setCeilingValid] = React.useState(true)
  // The save in flight; the next save queues behind it (see handleSave).
  const savePromiseRef = React.useRef<Promise<string | null> | null>(null)
  // A project made by a failed attempt is reused on retry, not made twice.
  const createdApartmentIdRef = React.useRef<string | null>(null)
  const [resumePrompt, setResumePrompt] = React.useState(false)
  const [draftLoaded, setDraftLoaded] = React.useState(false)
  const stopReading = React.useRef<(() => void) | null>(null)
  const movedOn = React.useRef(false)
  React.useEffect(() => () => stopReading.current?.(), [])
  const owner = useAuthStore((s) => s.user?.id)
  // A scan can arrive while the server draft belongs to another unfinished room.
  // Preserve its openings in this tab, scoped to its owner and history entry.
  const scanKey = owner && isHandoff && visit !== 'default' ? `wizard:scan:${owner}:${visit}` : null
  // Before every effect that changes the store.
  const wizardRoom = useWizardRoom()

  /** That draft is this room's from now on. Known late, it is of no use: the room is made, or the wizard was left. */
  function keepDraft(id: string) {
    const room = wizardRoom.current
    if (!room.open || room.now.roomId || room.draftId) return dropDraft(id)
    room.draftId = id
    setDraftId(id)
    setDraftLoaded(true)
  }
  async function newDraft() {
    const draft = await createDraftRoom({}).catch(() => null) // offline: the room is kept by nothing but this page
    if (draft) keepDraft(draft.id)
  }

  /** The draft kept on this device is offered, or a new one is made. */
  async function takeUpDraft(id: string | null, handoff: boolean) {
    if (id && wizardRoom.finished(id)) {
      dropDraft(id)
      id = null
    }
    if (!id) return newDraft()
    setDraftId(id)
    const readingDone = readingDraft(id)
    stopReading.current = readingDone
    const before = useRoomStore.getState()
    const draft = await getDraftRoom(id).catch(() => null)
    const now = useRoomStore.getState()
    if (movedOn.current || wizardRoom.current.now.roomId ||
        before.ceilingHeight !== now.ceilingHeight || before.roomType !== now.roomType) {
      readingDone()
      return
    }
    if (!wizardRoom.current.open) return // left by now, and another room may be open
    if (!draft) { readingDone(); return newDraft() } // deleted, or not found
    const s = draft.state as { wizardStep?: number; roomId?: string | null; geometry?: RoomGeometry; visit?: string }
    // Its room is made: resumed, the draft wrote its old walls over that room (wizard-709-3).
    if (s.roomId) {
      readingDone()
      dropDraft(id)
      return newDraft()
    }
    if (handoff && s.visit !== visit) { readingDone(); return }
    if (handoff && !s.wizardStep && s.geometry) useRoomStore.setState({ geometry: s.geometry })
    if ((s.wizardStep ?? 0) > 0) {
      // Of another room: it does not go over the one drawn or scanned (wizard-709-5), and is offered when a room is
      // begun by hand again.
      const { userFurniture } = useRoomStore.getState()
      loadDraftState(draft.state)
      // With its doors and windows: the draft is this very room's (wizard-709-11).
      useRoomStore.setState({ userFurniture, ...(s.geometry && { geometry: s.geometry }) })
      // Resume keeps the draft's DIMENSIONS; its designState is never chosen by the user (the wizard has no design
      // controls; autosave just snapshots whatever the store held), so it still starts bare.
      resetDesignState()
      setResumePrompt(true)
      savePromiseRef.current = wizardRoom.resumed(id)
      if (savePromiseRef.current) stopReading.current = null
    }
    if (!s.wizardStep) adoptBlankDraft(id)
    if (stopReading.current === readingDone) readingDone()
    keepDraft(id)
  }

  // ── On mount: fetch existing draft or create a new one ──────────────────
  // Once per page: StrictMode runs mount effects twice, and each run used to
  // create a draft, leaving an orphan row behind.
  const draftInitStarted = React.useRef(false)
  React.useEffect(() => {
    if (draftInitStarted.current) return
    draftInitStarted.current = true
    async function initDraft() {
      // The wizard only creates NEW rooms. A roomId left in the store (e.g. arriving via "+ add room" from the studio)
      // would make handleSave() overwrite that room instead of creating the new one. Nor does a page reload leave a
      // new room: the store rehydrates the LAST room's walls, furniture, paint and the rest from localStorage (only
      // roomId is not persisted), and they became the "new" room — a 6-wall living room with a 7.4 m wall A offered
      // for a bathroom. So everything starts anew, but for the user's own shelf of models. A drawn or scanned room
      // keeps its walls and ceiling too, and no more: it got the furniture of the room opened before (wizard-709-4).
      const { geometry, ceilingHeight } = useRoomStore.getState()
      keepShelf(resetRoom)
      if (isHandoff && !roomId) {
        let restored = null
        try { restored = scanKey && JSON.parse(sessionStorage.getItem(scanKey) ?? 'null') } catch { /* use hand-off */ }
        useRoomStore.setState(restored?.geometry?.walls?.length ?
          { geometry: restored.geometry, ceilingHeight: restored.ceilingHeight } : { geometry, ceilingHeight })
      }
      resetDesignState()
      await takeUpDraft(draftId, isHandoff)
    }
    void initDraft()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Auto-save to DB on every wizard state change (debounced 800ms) ──────
  React.useEffect(() => {
    if (!scanKey) return
    try {
      if (roomId) sessionStorage.removeItem(scanKey)
      else if (geometry === useRoomStore.getState().geometry) {
        sessionStorage.setItem(scanKey, JSON.stringify({ geometry, ceilingHeight }))
      }
    } catch { /* optional tab cache */ }
  }, [scanKey, roomId, geometry, ceilingHeight])

  React.useEffect(() => {
    // Not while "Davom etasizmi?" is open: the step is 0 yet, and the draft was offered no more (wizard-709-10).
    if (!draftLoaded || !draftId || resumePrompt) return
    const timer = setTimeout(() => {
      updateDraftRoom(draftId, {
        ceilingHeight,
        geometry,
        wizardStep: Math.min(step, geometry.walls.length), // refused at the results, it is resumed at its last wall
        designState,
        roomId,
        roomType: useRoomStore.getState().roomType,
        visit,
      }).catch(() => undefined) // deleted meanwhile, or offline: the next change is written again
    }, 800)
    return () => clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ceilingHeight, geometry, step, designState, draftId, draftLoaded, roomType, resumePrompt])

  // In a rectangle the opposite walls are equal: setting A sets C, and B sets D, while the
  // opposite wall still matches (a C the user set apart stays as it is).
  function setWallLengthLinked(wallId: string, mm: number) {
    const ws = useRoomStore.getState().geometry.walls
    const opposite = ws.length === 4 && ws.map((w) => w.id).join('') === 'ABCD'
      ? ({ A: 'C', B: 'D' } as Record<string, string>)[wallId]
      : undefined
    const self = ws.find((w) => w.id === wallId)
    const other = opposite ? ws.find((w) => w.id === opposite) : undefined
    setWallLength(wallId, mm)
    if (self && other && other.length === self.length) setWallLength(other.id, mm)
  }

  // A new room starts at its type's usual size (2026-11-15): picking "Hammom" on the untouched room
  // makes it 2.5 × 2 m. A drawn or scanned room, or walls the user already set, are left alone.
  const lastType = React.useRef(roomType)
  React.useEffect(() => {
    const prev = lastType.current
    lastType.current = roomType
    if (isHandoff || prev === roomType) return
    const next = sizeForType(useRoomStore.getState().geometry, prev ?? null, roomType ?? null)
    if (next) for (const [id, mm] of Object.entries(next)) setWallLength(id, mm)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomType])

  const walls = geometry.walls
  // The wall across in a plain rectangle (the same rule as setWallLengthLinked): C ↔ A, D ↔ B.
  const isRect = walls.length === 4 && walls.map((w) => w.id).join('') === 'ABCD'
  const oppositeOf = (id: string) =>
    isRect ? walls.find((w) => w.id === ({ C: 'A', D: 'B' } as Record<string, string>)[id]) ?? null : null

  // Step 0 = ceiling, Steps 1–N = walls, Step N+1 = results
  const totalSteps = geometry.walls.length + 2
  const activeWall: string | null =
    step >= 1 && step <= geometry.walls.length ? geometry.walls[step - 1].id : null
  // The first wall whose doors and windows the server would refuse, and the room with it.
  const wrongWall = walls.findIndex((w) => !wallTaken(w, ceilingHeight))
  // A scanned one goes on: a new room is made to fit by the server.
  const wallHeld = !isHandoff && activeWall !== null && !wallTaken(walls[step - 1], ceilingHeight)

  // Auto-save to DB when geometry changes (debounced 1.5s)
  React.useEffect(() => {
    if (resumePrompt || step >= totalSteps - 1) return
    const timer = setTimeout(() => {
      // The first step does not make the room; back at it, the room is there, or on its way.
      if (step > 0 || wizardRoom.current.now.roomId || savePromiseRef.current) void handleSave()
    }, 1500)
    return () => clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry, ceilingHeight, step, roomType, resumePrompt])

  /** Saves the room on the server and returns its id, or null when the save
   *  failed — the results step then says so and offers a retry, instead of
   *  carrying on with a room the server never got.
   *
   *  The first save creates the room (autosave usually does that while the
   *  user is still on wall A); every later one PATCHes its dimensions, so
   *  walls and openings entered after that point are not lost. Saves run one
   *  after another and each reads the store when it starts, so the last call
   *  always sends the latest dimensions and the room is never created twice. */
  function handleSave(): Promise<string | null> {
    const room = wizardRoom.current
    const run = () => (room.now.roomId ? updateRoomOnServer(room.now.roomId, room) : saveRoomOnServer(room))
    const previous = savePromiseRef.current
    const next: Promise<string | null> = (previous ? previous.then(run, run) : run()).finally(() => {
      if (savePromiseRef.current === next) savePromiseRef.current = null
    })
    savePromiseRef.current = next
    wizardRoom.saving(next)
    if (previous) setSaving(true) // also while another wizard's save is waited for
    return next
  }

  /** 422: the sizes are what it does not take, however often they are sent. */
  const failureOf = (e: unknown): SaveFailure => (e instanceof ApiError && e.status === 422 ? 'refused' : 'unsent')

  /** The room's dimensions as the API takes them. */
  function roomDimensions({ ceilingHeight, geometry }: RoomStore) {
    return {
      ceiling_h: ceilingHeight / 1000,
      geometry: {
        walls: geometry.walls.map((w) => {
          // Store mm (left edge, possibly an unresolved auto placeholder) →
          // API centre fractions. See lib/wallPositions.ts.
          const positions = wallElementsToApiPositions(w.elements, w.length)
          return {
            id: w.id,
            length: w.length / 1000,
            elements: w.elements.map((e, i) => ({
              type: e.type,
              width: e.width / 1000,
              height: e.height / 1000,
              sill_height: (e.sill_height ?? 0) / 1000,
              position: positions[i],
            })),
          }
        }),
        // Non-rectangular (hand-drawn / N-wall) rooms carry their real
        // outline here — omitted for the legacy 4-wall case, where it's
        // unset on the store's own geometry.
        vertices: geometry.vertices?.length
          ? geometry.vertices.map(([x, z]) => [x / 1000, z / 1000] as [number, number])
          : undefined,
      },
    }
  }

  async function saveRoomOnServer(mine: WizardRoom): Promise<string | null> {
    if (mine.waitingForCreate) {
      setSaveFailed('unsent')
      setSaving(false)
      return null
    }
    setSaving(true)
    setSaveFailed(false)
    try {
      const aptId =
        existingApartmentId ??
        createdApartmentIdRef.current ??
        (createdApartmentIdRef.current = (await createApartment({ name: t('wizard.mening_xonadonim') })).id)
      const picked = mine.now.roomType
      // Named by its type when one is picked (kitchen QA 2026-11-18 K10: a kitchen was saved as "Комната").
      const roomName = picked ? t(`rooms.type.${picked}` as 'rooms.type.mehmonxona') : t('wizard.xona')
      const room_type = picked ?? guessRoomType(roomName) ?? undefined
      const room = await createRoom(aptId, { name: roomName, room_type, ...roomDimensions(mine.now) })
      mine.sentType = picked
      // Another type picked meanwhile has named it in the store already: the next save sends both.
      mine.made(room, mine.now.roomType === picked ? roomName : mine.now.name)
      // Draft fulfilled — clean up, unless the wizard was opened again on it.
      // The draft known by now, not the one as the save began: it may be made later than that (wizard-709-3).
      const draft = mine.draftId
      if (draft) { mine.draftId = null; finishDraft(draft) }
      return room.id
    } catch (e) {
      setSaveFailed(failureOf(e))
      return null
    } finally {
      setSaving(false)
    }
  }

  async function updateRoomOnServer(id: string, mine: WizardRoom): Promise<string | null> {
    setSaving(true)
    setSaveFailed(false)
    try {
      // updateRoom tells the room's stamp of it. No new copy is taken: the studio may be open on it by now.
      const { roomType, name } = mine.now
      // A type picked since the room was made, and the name that follows it (wizard-709-9).
      await mine.save(id, { ...roomDimensions(mine.now), ...(roomType !== mine.sentType && { room_type: roomType, name }) })
      mine.sentType = roomType
      return id
    } catch (e) {
      setSaveFailed(failureOf(e))
      return null
    } finally {
      setSaving(false)
    }
  }

  // Directional "+ add room": place the new room on the side of the anchor
  // room that the user pressed. Runs at the results step, when the entered
  // dimensions are final (the room row itself may be created earlier by
  // autosave, before the user finishes editing wall lengths).
  async function persistLayoutPos(mine: WizardRoom) {
    const side = searchParams.get('side')
    if (!side) return
    const s = mine.now
    if (!s.roomId) return
    const ax = parseFloat(searchParams.get('ax') ?? '0')
    const az = parseFloat(searchParams.get('az') ?? '0')
    const aw = parseFloat(searchParams.get('aw') ?? '0')
    const ad = parseFloat(searchParams.get('ad') ?? '0')
    // Must match roomExtents()'s convention (lib/roomDims.ts) — same as
    // aw/ad above, which ThreeDPage's handleAddRoom computed via that exact
    // function. This used to be swapped (wall B → newW, wall A → newD),
    // desyncing from aw/ad and shrinking the gap into an outright overlap
    // between adjacent rooms in the same apartment.
    const newW = (s.geometry.walls.find((w) => w.id === 'A')?.length ?? 4000) / 1000
    const newD = (s.geometry.walls.find((w) => w.id === 'B')?.length ?? 3000) / 1000
    // Rooms are adjacent, not detached — each has its own real wall thickness,
    // so a near-zero gap still reads as two touching walls, not interpenetrating
    // geometry. A visible dead strip of empty floor between rooms (the old
    // 0.15m) read as a rendering bug, not a real architectural boundary.
    const GAP = 0.02
    const pos =
      side === 'east'  ? { x: ax + aw / 2 + GAP + newW / 2, z: az } :
      side === 'west'  ? { x: ax - aw / 2 - GAP - newW / 2, z: az } :
      side === 'north' ? { x: ax, z: az - ad / 2 - GAP - newD / 2 } :
                         { x: ax, z: az + ad / 2 + GAP + newD / 2 }
    if (mine.inStore) s.setLayoutPos(pos)
    setSaving(true)
    try {
      // Merged into the server's state, not written as `{ layoutPos }`: the API
      // replaces `state` wholesale, and the studio may have saved the room by now.
      const previous = mine.sentPosition
      mine.sentPosition = pos
      await mergeRoomState(s.roomId, { layoutPos: pos }, 3, previous)
    } catch { /* offline / local-only room — position still kept in the store */ }
    finally { setSaving(false) }
  }

  function goNext() {
    movedOn.current = true
    const mine = wizardRoom.current
    if (step === 0 && isFromDraw) {
      void handleSave().then(async (id) => {
        if (id) await persistLayoutPos(mine)
        if (id && mine.open) navigate(newRoomStudioPath(id, useRoomStore.getState().roomType))
      })
      return
    }
    const nextStep = step + 1
    setDir(1)
    setStep(nextStep)
    setWizardStep(nextStep)
    if (nextStep === totalSteps - 1) void saveResults()
  }

  /** The room as entered, with its place in the plan. */
  function saveResults(): Promise<string | null> {
    const mine = wizardRoom.current
    const saved = handleSave()
    wizardRoom.alsoSaves(saved.then(() => persistLayoutPos(mine)))
    return saved
  }

  function goBack(to = step - 1) {
    setDir(-1)
    const prevStep = Math.max(to, 0)
    setStep(prevStep)
    setWizardStep(prevStep)
  }

  function handleResume() {
    setStep(wizardStep)
    setResumePrompt(false)
  }

  /** "Yangi boshlash" and "+ Yangi xona qo'shish": the next room, from the first step. */
  async function handleRestart() {
    const mine = wizardRoom.current
    // At the results the room entered is not left before the server has it: refused, it was gone without a word
    // (wizard-709-7). One refused before is sent once more, and stays there with its message if that fails too.
    if (!resumePrompt) {
      const saving = savePromiseRef.current ?? (saveFailed ? saveResults() : null)
      if (saving && !(await saving)) return
    }
    if (!mine.open) return // left by now, and another room may be open
    if (mine.draftId) dropDraft(mine.draftId)
    const other = useRoomStore.getState().draftId // left alone for the room scanned (see takeUpDraft)
    if (resumePrompt) savePromiseRef.current = null // the room on its way is not waited for
    movedOn.current = false
    wizardRoom.startOver()
    setStep(0)
    setSaveFailed(false)
    setResumePrompt(false)
    await takeUpDraft(other, false)
  }

  const progressPct = totalSteps > 1 ? (step / (totalSteps - 1)) * 100 : 0

  return (
    <div className="min-h-screen bg-paper pb-4 lg:pb-8">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-3 px-3 pt-3 lg:min-h-0 lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start lg:gap-4 lg:px-6 lg:pt-6">

      {/* Draft resume banner */}
      {resumePrompt && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-neutral-900/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl border border-line bg-card shadow-panel p-5 animate-fade-slide">
            <h2 className="text-base font-extrabold text-ink mb-1">
              {t('wizard.saqlangan_loyiha')}
            </h2>
            <p className="text-sm text-ink-muted mb-5">
              {t('wizard.davom_etasizmi')}
            </p>
            <div className="flex gap-3">
              <Button variant="soft" className="flex-1" onClick={handleRestart}>
                {t('wizard.yangi_boshlash')}
              </Button>
              <Button className="flex-1" onClick={handleResume}>
                {t('wizard.davom_etish')}
              </Button>
            </div>
          </div>
        </div>
      )}
      {/* Isometric preview — the drawing is light, so it sits on its own pale board */}
      <Panel className="flex items-center justify-center p-3 lg:sticky lg:top-6">
        <div
          className="flex h-[22vh] min-h-[150px] w-full items-center justify-center overflow-hidden rounded-2xl bg-[#F4F6FB] px-3 py-2 [&>svg]:!max-h-full [&>svg]:h-full lg:h-[34vh] lg:max-h-[460px] lg:min-h-[200px] lg:py-3"
        >
          <IsometricRoomPreview
            geometry={geometry}
            ceilingHeight={ceilingHeight}
            activeWall={activeWall as 'A' | 'B' | 'C' | 'D' | null}
          />
        </div>
      </Panel>

      {/* Steps */}
      <Panel className="flex flex-col overflow-hidden">
        {/* Progress */}
        <div className="flex items-center gap-3 px-5 pt-4">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-card-soft">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-[#5B84F5] to-[#F59E4B]"
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
            />
          </div>
          <span className="text-xs font-semibold text-ink-muted">
            {Math.min(step + 1, totalSteps)}/{totalSteps}
          </span>
        </div>

        <div className="flex-1 px-5 py-5">
          <AnimatePresence mode="wait" custom={dir}>
            <motion.div
              key={step}
              custom={dir}
              variants={stepVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={stepTransition}
            >
              {step === 0 && (
                <Step0
                  ceilingHeight={ceilingHeight}
                  onChange={setCeilingHeight}
                  onNext={goNext}
                  onValidChange={setCeilingValid}
                />
              )}

              {step >= 1 && step <= geometry.walls.length && (
                <WallStep
                  // Its own state per wall: the C step's tick is not carried to D.
                  key={(walls[step - 1] ?? walls[0]).id}
                  wallIndex={step - 1}
                  wall={walls[step - 1] ?? walls[0]}
                  oppositeWall={oppositeOf((walls[step - 1] ?? walls[0]).id)}
                  ceilingHeight={ceilingHeight}
                  onLengthChange={setWallLengthLinked}
                  onAddElement={addElement}
                  onRemoveElement={removeElement}
                  onMoveElement={(wallId, elId, mm) => updateElement(wallId, elId, { position: mm })}
                  onSwapElements={swapElements}
                />
              )}

              {step === totalSteps - 1 && (
                <WizardResults
                  roomId={roomId}
                  geometry={geometry}
                  ceilingHeight={ceilingHeight}
                  saving={saving}
                  saveFailed={saveFailed}
                  wrongWall={wrongWall < 0 ? null : wallStepLabel(t, walls[wrongWall], wrongWall)}
                  onRetrySave={() => void saveResults()}
                  onBack={() => goBack(wrongWall < 0 ? undefined : wrongWall + 1)}
                  onNewRoom={handleRestart}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Navigation */}
        {step < totalSteps - 1 && (
          <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 pb-5 pt-4">
            {/* A drawn room has no results step, where this is said of the others (wizard-709-14). */}
            {isFromDraw && saveFailed && <div className="w-full"><SaveFailedNote failure={saveFailed} /></div>}
            {step > 0 && (
              <Button variant="soft" size="lg" onClick={() => goBack()}>
                {t('wizard.ortga')}
              </Button>
            )}
            <Button size="lg" className="flex-1" onClick={goNext} disabled={saving || (step === 0 && !ceilingValid) || wallHeld}>
              {saving ? t('wizard.saqlanmoqda_nuqta') : isFromDraw && saveFailed ? t('common.qayta_urinish') : t('wizard.keyingi')}
            </Button>
          </div>
        )}
      </Panel>
      </div>
    </div>
  )
}
