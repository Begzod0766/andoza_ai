import { useEffect, useRef } from 'react'
import { useViewLockStore } from '@/store/viewLockStore'
import { claimItemPress, DRAG_SLOP_PX } from '@/pages/studio/three-d/pressDrag'

type Press = Pick<PointerEvent, 'button' | 'isPrimary' | 'pointerId' | 'clientX' | 'clientY'>

/** Observe only. OrbitControls keeps the entire gesture, even when it starts on a model. */
export function usePickTap() {
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  return (e: Press, pick: () => void) => {
    pending.current?.abort()
    if (e.button !== 0 || e.isPrimary === false || useViewLockStore.getState().locked) return
    claimItemPress()
    const ctrl = new AbortController()
    pending.current = ctrl
    const cancel = () => ctrl.abort()
    const options = { signal: ctrl.signal, capture: true }
    const moved = (p: PointerEvent) => Math.hypot(p.clientX - e.clientX, p.clientY - e.clientY) >= DRAG_SLOP_PX
    window.addEventListener('pointermove', p => {
      if (p.pointerId === e.pointerId && moved(p)) cancel()
    }, options)
    window.addEventListener('pointerdown', cancel, options)
    window.addEventListener('pointercancel', cancel, options)
    window.addEventListener('blur', cancel, options)
    window.addEventListener('pointerup', p => {
      cancel()
      if (p.pointerId === e.pointerId && !moved(p) && !useViewLockStore.getState().locked) pick()
    }, { signal: ctrl.signal })
  }
}
