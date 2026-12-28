/**
 * Hand-drawn room — the «Xonani chizish» entry point (`/scan/draw`), also what
 * the mobile app opens for «O'zingiz chizing».
 *
 * Draw the room wall by wall with a finger; each wall straightens and steps to
 * 5 cm on its own, and the last one snaps onto the first corner to close the
 * room. Once closed, the outline goes down the exact pipeline the LiDAR scan
 * uses (see LidarPage.tsx): a RoomPayload into loadRoom(), then the wizard's
 * `from=draw` path, which only asks the ceiling height before saving and
 * opening the 3D studio.
 *
 * The pieces, kept apart on purpose:
 *   features/roomDraw/machine.ts     interaction state (phases, undo/redo)
 *   features/roomDraw/geometry.ts    the outline in mm → walls, area, payload
 *   features/roomDraw/dimensions.ts  snapping, lengths, label layout
 *   features/roomDraw/viewport.ts    zoom/pan (never touches mm)
 *   features/roomDraw/DrawCanvas.tsx rendering + pointers
 *   this page                        the controls around it
 */
import { useEffect, useReducer, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { validPlan } from '@/features/roomDraw/panorama'
import { useTranslation } from 'react-i18next'
import { Check, Pencil, Redo2, Trash2, Undo2, X } from 'lucide-react'
import { useRoomStore } from '@/store/roomStore'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { DrawCanvas } from '@/features/roomDraw/DrawCanvas'
import { drawReducer, initialDrawState, type Phase } from '@/features/roomDraw/machine'
import { areaMm2, bounds, toRoomPayload, wallsOf, MIN_WALL_MM, MAX_WALL_MM } from '@/features/roomDraw/geometry'
import { formatArea, formatLength, parseLengthInput } from '@/features/roomDraw/dimensions'
import { haptic } from '@/features/roomDraw/haptics'
import { recordLandingAction } from '@/lib/landingEvents'

/** Matches the wizard's own displayed "typical" ceiling default. */
const DEFAULT_CEILING_M = 2.7

const HINT = {
  idle: 'scan.draw.hint_idle',
  placing_first_point: 'scan.draw.hint_first',
  drawing_wall: 'scan.draw.hint_drawing',
  wall_completed: 'scan.draw.hint_next',
  closing_room: 'scan.draw.hint_closing',
  room_completed: 'scan.draw.hint_done',
} as const satisfies Record<Phase, string>

export default function DrawRoomPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const loadRoom = useRoomStore((s) => s.loadRoom)

  const { state: source } = useLocation()
  const plan: unknown = source?.panoramaPlan
  const landingAt: unknown = plan === undefined ? source?.landingAt : null
  useEffect(() => {
    recordLandingAction('draw_open', landingAt)
  }, [landingAt])
  const [state, dispatch] = useReducer(drawReducer, plan, (vertices): typeof initialDrawState =>
    validPlan(vertices)
      ? { ...initialDrawState, phase: 'room_completed', outline: { vertices, closed: true } }
      : initialDrawState)
  const [fitSignal, setFitSignal] = useState(state.outline.closed ? 1 : 0)
  const [reject, setReject] = useState(0)
  const [rejectHint, setRejectHint] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<'clear' | 'leave' | null>(null)

  // Side effects of what the reducer reports: haptics, the shake, framing the finished room.
  const handledSeq = useRef(0)
  const firstWall = useRef(true)
  useEffect(() => {
    if (state.seq === handledSeq.current) return
    handledSeq.current = state.seq
    for (const e of state.events) {
      if (e === 'axis') haptic('snap')
      if (e === 'wall' || e === 'edit') haptic('wall')
      if (e === 'wall' && firstWall.current) {
        firstWall.current = false
        recordLandingAction('draw_start', landingAt)
      }
      if (e === 'close') haptic('close')
      if (e === 'reject') { haptic('reject'); setReject((n) => n + 1); setRejectHint(true) }
    }
    if (state.events.includes('close') && state.phase === 'room_completed') setFitSignal((n) => n + 1)
    if (!state.events.includes('reject')) setRejectHint(false)
  }, [state.seq, state.events, state.phase, landingAt])

  // Keyboard: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z (or Ctrl+Y).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || editing !== null || confirm) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); dispatch({ type: 'undo' }) }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); dispatch({ type: 'redo' }) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, confirm])

  const { outline, phase } = state
  const walls = wallsOf(outline)
  const hasDrawing = outline.vertices.length > 0
  const canUndo = state.past.length > 0 || outline.vertices.length === 1
  const canRedo = state.future.length > 0
  const canClose = !outline.closed && outline.vertices.length >= 3
  const lastWall = !outline.closed && walls.length ? walls[walls.length - 1] : null
  const done = phase === 'room_completed'

  function handleContinue() {
    if (!outline.closed) return
    // Same call shape LidarPage.tsx uses: load into the store, then hand off
    // to the wizard. `from=draw` = the lengths are exact, only the ceiling
    // height is left to ask.
    loadRoom(toRoomPayload(outline, DEFAULT_CEILING_M))
    navigate('/wizard?from=draw')
  }

  function handleBack() {
    if (state.past.length > 0 || hasDrawing) setConfirm('leave')
    else navigate(-1)
  }

  const b = outline.closed ? bounds(outline.vertices) : null

  return (
    <div
      className="fixed inset-0 flex flex-col"
      style={{ background: 'radial-gradient(ellipse at center, #2A2545 0%, #1D1A2E 100%)' }}
    >
      {/* Header: back, title, one line of plain-language guidance. */}
      <div className="shrink-0 flex items-start gap-3 px-4" style={{ paddingTop: 'max(env(safe-area-inset-top), 14px)' }}>
        <button
          onClick={handleBack}
          className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center border border-white/10 hover:bg-white/20 transition-colors"
          style={{ background: 'rgba(255,255,255,0.12)' }}
          aria-label={t('scan.draw.exit')}
        >
          <X size={18} color="white" />
        </button>
        <div className="flex-1 min-w-0 pt-0.5">
          <h1 className="text-white text-[18px] font-extrabold leading-tight">{t('scan.draw.title')}</h1>
          {/* Always two lines tall: a hint that changes length must not resize
              the canvas mid-gesture (the room would slide under the finger). */}
          <p className="text-white/70 text-[13px] leading-[18px] h-[36px] mt-0.5 overflow-hidden line-clamp-2" aria-live="polite" data-testid="draw-hint">
            {rejectHint ? t('scan.draw.hint_rejected') : t(HINT[phase])}
          </p>
        </div>
      </div>

      {/* Live measurement while a wall is being drawn. */}
      <div className="h-9 shrink-0 flex items-center justify-center">
        {!hasDrawing && !state.gesture && (
          <button className="rounded-full bg-white/15 px-4 py-2 text-sm font-semibold text-white"
            onClick={() => navigate('/scan/360')}>{t('scan.photo360.title')}</button>
        )}
        {state.draft && state.gesture?.kind === 'draw' && outline.vertices.length > 0 && (() => {
          const a = outline.vertices[outline.vertices.length - 1]
          const len = Math.hypot(state.draft.end.x - a.x, state.draft.end.z - a.z)
          if (len < 1) return null
          return (
            <span data-testid="live-length" className="px-3 py-1 rounded-full bg-white text-[#2A2545] text-[15px] font-extrabold tabular-nums shadow">
              {formatLength(len)}
            </span>
          )
        })()}
      </div>

      <div className="flex-1 min-h-0 mx-3 rounded-3xl overflow-hidden border border-white/10 shadow-panel">
        <DrawCanvas state={state} dispatch={dispatch} onEditWall={setEditing} fitSignal={fitSignal} reject={reject} />
      </div>

      {/* Controls */}
      <div className="shrink-0 w-full max-w-md self-center px-4 pt-3 flex flex-col gap-3" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 16px)' }}>
        {/* Fixed-height info row (summary / last wall / nothing), for the same reason. */}
        <div className="h-11 flex items-center justify-center">
        {done && b ? (
          <p data-testid="room-summary" className="text-center text-white/85 text-[14px] tabular-nums">
            {t('scan.draw.summary', {
              area: formatArea(areaMm2(outline.vertices)),
              walls: walls.length,
              width: formatLength(b.width),
              depth: formatLength(b.depth),
            })}
          </p>
        ) : lastWall ? (
          <button
            type="button"
            onClick={() => setEditing(lastWall.index)}
            className="flex items-center gap-2 px-4 h-11 rounded-full bg-white/10 border border-white/15 text-white text-[14px]"
          >
            <span className="text-white/70">{t('scan.draw.last_wall')}</span>
            <span className="font-bold tabular-nums">{formatLength(lastWall.length)}</span>
            <Pencil size={14} className="opacity-70" />
          </button>
        ) : null}
        </div>

        <div className="flex items-center justify-center gap-2">
          <ToolButton label={t('scan.draw.undo')} onClick={() => dispatch({ type: 'undo' })} disabled={!canUndo}><Undo2 size={20} /></ToolButton>
          <ToolButton label={t('scan.draw.redo')} onClick={() => dispatch({ type: 'redo' })} disabled={!canRedo}><Redo2 size={20} /></ToolButton>
          <ToolButton label={t('scan.draw.clear')} onClick={() => setConfirm('clear')} disabled={!hasDrawing}><Trash2 size={20} /></ToolButton>
          {canClose && (
            <Button variant="accent" size="sm" leftIcon={<Check size={16} />} onClick={() => dispatch({ type: 'close' })} className="h-14 px-4 ml-1 whitespace-nowrap rounded-2xl">
              {t('scan.draw.close_room')}
            </Button>
          )}
        </div>

        {done && (
          <Button size="lg" className="w-full" onClick={handleContinue}>
            {t('scan.draw.next')}
          </Button>
        )}
      </div>

      <LengthDialog
        wallIndex={editing}
        currentMm={editing !== null ? walls[editing]?.length ?? 0 : 0}
        onClose={() => setEditing(null)}
        onSave={(mm) => {
          if (editing !== null) dispatch({ type: 'setLength', index: editing, mm })
          setEditing(null)
        }}
      />

      <Dialog
        open={confirm !== null}
        onOpenChange={(o) => { if (!o) setConfirm(null) }}
        title={confirm === 'leave' ? t('scan.draw.leave_title') : t('scan.draw.clear_title')}
        description={confirm === 'leave' ? t('scan.draw.leave_body') : t('scan.draw.clear_body')}
      >
        <div className="flex gap-2 justify-end mt-2">
          <Button variant="soft" onClick={() => setConfirm(null)}>{t('scan.draw.cancel')}</Button>
          <Button
            variant="danger"
            data-testid="confirm-yes"
            onClick={() => {
              if (confirm === 'clear') dispatch({ type: 'clear' })
              else navigate(-1)
              setConfirm(null)
            }}
          >
            {confirm === 'leave' ? t('scan.draw.leave_yes') : t('scan.draw.clear_yes')}
          </Button>
        </div>
      </Dialog>
    </div>
  )
}

function ToolButton({ label, onClick, disabled, children }: { label: string; onClick(): void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="min-w-[64px] h-14 px-2 rounded-2xl flex flex-col items-center justify-center gap-0.5 text-white bg-white/10 border border-white/10 disabled:opacity-35 active:scale-95 transition-transform"
    >
      {children}
      <span className="text-[11px] leading-none text-white/80">{label}</span>
    </button>
  )
}

/** Type an exact wall length, in metres. */
function LengthDialog({ wallIndex, currentMm, onClose, onSave }: {
  wallIndex: number | null
  currentMm: number
  onClose(): void
  onSave(mm: number): void
}) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    if (wallIndex !== null) { setText((Math.round(currentMm / 10) / 100).toFixed(2)); setError(false) }
  }, [wallIndex, currentMm])

  const submit = () => {
    const mm = parseLengthInput(text)
    if (mm === null || mm < MIN_WALL_MM || mm > MAX_WALL_MM) { setError(true); return }
    onSave(mm)
  }

  return (
    <Dialog
      open={wallIndex !== null}
      onOpenChange={(o) => { if (!o) onClose() }}
      title={t('scan.draw.edit_length_title', { n: (wallIndex ?? 0) + 1 })}
    >
      <form onSubmit={(e) => { e.preventDefault(); submit() }} className="flex flex-col gap-3">
        <label className="flex items-center gap-2">
          <span className="sr-only">{t('scan.draw.edit_length_label')}</span>
          <input
            data-testid="length-input"
            autoFocus
            inputMode="decimal"
            enterKeyHint="done"
            value={text}
            onChange={(e) => { setText(e.target.value); setError(false) }}
            onFocus={(e) => e.currentTarget.select()}
            aria-invalid={error}
            className="flex-1 h-12 px-3 rounded-xl border border-black/15 text-[18px] font-bold tabular-nums bg-white text-[#1D1A2E]"
          />
          <span className="text-[16px] font-semibold opacity-70">m</span>
        </label>
        {error && (
          <p role="alert" className="text-[13px] text-red-600">
            {t('scan.draw.edit_length_invalid', { min: formatLength(MIN_WALL_MM), max: formatLength(MAX_WALL_MM) })}
          </p>
        )}
        <div className="flex gap-2 justify-end">
          <Button type="button" variant="soft" onClick={onClose}>{t('scan.draw.cancel')}</Button>
          <Button type="submit" data-testid="length-save">{t('scan.draw.save')}</Button>
        </div>
      </form>
    </Dialog>
  )
}
