import * as React from 'react'
import { useTranslation } from 'react-i18next'
import type { Wall, WallElement } from '@/store/roomStore'
import { cn, formatDecimal } from '@/lib/utils'
import { OPENING_MM, openingsFit, sizeTaken } from './openingSizes'

interface ElementPreset {
  type: 'eshik' | 'deraza' | 'balkon'
  labelKey: 'wizard.eshik' | 'wizard.deraza' | 'wizard.balkon'
  defaultWidth: number   // mm
  defaultHeight: number  // mm
  defaultSill: number    // mm
}

const ELEMENT_PRESETS: ElementPreset[] = [
  { type: 'eshik',  labelKey: 'wizard.eshik',   defaultWidth: 900,  defaultHeight: 2050, defaultSill: 0 },
  { type: 'deraza', labelKey: 'wizard.deraza',  defaultWidth: 1400, defaultHeight: 1400, defaultSill: 900 },
  { type: 'balkon', labelKey: 'wizard.balkon',  defaultWidth: 750,  defaultHeight: 2050, defaultSill: 0 },
]

const SIZES = [
  { size: 'width',  labelKey: 'wizard.kenglik_m' },
  { size: 'height', labelKey: 'wizard.balandlik_m' },
  { size: 'sill',   labelKey: 'wizard.osti_m' },
] as const

/** The sizes in metres, as typed: half-way through "0.9" it is "0", and that is not to be changed under the finger. */
const typedSizes = (p: ElementPreset) =>
  ({ width: String(p.defaultWidth / 1000), height: String(p.defaultHeight / 1000), sill: String(p.defaultSill / 1000) })

interface AddElementSheetProps {
  /** The wall it goes on. */
  wall: Wall
  ceilingHeight: number
  onAdd(el: Omit<WallElement, 'id'>): void
  onClose(): void
}

/** A door, a window or a balcony door for the wall. A size the server would refuse the room for (90 m instead of 0.9)
 *  is said here, where it is typed. */
export function AddElementSheet({ wall, ceilingHeight, onAdd, onClose }: AddElementSheetProps) {
  const { t } = useTranslation()
  const [selected, setSelected] = React.useState<ElementPreset>(ELEMENT_PRESETS[0])
  const [typed, setTyped] = React.useState(() => typedSizes(selected))

  const mm = (size: keyof typeof typed) => Math.round(Number(typed[size]) * 1000)
  const wrong = SIZES.find(({ size }) => !sizeTaken(size, mm(size)))
  const fits = openingsFit({ length: wall.length, elements: [...wall.elements, { width: mm('width'), height: mm('height') }] }, ceilingHeight)
  const metres = (value: number) => formatDecimal(value / 1000, 1)

  function selectPreset(preset: ElementPreset) {
    setSelected(preset)
    setTyped(typedSizes(preset))
  }

  function handleAdd() {
    onAdd({ type: selected.type, width: mm('width'), height: mm('height'), sill_height: mm('sill'), position: 0 })
    onClose()
  }

  return (
    <div className="pb-6 space-y-4">
      <h3 className="text-base font-bold text-neutral-900 pt-2">{t('wizard.element_qoshish')}</h3>

      {/* Type selector */}
      <div className="flex gap-2">
        {ELEMENT_PRESETS.map((p) => (
          <button
            key={p.type}
            onClick={() => selectPreset(p)}
            className={cn(
              'flex-1 rounded-lg border-2 py-2 text-sm font-medium transition-all',
              selected.type === p.type
                ? 'border-brand bg-primary/10 text-brand'
                : 'border-neutral-200 text-neutral-600 hover:border-brand/40',
            )}
          >
            {t(p.labelKey)}
          </button>
        ))}
      </div>

      {/* Dimension inputs */}
      <div className="grid grid-cols-3 gap-3">
        {SIZES.map(({ size, labelKey }) => (
          <label key={size} className="block">
            <span className="text-xs text-neutral-500">{t(labelKey)}</span>
            <input
              type="number"
              value={typed[size]}
              min={OPENING_MM[size][0] / 1000}
              max={OPENING_MM[size][1] / 1000}
              step={0.05}
              aria-invalid={!sizeTaken(size, mm(size))}
              onChange={(e) => setTyped({ ...typed, [size]: e.target.value })}
              className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand aria-[invalid=true]:border-red-500"
            />
          </label>
        ))}
      </div>

      {(wrong || !fits) && (
        <p role="status" className="text-xs text-red-500">
          {wrong
            ? t('wizard.olcham_oraligi', { nom: t(wrong.labelKey), min: metres(OPENING_MM[wrong.size][0]), max: metres(OPENING_MM[wrong.size][1]) })
            : t('wizard.devorga_sigmaydi', { devor: metres(wall.length), shift: metres(ceilingHeight) })}
        </p>
      )}

      <button
        onClick={handleAdd}
        disabled={!!wrong || !fits}
        className="w-full bg-brand text-white rounded-lg py-2.5 text-sm font-semibold hover:bg-brand/90 transition-colors disabled:opacity-40"
      >
        {t('wizard.qoshish')}
      </button>
    </div>
  )
}
