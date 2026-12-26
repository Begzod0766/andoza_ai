import { useRef } from "react"
import { useTranslation } from "react-i18next"
import { X } from "lucide-react"

// Bind only to headers. A scroll in the content or a pinch on the room
// must never be interpreted as a request to close.
export function useDismissSwipe(close: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null)
  return {
    onTouchStart(e: React.TouchEvent) {
      const point = e.touches[0]
      start.current = e.touches.length === 1 && point ? { x: point.clientX, y: point.clientY } : null
    },
    onTouchCancel() { start.current = null },
    onTouchEnd(e: React.TouchEvent) {
      const from = start.current
      start.current = null
      const end = e.changedTouches[0]
      if (!from || !end || e.touches.length) return
      const dy = end.clientY - from.y
      if (dy >= 56 && dy > Math.abs(end.clientX - from.x) * 1.5) close()
    },
  }
}

export function MenuHeader({ title, close }: { title: string; close(): void }) {
  const { t } = useTranslation()
  const swipe = useDismissSwipe(close)
  return <div {...swipe} className="sticky top-0 z-10 flex touch-none items-center justify-between gap-2 rounded-t-xl bg-inherit pl-3">
    <span className="text-sm font-semibold">{title}</span>
    <button type="button" aria-label={t("common.yopish")} onClick={close}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-gray-400/15">
      <X size={19} aria-hidden />
    </button>
  </div>
}

// Keep the target mounted until click, including on touch screens. No
// pointer event from the dismissing gesture should reach OrbitControls.
export function MenuBackdrop({ close, dim = true }: { close(): void; dim?: boolean }) {
  return <div data-studio-popup="" aria-hidden="true" className={`fixed inset-0 z-[1] touch-none pointer-events-auto ${dim ? "bg-black/25" : ""}`}
    onMouseDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}
    onClick={e => { e.stopPropagation(); close() }} />
}
