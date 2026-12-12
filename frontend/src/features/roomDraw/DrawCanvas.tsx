/**
 * The room drawing's canvas: turns pointers into reducer actions and draws
 * the state. It owns nothing about the room — corners and walls come from
 * `machine.ts`, measurements from `dimensions.ts`, the camera from
 * `viewport.ts`.
 *
 * Drawn in screen pixels (the SVG is exactly the canvas size), so lines,
 * handles and labels keep a finger-friendly size at any zoom while the room
 * itself stays in millimetres.
 *
 * Touch: one finger draws (or drags a corner of a finished room); a second
 * finger turns the gesture into pinch-zoom/pan and drops the wall in progress.
 * Mouse: hover previews the next wall, click or drag adds it, the wheel zooms
 * (pixel-precise trackpad scroll pans).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch } from 'react'
import { useTranslation } from 'react-i18next'
import { Maximize2, Minus, Plus } from 'lucide-react'
import type { DrawAction, DrawState, Tolerance } from './machine'
import { areaMm2, labelPoint, wallsOf, type Pt } from './geometry'
import { COARSE_STEP_MM, LENGTH_STEP_MM, formatArea, formatLength, layoutLabels, type LabelRequest, type Rect } from './dimensions'
import { fitTo, initialViewport, panBy, pxToMm, resize, toScreen, toWorld, zoomAt, type Viewport } from './viewport'

/** Finger tolerances, screen px. 24 px grab radius = a 48 px touch target. */
export const TOUCH_PX = { slop: 10, grab: 24, close: 28, align: 12, hold: 2 } as const

export function tolerance(vp: Viewport): Tolerance {
  return {
    slopMm: pxToMm(vp, TOUCH_PX.slop),
    grabMm: pxToMm(vp, TOUCH_PX.grab),
    closeMm: pxToMm(vp, TOUCH_PX.close),
    alignMm: pxToMm(vp, TOUCH_PX.align),
    stepMm: LENGTH_STEP_MM * vp.scale >= 4 ? LENGTH_STEP_MM : COARSE_STEP_MM,
    holdMm: pxToMm(vp, TOUCH_PX.hold),
  }
}

const LABEL_H = 26
const labelWidth = (text: string) => Math.round(text.length * 7.6 + 18)

interface Pinch { startDist: number; startMid: { x: number; y: number }; startVp: Viewport }

export function DrawCanvas({ state, dispatch, onEditWall, fitSignal, reject }: {
  state: DrawState
  dispatch: Dispatch<DrawAction>
  /** A wall's length label was tapped. */
  onEditWall(index: number): void
  /** Bump to frame the drawing (e.g. when the room is completed). */
  fitSignal: number
  /** Bump to shake the canvas (a refused wall/corner). */
  reject: number
}) {
  const { t } = useTranslation()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [vp, setVp] = useState<Viewport | null>(null)
  const vpRef = useRef<Viewport | null>(null)
  vpRef.current = vp
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const drawingPointer = useRef<number | null>(null)
  const pinch = useRef<Pinch | null>(null)

  // Size: start centred on the drawing (or the origin); a resize keeps the
  // centre and the scale, so nothing in the room moves or changes size.
  useLayoutEffect(() => {
    const el = hostRef.current
    if (!el) return
    const apply = () => {
      const { width, height } = el.getBoundingClientRect()
      if (width < 1 || height < 1) return
      setVp((prev) => {
        if (prev) return resize(prev, width, height)
        const fresh = initialViewport(width, height)
        const verts = state.outline.vertices
        return verts.length ? fitTo(fresh, verts) : fresh
      })
    }
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Frame the room when asked (the page bumps this on completion).
  useEffect(() => {
    if (fitSignal === 0) return
    setVp((prev) => (prev && state.outline.vertices.length ? fitTo(prev, state.outline.vertices) : prev))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSignal])

  const local = (e: { clientX: number; clientY: number }) => {
    const r = hostRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const v = vpRef.current
    if (!v) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const p = local(e)
    pointers.current.set(e.pointerId, p)
    if (pointers.current.size === 1) {
      drawingPointer.current = e.pointerId
      dispatch({ type: 'down', p: toWorld(v, p.x, p.y), tol: tolerance(v) })
    } else if (pointers.current.size === 2) {
      // Second finger: this is a pinch, not a wall.
      drawingPointer.current = null
      dispatch({ type: 'cancel' })
      const [a, b] = [...pointers.current.values()]
      pinch.current = {
        startDist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        startVp: v,
      }
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const v = vpRef.current
    if (!v) return
    const p = local(e)
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p)
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const d = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y))
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const pc = pinch.current
      const panned = panBy(pc.startVp, mid.x - pc.startMid.x, mid.y - pc.startMid.y)
      setVp(zoomAt(panned, d / pc.startDist, mid.x, mid.y))
      return
    }
    if (pinch.current) return // one finger left after a pinch: ignore until all lift
    if (drawingPointer.current === e.pointerId || (e.pointerType === 'mouse' && pointers.current.size === 0)) {
      dispatch({ type: 'move', p: toWorld(v, p.x, p.y), tol: tolerance(v) })
    }
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const v = vpRef.current
    pointers.current.delete(e.pointerId)
    if (pinch.current) {
      if (pointers.current.size === 0) pinch.current = null
      return
    }
    if (v && drawingPointer.current === e.pointerId) {
      drawingPointer.current = null
      const p = local(e)
      dispatch({ type: 'up', p: toWorld(v, p.x, p.y), tol: tolerance(v) })
    }
  }

  function onPointerCancel(e: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size === 0) pinch.current = null
    if (drawingPointer.current === e.pointerId) {
      drawingPointer.current = null
      dispatch({ type: 'cancel' })
    }
  }

  // Wheel: a non-passive listener, so the page itself never scrolls or zooms.
  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const sx = e.clientX - r.left, sy = e.clientY - r.top
      setVp((prev) => {
        if (!prev) return prev
        const zoom = e.ctrlKey || e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50 && e.deltaX === 0
        if (zoom) return zoomAt(prev, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), sx, sy)
        return panBy(prev, -e.deltaX, -e.deltaY)
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // A refused wall or corner: a small sideways shake (skipped for reduced motion).
  useEffect(() => {
    const el = hostRef.current
    if (!reject || !el || typeof el.animate !== 'function') return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    el.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }],
      { duration: 220, easing: 'ease-in-out' },
    )
  }, [reject])

  const zoomBy = (f: number) => setVp((prev) => (prev ? zoomAt(prev, f, prev.w / 2, prev.h / 2) : prev))
  const fit = () => setVp((prev) => (prev ? fitTo(prev, state.outline.vertices) : prev))

  return (
    <div
      ref={hostRef}
      data-testid="draw-canvas"
      data-phase={state.phase}
      className="relative w-full h-full overflow-hidden select-none touch-none"
      style={{ background: '#F4F1EA', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse' && pointers.current.size === 0) dispatch({ type: 'leave' }) }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <style>{DRAW_CSS}</style>
      {vp && <Scene state={state} vp={vp} onEditWall={onEditWall} />}

      <div className="absolute right-3 bottom-3 flex flex-col gap-2" onPointerDown={(e) => e.stopPropagation()}>
        <CanvasButton label={t('scan.draw.zoom_in')} onClick={() => zoomBy(1.4)}><Plus size={18} /></CanvasButton>
        <CanvasButton label={t('scan.draw.zoom_out')} onClick={() => zoomBy(1 / 1.4)}><Minus size={18} /></CanvasButton>
        <CanvasButton label={t('scan.draw.fit')} onClick={fit}><Maximize2 size={16} /></CanvasButton>
      </div>
    </div>
  )
}

function CanvasButton({ label, onClick, children }: { label: string; onClick(): void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="w-11 h-11 rounded-full bg-white/95 text-[#2A2545] shadow-md border border-black/5 flex items-center justify-center active:scale-95 transition-transform"
    >
      {children}
    </button>
  )
}

/** Everything drawn for the current state, in screen px. */
function Scene({ state, vp, onEditWall }: { state: DrawState; vp: Viewport; onEditWall(i: number): void }) {
  const { t } = useTranslation()
  const { outline, draft, phase, lastWall, seq } = state
  const verts = outline.vertices
  const S = (p: Pt) => toScreen(vp, p)
  const walls = wallsOf(outline)
  const anchor = !outline.closed && verts.length ? verts[verts.length - 1] : null
  const pressing = state.gesture !== null
  const showDraft = draft && anchor && (draft.end.x !== anchor.x || draft.end.z !== anchor.z)
  const canClose = !outline.closed && verts.length >= 3

  // Winding sign, to push labels to the outside of the room.
  const wind = useMemo(() => {
    let s = 0
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i], b = verts[(i + 1) % verts.length]
      s += a.x * b.z - b.x * a.z
    }
    return s >= 0 ? 1 : -1
  }, [verts])

  // The room's area, written at its roomiest interior point.
  const areaLabel = useMemo(() => {
    if (!outline.closed || verts.length < 3) return null
    const p = S(labelPoint(verts))
    const text = `${formatArea(areaMm2(verts))} ${t('common.m2')}`
    const w = Math.round(text.length * 9 + 8), h = 22
    return { x: p.x, y: p.y, text, rect: { x: p.x - w / 2, y: p.y - h / 2, w, h } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vp, outline, t])

  // Labels: every wall, plus the one being drawn, placed so none overlap
  // each other, the corner handles or the area.
  const labels = useMemo(() => {
    const reqs: (LabelRequest & { text: string; wall: number | null })[] = []
    const push = (a: Pt, b: Pt, text: string, wall: number | null) => {
      const A = S(a), B = S(b)
      const len = Math.max(1, Math.hypot(B.x - A.x, B.y - A.y))
      const ux = (B.x - A.x) / len, uy = (B.y - A.y) / len
      // Outward normal (by the outline's winding), so labels sit outside the room.
      const nx = uy * wind, ny = -ux * wind
      reqs.push({ id: wall === null ? 'draft' : `w${wall}`, cx: (A.x + B.x) / 2, cy: (A.y + B.y) / 2, w: labelWidth(text), h: LABEL_H, nx, ny, ux, uy, text, wall })
    }
    if (showDraft) push(anchor!, draft!.end, formatLength(Math.hypot(draft!.end.x - anchor!.x, draft!.end.z - anchor!.z)), null)
    walls.forEach((w) => push(w.startPoint, w.endPoint, formatLength(w.length), w.index))
    const blockers: Rect[] = verts.map((v) => { const p = S(v); return { x: p.x - 12, y: p.y - 12, w: 24, h: 24 } })
    if (showDraft) { const p = S(draft!.end); blockers.push({ x: p.x - 12, y: p.y - 12, w: 24, h: 24 }) }
    if (areaLabel) blockers.push(areaLabel.rect)
    const placed = layoutLabels(reqs, blockers)
    return reqs.map((r, i) => ({ ...r, rect: placed[i] }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vp, outline, draft, showDraft, wind, areaLabel])

  // Grid: 1 m lines, 50 cm when zoomed in, 5 m when far out.
  const grid = useMemo(() => {
    const step = vp.scale * 1000 >= 60 ? 500 : vp.scale * 1000 >= 14 ? 1000 : 5000
    const tl = toWorld(vp, 0, 0), br = toWorld(vp, vp.w, vp.h)
    const xs: { v: number; major: boolean }[] = []
    const zs: { v: number; major: boolean }[] = []
    for (let x = Math.ceil(tl.x / step) * step; x <= br.x; x += step) xs.push({ v: x, major: x % (step * 2) === 0 || step >= 1000 })
    for (let z = Math.ceil(tl.z / step) * step; z <= br.z; z += step) zs.push({ v: z, major: z % (step * 2) === 0 || step >= 1000 })
    return { xs, zs }
  }, [vp])

  const first = verts[0] ? S(verts[0]) : null

  return (
    <>
      <svg width={vp.w} height={vp.h} className="absolute inset-0" aria-hidden="true">
        {grid.xs.map(({ v, major }) => {
          const x = S({ x: v, z: 0 }).x
          return <line key={`gx${v}`} x1={x} y1={0} x2={x} y2={vp.h} stroke={major ? '#DCD6C8' : '#E9E4D8'} strokeWidth={1} />
        })}
        {grid.zs.map(({ v, major }) => {
          const y = S({ x: 0, z: v }).y
          return <line key={`gz${v}`} x1={0} y1={y} x2={vp.w} y2={y} stroke={major ? '#DCD6C8' : '#E9E4D8'} strokeWidth={1} />
        })}

        {outline.closed && verts.length >= 3 && (
          <polygon
            className="rd-fill"
            points={verts.map((v) => { const p = S(v); return `${p.x},${p.y}` }).join(' ')}
            fill="#3D5FD6"
            fillOpacity={0.1}
          />
        )}

        {/* Axis guide: the wall in progress is locked straight. */}
        {showDraft && draft!.axis && (() => {
          const a = S(anchor!)
          return draft!.axis === 'h'
            ? <line x1={0} y1={a.y} x2={vp.w} y2={a.y} stroke="#3D5FD6" strokeOpacity={0.25} strokeWidth={1} strokeDasharray="4 6" />
            : <line x1={a.x} y1={0} x2={a.x} y2={vp.h} stroke="#3D5FD6" strokeOpacity={0.25} strokeWidth={1} strokeDasharray="4 6" />
        })()}

        {walls.map((w) => {
          const a = S(w.startPoint), b = S(w.endPoint)
          const fresh = w.index === lastWall
          return (
            <line
              key={fresh ? `w${w.index}-${seq}` : `w${w.index}`}
              className={fresh ? 'rd-wall-pop' : undefined}
              x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              stroke="#2F4FC4" strokeWidth={4} strokeLinecap="round"
            />
          )
        })}

        {showDraft && (() => {
          const a = S(anchor!), b = S(draft!.end)
          return (
            <line
              data-testid="draft-wall"
              x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              stroke={draft!.closing ? '#16A34A' : '#3D5FD6'}
              strokeWidth={4} strokeLinecap="round" strokeDasharray={pressing ? undefined : '10 8'}
              opacity={pressing ? 0.9 : 0.55}
            />
          )
        })()}

        {/* The first corner is the close target once there are 3+ corners. */}
        {canClose && first && (
          <circle
            className="rd-pulse"
            cx={first.x} cy={first.y} r={TOUCH_PX.close}
            fill={phase === 'closing_room' ? 'rgba(22,163,74,0.18)' : 'rgba(61,95,214,0.08)'}
            stroke={phase === 'closing_room' ? '#16A34A' : '#3D5FD6'}
            strokeWidth={2} strokeDasharray={phase === 'closing_room' ? undefined : '5 5'}
          />
        )}

        {verts.map((v, i) => {
          const p = S(v)
          const isAnchor = anchor !== null && i === verts.length - 1
          const editable = outline.closed
          const r = editable ? 11 : isAnchor ? 10 : 6
          return (
            <g key={`v${i}`}>
              {(editable || isAnchor) && <circle cx={p.x} cy={p.y} r={TOUCH_PX.grab} fill="transparent" />}
              <circle cx={p.x} cy={p.y} r={r} fill={isAnchor ? '#F97316' : '#2F4FC4'} stroke="white" strokeWidth={3} />
            </g>
          )
        })}
        {showDraft && (() => { const b = S(draft!.end); return <circle cx={b.x} cy={b.y} r={7} fill="white" stroke="#3D5FD6" strokeWidth={3} /> })()}
      </svg>

      {/* Length labels. A completed wall's label is a button: tap it to type an exact length. */}
      {labels.map((l) => {
        const style = { left: l.rect.x, top: l.rect.y, width: l.rect.w, height: l.rect.h }
        if (l.wall === null) {
          return (
            <div key={l.id} data-testid="draft-label" style={style}
              className="absolute rounded-full bg-[#2A2545] text-white text-[13px] font-bold flex items-center justify-center pointer-events-none tabular-nums shadow">
              {l.text}
            </div>
          )
        }
        return (
          <button
            key={l.id}
            type="button"
            data-testid={`wall-label-${l.wall}`}
            aria-label={t('scan.draw.edit_wall_aria', { n: l.wall + 1, length: l.text })}
            style={style}
            disabled={pressing}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onEditWall(l.wall!)}
            className={`absolute rounded-full bg-white text-[#2A2545] text-[13px] font-bold flex items-center justify-center tabular-nums border shadow-sm ${l.wall === lastWall ? 'border-[#3D5FD6]' : 'border-black/10'} ${pressing ? 'pointer-events-none' : 'active:scale-95'}`}
          >
            {l.text}
          </button>
        )
      })}

      {areaLabel && (
        <div data-testid="area-label" className="absolute pointer-events-none text-[15px] font-extrabold text-[#2F4FC4] tabular-nums whitespace-nowrap"
          style={{ left: areaLabel.x, top: areaLabel.y, transform: 'translate(-50%, -50%)' }}>
          {areaLabel.text}
        </div>
      )}
    </>
  )
}

const DRAW_CSS = `
@keyframes rdPop { 0% { stroke-width: 11; stroke-opacity: .45 } 100% { stroke-width: 4; stroke-opacity: 1 } }
@keyframes rdPulse { 0%,100% { opacity: 1 } 50% { opacity: .55 } }
@keyframes rdFill { from { fill-opacity: 0 } to { fill-opacity: .1 } }
.rd-wall-pop { animation: rdPop 320ms ease-out }
.rd-pulse { animation: rdPulse 1.4s ease-in-out infinite }
.rd-fill { animation: rdFill 400ms ease-out }
@media (prefers-reduced-motion: reduce) { .rd-wall-pop, .rd-pulse, .rd-fill { animation: none } }
`
