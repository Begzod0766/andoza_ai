import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { PriceInput, formatPrice, parsePrice } from './PriceInput'

describe('formatPrice', () => {
  it('groups the whole part by three with a space', () => {
    expect(formatPrice('1250000')).toBe('1 250 000')
    expect(formatPrice('125000')).toBe('125 000')
    expect(formatPrice('999')).toBe('999')
    expect(formatPrice('1000')).toBe('1 000')
  })
  it('keeps an empty value empty', () => {
    expect(formatPrice('')).toBe('')
  })
  it('keeps the decimal part ungrouped, and a trailing point while typing', () => {
    expect(formatPrice('1250.75')).toBe('1 250.75')
    expect(formatPrice('1250.')).toBe('1 250.')
  })
})

describe('parsePrice', () => {
  it('reads pasted prices with spaces, commas or no-break spaces', () => {
    expect(parsePrice('1 250 000')).toBe('1250000')
    expect(parsePrice('1,250,000')).toBe('1250000')
    expect(parsePrice('1\u00a0250\u202f000')).toBe('1250000')
    expect(parsePrice(" 1 250 000 so'm")).toBe('1250000')
  })
  it('drops letters and other signs, and leading zeros', () => {
    expect(parsePrice('abc')).toBe('')
    expect(parsePrice('-15e3')).toBe('153')
    expect(parsePrice('007')).toBe('7')
    expect(parsePrice('0')).toBe('0')
  })
  it('drops the decimal part unless decimals are allowed', () => {
    expect(parsePrice('1250.5')).toBe('1250')
    expect(parsePrice('120 000,50')).toBe('120000')
    expect(parsePrice('1250.')).toBe('1250')
    expect(parsePrice('1.250.000')).toBe('1250000')
    expect(parsePrice('1,250.50')).toBe('1250')
    expect(parsePrice('1 250.5', true)).toBe('1250.5')
    expect(parsePrice('1250,5', true)).toBe('1250.5')
    expect(parsePrice('1,250,000', true)).toBe('1250000')
    expect(parsePrice('1.2.3', true)).toBe('1.23')
  })
})

function Harness({ initial = '', onValue = () => {}, allowDecimal = false }: { initial?: string; onValue?: (v: string) => void; allowDecimal?: boolean }) {
  const [v, setV] = useState(initial)
  return (
    <PriceInput label="Narx" value={v} allowDecimal={allowDecimal} onValueChange={(next) => { setV(next); onValue(next) }} />
  )
}

const field = () => screen.getByLabelText('Narx') as HTMLInputElement

describe('PriceInput', () => {
  it('shows the value grouped, opens a numeric keyboard and is a text field', () => {
    render(<Harness initial="4500000" />)
    expect(field().value).toBe('4 500 000')
    expect(field()).toHaveAttribute('inputmode', 'numeric')
    expect(field()).toHaveAttribute('type', 'text')
  })

  it('opens a decimal keyboard when decimals are allowed', () => {
    render(<Harness allowDecimal />)
    expect(field()).toHaveAttribute('inputmode', 'decimal')
  })

  it('hands the parent the clean number while showing it grouped', () => {
    const onValue = vi.fn()
    render(<Harness onValue={onValue} />)
    fireEvent.change(field(), { target: { value: '1250000' } })
    expect(onValue).toHaveBeenLastCalledWith('1250000')
    expect(field().value).toBe('1 250 000')
  })

  it('reads a pasted 1,250,000', () => {
    const onValue = vi.fn()
    render(<Harness onValue={onValue} />)
    fireEvent.change(field(), { target: { value: '1,250,000' } })
    expect(onValue).toHaveBeenLastCalledWith('1250000')
    expect(field().value).toBe('1 250 000')
  })

  it('ignores a decimal point typed into a whole-number price', () => {
    const onValue = vi.fn()
    render(<Harness initial="1250" onValue={onValue} />)
    fireEvent.change(field(), { target: { value: '1 250.' } })
    expect(field().value).toBe('1 250')
    fireEvent.change(field(), { target: { value: '1 250.5' } })
    expect(field().value).toBe('1 250')
    expect(onValue).not.toHaveBeenCalled()
  })

  it('ignores letters and stays empty when cleared', () => {
    const onValue = vi.fn()
    render(<Harness initial="5000" onValue={onValue} />)
    fireEvent.change(field(), { target: { value: '5 000x' } })
    expect(field().value).toBe('5 000')
    fireEvent.change(field(), { target: { value: '' } })
    expect(onValue).toHaveBeenLastCalledWith('')
    expect(field().value).toBe('')
  })

  it('keeps the caret after the same digit when a space is added in front of it', () => {
    render(<Harness initial="125000" />)
    const el = field()
    // "125 000" → type 9 after "125": "1259 000", caret after the 9 (index 4).
    el.setSelectionRange(4, 4)
    fireEvent.change(el, { target: { value: '1259 000', selectionStart: 4, selectionEnd: 4 } })
    expect(el.value).toBe('1 259 000')
    // The caret sits right after the 9: "1 259| 000".
    expect(el.selectionStart).toBe(5)
  })

  it('keeps the caret in place when a digit in the middle is deleted', () => {
    render(<Harness initial="1250000" />)
    const el = field()
    // "1 250 000" → delete the "5": "1 20 000", caret after "1 2" (index 3).
    fireEvent.change(el, { target: { value: '1 20 000', selectionStart: 3, selectionEnd: 3 } })
    expect(el.value).toBe('120 000')
    expect(el.selectionStart).toBe(2)
  })

  it('backspace on a space deletes the digit before it', () => {
    const onValue = vi.fn()
    render(<Harness initial="1250000" onValue={onValue} />)
    const el = field()
    // "1 250| 000" → backspace removes the space: "1 250000", caret at 5.
    fireEvent.change(el, { target: { value: '1 250000', selectionStart: 5, selectionEnd: 5 } })
    expect(onValue).toHaveBeenLastCalledWith('125000')
    expect(el.value).toBe('125 000')
  })

  it('shows the error under the field', () => {
    render(<PriceInput label="Narx" value="5" onValueChange={() => {}} error="Narx noto'g'ri" />)
    expect(screen.getByRole('alert')).toHaveTextContent("Narx noto'g'ri")
  })
})
