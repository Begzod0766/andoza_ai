import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { EstimateLineRow } from '../EstimateLineRow'
import type { EstimateLine } from '@/lib/api'

const line = (over: Partial<EstimateLine>): EstimateLine => ({
  label: "Ish: styajka quyish", formula: "20.00 m² × 40 000 so'm", quantity: 20, unit: 'm²', unit_price: 40000,
  total_uzs: 800000, is_approximate: false, store_id: null, category: 'styajka', ...over,
})
const row = (l: EstimateLine) =>
  render(<ul><EstimateLineRow line={l} index={0} fmt={(n) => `${n} so'm`} highlighted={false} /></ul>)

describe('EstimateLineRow: one quantity line (phone QA 2026-12-06 #3, #10)', () => {
  it.each([
    ["20.00 m² × 40 000 so'm", 20, 'm²', 40000],
    ["20 m² × 40 000 so'm", 20, 'm²', 40000],
    ["1.00 dona × 150 000 so'm", 1, 'dona', 150000],
    ["8.50 m² × 25 000 so'm", 8.5, 'm²', 25000],
  ])('«%s» under its own quantity line is not shown again', (formula, quantity, unit, unit_price) => {
    const { container } = row(line({ formula, quantity, unit, unit_price, total_uzs: quantity * unit_price }))
    expect(container.querySelectorAll('p.text-xs')).toHaveLength(0)
  })

  it('a formula that says more is still shown', () => {
    row(line({ label: 'Styajka aralashmasi', formula: "20.00 m² × 100 kg/m² (5 sm) = 2000.0 kg → 50 qop (40 kg)", quantity: 50, unit: 'qop' }))
    // Raw text: the default matcher would read the no-break spaces as plain ones.
    const raw = { normalizer: (text: string) => text }
    expect(screen.getByText(/= 2000\u00a0kg/, raw)).toBeInTheDocument()
    // The thickness and its unit stay on one line (phone QA 2026-12-06 c, #4).
    expect(screen.getByText(/\(5\u00a0sm\)/, raw)).toBeInTheDocument()
  })
})
