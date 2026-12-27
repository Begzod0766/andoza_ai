import type { ReactNode, Ref } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn, formatDecimal } from '@/lib/utils'
import type { useDismissSwipe } from './StudioDismiss'

interface CloseProps {
  close(): void
  closeRef?: Ref<HTMLButtonElement>
  closeLabel?: string
  disabled?: boolean
  quiet?: boolean
}

export function PanelClose({ close, closeRef, closeLabel, disabled, quiet }: CloseProps) {
  const { t } = useTranslation()
  return <button type="button" ref={closeRef} disabled={disabled} aria-label={closeLabel ?? t('common.yopish')} onClick={close}
    className={cn('grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-40',
      quiet ? 'hover:bg-gray-400/15' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
    <X size={18} aria-hidden="true" />
  </button>
}

/** Gestures belong on the header only. Leave the native scroll area and numeric inputs alone. */
export function PanelHeader({ title, titleId, back, swipe, className, ...closeProps }: CloseProps & {
  title: ReactNode
  titleId?: string
  back?: { label: string; action(): void }
  swipe?: ReturnType<typeof useDismissSwipe>
  className?: string
}) {
  return <div {...swipe} className={cn('flex shrink-0 items-center gap-2 bg-white py-2', swipe && 'touch-none', className)}>
    {back && <button type="button" className="grid size-11 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-100"
      aria-label={back.label} onClick={back.action}><ArrowLeft size={20} aria-hidden="true" /></button>}
    <h2 id={titleId} className={cn('min-w-0 flex-1 break-words text-base font-bold leading-tight text-slate-900', back && 'text-center')}>{title}</h2>
    <PanelClose {...closeProps} />
  </div>
}

interface StepProps {
  label: string
  value: number
  onChange(value: number): void
  min: number
  max: number
  step: number
}

// A scan may already exceed the limits. A step must not move in the opposite direction.
export function stepValue(value: number, dir: -1 | 1, min: number, max: number, step: number): number {
  return dir > 0 ? Math.max(value, Math.min(max, value + step)) : Math.min(value, Math.max(min, value - step))
}

export function StepControls({ label, value, onChange, min, max, step, children }: StepProps & { children: ReactNode }) {
  const { t } = useTranslation()
  const button = (dir: -1 | 1) => {
    const next = stepValue(value, dir, min, max, step)
    return <button type="button" disabled={next === value}
      className="grid size-11 shrink-0 place-items-center rounded-xl text-lg font-semibold text-blue-700 hover:bg-blue-50 disabled:text-slate-300"
      aria-label={t(dir === 1 ? 'studio.shared.increase' : 'studio.shared.decrease', { label })}
      onClick={() => onChange(next)}>{dir === 1 ? '+' : '−'}</button>
  }
  return <div className="inline-flex shrink-0 items-center rounded-xl bg-white ring-1 ring-inset ring-slate-200">
    {button(-1)}
    {children}
    {button(1)}
  </div>
}

export function DimStepper({ sub, decimals = 1, ...step }: StepProps & { sub?: string; decimals?: number }) {
  // A panorama height of 2450 mm and a surveyed wall of 5780 mm must not read as 2.5 and 5.8.
  const precision = Math.max(decimals, step.value % 10 ? 3 : step.value % 100 ? 2 : 1)
  return <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 py-2.5 last:border-0">
    <div className="min-w-0 flex-1 basis-20 break-words">
      <p className="text-sm font-semibold leading-snug text-slate-800">{step.label}</p>
      {sub && <p className="text-xs leading-4 text-slate-500">{sub}</p>}
    </div>
    <StepControls {...step}>
      <span className="min-w-16 border-x border-slate-100 px-1 text-center text-sm font-bold tabular-nums text-slate-900">
        {formatDecimal(step.value / 1000, precision)} m
      </span>
    </StepControls>
  </div>
}
