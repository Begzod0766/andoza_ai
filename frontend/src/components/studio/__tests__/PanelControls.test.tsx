import { createRef } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DimStepper, PanelHeader, stepValue } from '../PanelControls'

describe('Studio panel controls', () => {
  it('keeps measured centimetres and millimetres visible and stops at the limit', () => {
    const onChange = vi.fn()
    const props = { onChange, label: 'Balandlik', min: 1000, max: 2500, step: 100 }
    const { rerender } = render(<DimStepper {...props} value={2450} />)
    expect(screen.getByText(/2[.,]45 m/)).toBeTruthy()
    fireEvent.click(screen.getByText('+'))
    expect(onChange).toHaveBeenLastCalledWith(2500)
    rerender(<DimStepper {...props} value={2458} />)
    expect(screen.getByText(/2[.,]458 m/)).toBeTruthy()
    rerender(<DimStepper {...props} value={2500} />)
    expect(screen.getByText('+').hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByText('−'))
    expect(onChange).toHaveBeenLastCalledWith(2400)
  })

  it('never reverses direction when a scan exceeds the editable range', () => {
    expect(stepValue(2600, 1, 1000, 2500, 100)).toBe(2600)
    expect(stepValue(800, -1, 1000, 2500, 100)).toBe(800)
    expect(stepValue(1030, -1, 1000, 2500, 100)).toBe(1000)
  })

  it('keeps the back action separate from the close target and its focus ref', () => {
    const back = { label: 'Orqaga', action: vi.fn() }
    const close = vi.fn()
    const ref = createRef<HTMLButtonElement>()
    render(<PanelHeader title="Xona" back={back} close={close} closeRef={ref} closeLabel="Yopish" />)
    fireEvent.click(screen.getByRole('button', { name: back.label }))
    expect(back.action).toHaveBeenCalledOnce()
    expect(close).not.toHaveBeenCalled()
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Yopish' }))
    fireEvent.click(ref.current!)
    expect(close).toHaveBeenCalledOnce()
  })
})
