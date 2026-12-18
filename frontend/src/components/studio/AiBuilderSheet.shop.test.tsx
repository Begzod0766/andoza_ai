/** The AI result card's shop product line (spec 2026-12-18): picture, name, shop and price per unit. */
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { ShopLine } from './AiBuilderSheet'

beforeAll(async () => { await i18n.changeLanguage('uz') })

describe('ShopLine', () => {
  it('shows the picture, the name, the shop and the price per roll', () => {
    const { container } = render(<ShopLine name="Jakon" storeName="Oboy Market" price={85000} unit="rulon" imageUrl="https://x/jakon.jpg" />)
    expect(screen.getByText('Jakon')).toBeTruthy()
    expect(screen.getByText(/Oboy Market · 85\s000 soʻm \/ rulon/)).toBeTruthy()
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://x/jakon.jpg')
  })

  it('a paint with no picture shows its colour, and per m² for a floor', () => {
    const { container } = render(<ShopLine name="Baza" storeName="Rang" price={90000} unit="dona" color="#2e7d32" />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText(/90\s000 soʻm \/ dona/)).toBeTruthy()
    render(<ShopLine name="Oq Kafel" storeName="Pol Uyi" price={120000} unit="m2" />)
    expect(screen.getByText(/120\s000 soʻm \/ m²/)).toBeTruthy()
  })
})
