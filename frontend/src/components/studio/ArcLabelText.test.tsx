import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ArcLabelText } from './ArcLabelText'

describe('ArcLabelText', () => {
  it('shows uz syllable breaks but names the button as written', () => {
    render(<button><ArcLabelText label="Boshqalar" lang="uz" /></button>)
    expect(screen.getByRole('button', { name: 'Boshqalar' })).toBeTruthy()
    expect(document.querySelector('[aria-hidden="true"]')?.textContent).toBe('Bosh­qa­lar')
  })

  it('renders other languages untouched', () => {
    const { container } = render(<ArcLabelText label="Загруженные" lang="ru" />)
    expect(container.innerHTML).toBe('Загруженные')
  })
})
