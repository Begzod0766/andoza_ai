import { describe, it, expect } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { DrillingPanel } from './DrillingPanel'
import { computeProject, EMPTY_PRICE_BOOK, newProject } from '@/features/mebel/engine'
import i18n from '@/i18n'

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o)

describe('DrillingPanel', () => {
  const project = newProject('x')
  const r = computeProject(project, EMPTY_PRICE_BOOK, {})
  const left = r.parts.find(p => p.role === 'side_left')!

  it('lists the drilled parts and draws the chosen one with every hole', () => {
    const { container } = render(<DrillingPanel parts={r.parts} cabinets={project.cabinets} />)
    const item = screen.getByRole('button', { name: new RegExp(`${left.id}.*${left.holes!.length}`) })
    fireEvent.click(item)
    const drawing = screen.getByRole('img', { name: new RegExp(left.id) })
    expect(drawing.querySelectorAll('[data-hole]')).toHaveLength(left.holes!.length)
    const table = screen.getByRole('table', { name: t('mebel.drill.holes') })
    expect(within(table).getAllByRole('row')).toHaveLength(left.holes!.length + 1)
    expect(container.querySelectorAll('[data-testid="assembly"]').length).toBeGreaterThan(0)
  })

  it('says so when nothing is drilled', () => {
    render(<DrillingPanel parts={[]} cabinets={[]} />)
    expect(screen.getByText(t('mebel.drill.empty'))).toBeInTheDocument()
  })
})

describe('DrillingPanel on a phone', () => {
  it('chooses the part from one field, with its drawing right under it, not below a list of every part', () => {
    const project = newProject('x')
    const { parts } = computeProject(project, EMPTY_PRICE_BOOK, {})
    render(<DrillingPanel parts={parts} cabinets={project.cabinets} selectedPartId="M1-02" />)
    const choice = screen.getByLabelText<HTMLSelectElement>(t('mebel.drill.choose'))
    expect(choice.value).toBe('M1-02')
    expect([...choice.options].map(o => o.value)).toEqual(parts.filter(p => p.holes?.length).map(p => p.id))
    fireEvent.change(choice, { target: { value: 'M1-03' } })
    expect(screen.getByRole('img', { name: /^M1-03 / })).toBeInTheDocument()
    expect(choice.closest('.md\\:hidden')).not.toBeNull()
    expect(screen.getByRole('list').className).toMatch(/\bhidden\b.*md:flex/)
  })
})
