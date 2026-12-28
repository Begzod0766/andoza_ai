import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react'
import { Canvas } from '@react-three/fiber'
import { movingDpr, restingDpr } from './studioQuality'

// The finger must travel first. A tap, hold, or hover should pick at full resolution.
// Use the window in capture phase for moves and releases: OrbitControls and the
// furniture drag handles can both capture the pointer or stop propagation.
function watchCanvasDrag(canvas: HTMLCanvasElement, changed: (moving: boolean) => void) {
  const pointers = new Map<number, { x: number; y: number }>()
  let moving = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const down = (event: PointerEvent) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  }
  const idle = () => {
    if (moving) changed(false)
    moving = false
  }
  const move = (event: PointerEvent) => {
    const start = pointers.get(event.pointerId)
    if (!start) return
    if (!moving) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return
      moving = true
      changed(true)
    }
    start.x = event.clientX
    start.y = event.clientY
    // Coalesce the inertial tail and consecutive swipes. Recover even when the
    // last finger is still, a WebView loses the pointer, or its release is late.
    clearTimeout(timer)
    timer = setTimeout(idle, 280)
  }
  const up = (event: PointerEvent) => { pointers.delete(event.pointerId) }
  const reset = () => {
    clearTimeout(timer)
    pointers.clear()
    idle()
  }
  canvas.addEventListener('pointerdown', down, true)
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', up, true)
  window.addEventListener('blur', reset)
  return () => {
    canvas.removeEventListener('pointerdown', down, true)
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', up, true)
    window.removeEventListener('blur', reset)
    reset()
  }
}

type Props = ComponentPropsWithoutRef<typeof Canvas> & { touch: boolean; adaptive: boolean; dpr: number | [number, number] }

/** Keep density controlled by the Canvas prop, so unrelated scene renders cannot
 * overwrite a drag setting and release always restores the latest quality tier. */
export function StudioCanvas({ adaptive, dpr, touch, ...props }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  // Bound the first allocation too, before the canvas reports its own size.
  const [area, setArea] = useState(() => touch ? window.innerWidth * window.innerHeight : 0)
  useEffect(() => {
    const el = canvas.current
    if (!el || !touch || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setArea(width * height)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [touch])
  const [motion, setMotion] = useState<{ area: number; native: number } | null>(null)
  useEffect(() => {
    const el = canvas.current
    if (!el || !adaptive || !touch) return
    return watchCanvasDrag(el, moving => {
      setMotion(moving ? { area: el.clientWidth * el.clientHeight, native: window.devicePixelRatio || 1 } : null)
    })
  }, [adaptive, touch])
  const rest = touch ? restingDpr(dpr, area) : dpr
  const density = adaptive && motion ? movingDpr(rest, motion.native, motion.area) : rest
  return <Canvas {...props} ref={canvas} dpr={density} />
}
