import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import i18n from '@/i18n'
import { CameraButton, LockButton } from '../CanvasButtons'

describe('canvas buttons', () => {
  it('the camera button is icon-only, 44 px, and keeps its accessible name', () => {
    const onClick = vi.fn()
    render(<CameraButton active={false} expanded={false} onClick={onClick} />)
    const b = screen.getByRole('button', { name: i18n.t('studio.three_d.kameralar') })
    expect(b).toHaveClass('h-11', 'w-11')
    expect(b.textContent).toBe('')
    fireEvent.click(b)
    expect(onClick).toHaveBeenCalled()
  })

  it('the lock names what a tap does, and reports aria-pressed', () => {
    const { rerender } = render(<LockButton locked onClick={() => {}} />)
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button')).toHaveAccessibleName(i18n.t('studio.three_d.tahrirlashni_yoqish'))
    rerender(<LockButton locked={false} onClick={() => {}} />)
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button')).toHaveAccessibleName(i18n.t('studio.three_d.tahrirlashni_qulflash'))
  })
})
