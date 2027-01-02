import * as React from 'react'
import { Input } from './Input'

/** Longest whole part we keep: well past any price, short of float rounding. */
const MAX_WHOLE_DIGITS = 15

/** Where the decimal part starts in `s`, or -1 when every "." and "," is a group separator. */
function decimalAt(s: string, allowDecimal: boolean): number {
  if (allowDecimal && s.includes('.')) return s.indexOf('.')
  const at = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  if (at < 0) return -1
  const mark = s[at]
  if (s.split(mark).length - 1 > 1) return -1 // "1,250,000", "1.250.000"
  if (s.includes(mark === '.' ? ',' : '.')) return at // "1,250.50", "1.250,50"
  return (s.slice(at + 1).match(/^\d*/)?.[0].length ?? 0) === 3 ? -1 : at // "1,250" vs "12,5" or "1250."
}

/**
 * The clean number out of whatever was typed or pasted: "1 250 000", "1,250,000",
 * "1 250 000 so'm" all give "1250000". A decimal part ("120 000.50", "12,5") is kept
 * only with `allowDecimal` and dropped otherwise. An empty field stays "".
 */
export function parsePrice(text: string, allowDecimal = false): string {
  const at = decimalAt(text, allowDecimal)
  let whole = (at >= 0 ? text.slice(0, at) : text).replace(/\D/g, '')
  const frac = at >= 0 ? text.slice(at + 1).replace(/\D/g, '') : ''
  whole = whole.replace(/^0+(?=\d)/, '').slice(0, MAX_WHOLE_DIGITS)
  if (!allowDecimal || at < 0) return whole
  return (whole || '0') + '.' + frac
}

/** What was typed as whole so'm, a fraction rounded: "12.50" is 13, "1,500,000" a million and a half, and nothing 0. */
export function wholePrice(text: string): number {
  const at = decimalAt(text, false)
  const fraction = at < 0 ? '' : text.slice(at + 1).replace(/\D/g, '')
  return Number(parsePrice(text)) + (Number(fraction[0] ?? 0) >= 5 ? 1 : 0)
}

/** "1250000" → "1 250 000"; the decimal part is left as typed. */
export function formatPrice(raw: string): string {
  if (!raw) return ''
  const dot = raw.indexOf('.')
  const whole = dot >= 0 ? raw.slice(0, dot) : raw
  const rest = dot >= 0 ? raw.slice(dot) : ''
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + rest
}

/** Characters that carry the number (the ones a caret position is counted in). */
const significant = (allowDecimal: boolean) => (allowDecimal ? /[0-9.,]/ : /[0-9]/)

function countSignificant(text: string, end: number, allowDecimal: boolean): number {
  const re = significant(allowDecimal)
  let n = 0
  for (let i = 0; i < end && i < text.length; i++) if (re.test(text[i])) n++
  return n
}

/** The position just after the `n`th significant character of `text`. */
function positionAfter(text: string, n: number, allowDecimal: boolean): number {
  if (n <= 0) return 0
  const re = significant(allowDecimal)
  let seen = 0
  for (let i = 0; i < text.length; i++) {
    if (re.test(text[i]) && ++seen === n) return i + 1
  }
  return text.length
}

type InputProps = React.ComponentProps<typeof Input>

export interface PriceInputProps extends Omit<InputProps, 'value' | 'onChange' | 'type' | 'inputMode' | 'min' | 'max' | 'step'> {
  /** The clean number as a string ("1250000"), or "" when empty: what the form keeps and sends. */
  value: string
  /** Called with the clean number ("1250000"), never the grouped text. */
  onValueChange(raw: string): void
  /** Allow a decimal part ("12.5"). Prices in so'm are whole by default. */
  allowDecimal?: boolean
}

/**
 * A price field that groups digits by three as they are typed ("1 250 000") but
 * gives the form the clean number. The caret stays after the digit it was after,
 * a pasted "1,250,000" is read right, and a numeric keyboard opens on phones.
 */
export const PriceInput = React.forwardRef<HTMLInputElement, PriceInputProps>(function PriceInput(
  { value, onValueChange, allowDecimal = false, placeholder, ...rest },
  ref,
) {
  const inner = React.useRef<HTMLInputElement>(null)
  React.useImperativeHandle(ref, () => inner.current as HTMLInputElement)
  const caret = React.useRef<number | null>(null)
  // Bumped on every edit so the caret is placed even when the number did not change
  // (a letter typed, a space deleted) and React only puts the old text back.
  const [, setEdits] = React.useState(0)
  const shown = formatPrice(value)

  React.useLayoutEffect(() => {
    const el = inner.current
    if (el && caret.current != null) {
      const at = Math.min(caret.current, el.value.length)
      el.setSelectionRange(at, at)
      caret.current = null
    }
  })

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let text = e.target.value
    let at = e.target.selectionStart ?? text.length
    let next = parsePrice(text, allowDecimal)
    // Deleting only a group space changes nothing, so take the digit beside it,
    // as the person meant: Backspace the one before, Delete the one after.
    if (next === value && text.length < shown.length) {
      const re = significant(allowDecimal)
      const forward = (e.nativeEvent as InputEvent).inputType === 'deleteContentForward'
      let i = forward ? at : at - 1
      while (i >= 0 && i < text.length && !re.test(text[i])) i += forward ? 1 : -1
      if (i >= 0 && i < text.length) {
        text = text.slice(0, i) + text.slice(i + 1)
        at = forward ? at : i
        next = parsePrice(text, allowDecimal)
      }
    }
    const digitsBefore = countSignificant(text, at, allowDecimal)
    caret.current = positionAfter(formatPrice(next), digitsBefore, allowDecimal)
    setEdits((n) => n + 1)
    if (next !== value) onValueChange(next)
  }

  const hint = typeof placeholder === 'string' && /^\d+$/.test(placeholder) ? formatPrice(placeholder) : placeholder

  return (
    <Input
      {...rest}
      ref={inner}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={shown}
      placeholder={hint}
      onChange={handleChange}
      className={['tabular-nums', rest.className].filter(Boolean).join(' ')}
    />
  )
})

PriceInput.displayName = 'PriceInput'
