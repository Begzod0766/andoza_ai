import { useState } from 'react'

/**
 * Millimetre input that can be typed into freely.
 *
 * A plain controlled `value={n}` input is unusable here: the commit handlers
 * clamp (width to >= 200mm, position to the collision-free range), so every
 * intermediate keystroke of "1800" — "1", "18", "180" — snapped straight back
 * to the clamped value, and clearing the field committed 0. While the field is
 * focused we therefore keep the raw string and only commit values that pass
 * `min`/`max`; anything else is held as a draft until the user finishes.
 * On blur the draft is dropped so the field re-syncs with the real value.
 */
export function MmInput({ value, onCommit, step = 50, min = 0, max }: {
  value: number
  onCommit: (v: number) => void
  step?: number
  min?: number
  max?: number
}) {
  const [draft, setDraft] = useState<string | null>(null)

  return (
    <input
      type="number" step={step} min={min} max={max}
      value={draft ?? String(value)}
      onChange={(e) => {
        const raw = e.target.value
        setDraft(raw)
        // Commit only once the typed number is inside the allowed range —
        // partial entries like "1" or "" must not overwrite the element.
        if (raw.trim() === '') return
        const n = Number(raw)
        if (!Number.isFinite(n)) return
        if (n < min || (max !== undefined && n > max)) return
        onCommit(n)
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur() }
      }}
      className="w-16 border border-gray-300 rounded px-1 py-0.5 text-[11px] text-gray-800"
    />
  )
}
