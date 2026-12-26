import { MenuHeader, MenuBackdrop } from "@/components/studio/StudioDismiss"
import { forwardRef, useEffect, useId, useImperativeHandle, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

interface StudioMenuProps {
  open: boolean
  onOpenChange(open: boolean): void
  children: ReactNode
  glass?: boolean
  /** The Studio tour's target id for the button (StudioTour). */
  tourId?: string
  /** The tour's text for this button (`data-tour-variant`): "flat" in a flat of several rooms. */
  tourVariant?: string
  /** A small dot on the button, with this as its spoken name: something in the menu wants a look
   *  (on a phone: the room's kind is not chosen yet). */
  badge?: string
}

/**
 * The studio header's ⋮ button and its dropdown. Escape and clicks outside
 * close the panel and return focus to the trigger.
 * The forwarded ref is the button, which the share popover returns focus to.
 */
export const StudioMenu = forwardRef<HTMLButtonElement | null, StudioMenuProps>(function StudioMenu(
  { open, onOpenChange, children, glass = false, tourId, tourVariant, badge },
  ref,
) {
  const { t } = useTranslation()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()
  useImperativeHandle(ref, () => buttonRef.current!, [])

  function dismiss() {
    if (panelRef.current?.querySelector('[data-unsaved]') && !window.confirm(t('renderExperience.discardDraft'))) return
    onOpenChange(false)
    buttonRef.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      dismiss()
    }
    function onMouseDown(e: MouseEvent) {
      const target = e.target as Node
      // The button toggles on its own click; closing here too would reopen it straight away.
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      dismiss()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onMouseDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onMouseDown)
    }
  }, [open, onOpenChange])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-tour={tourId}
        data-tour-variant={tourVariant}
        onClick={() => open ? dismiss() : onOpenChange(true)}
        aria-label={badge ? `${t('studio.menu.more')} — ${badge}` : t('studio.menu.more')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        // 44 pt (QA 2026-12-02 W5).
        className={`relative w-11 h-11 rounded-full flex items-center justify-center ${glass
          ? 'studio-surface-button studio-surface-icon'
          : 'bg-card-soft text-ink-muted hover:bg-line transition-colors'}`}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
          <circle cx="9" cy="4" r="1.5"/><circle cx="9" cy="9" r="1.5"/><circle cx="9" cy="14" r="1.5"/>
        </svg>
        {badge && (
          <span data-testid="menu-badge" aria-hidden="true"
            className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-accent ring-2 ring-card" />
        )}
      </button>
      {open && <MenuBackdrop close={dismiss} dim={!glass} />}
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          className={`absolute right-0 top-12 z-50 w-64 max-w-[85vw] max-h-[calc(100dvh-4rem-env(safe-area-inset-bottom,0px))] ${
            glass
              ? 'studio-glass-menu studio-glass-dropdown flex flex-col'
              : 'bg-card text-ink rounded-2xl shadow-panel border border-line overflow-x-hidden overflow-y-auto overscroll-contain'
          }`}
        >
          <MenuHeader title={t("studio.menu.more")} close={dismiss} />
          {glass
            ? <div className="studio-glass-menu-scroll min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain px-1 pb-1">{children}</div>
            : children}
        </div>
      )}
    </>
  )
})
