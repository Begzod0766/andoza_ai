/** Phone QA 2026-12-03 K9: a model turned only with a two-finger twist; the card now has «Burish». */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import i18n from '@/i18n'
import { FurnitureCard } from './FurnitureCard'

describe('FurnitureCard', () => {
  it('has a turn button that turns the piece', () => {
    const onTurn = vi.fn()
    render(<FurnitureCard name="Stol" widthM={1.11} depthM={0.59} priceUzs={1635000} onTurn={onTurn} />)
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.furn.turn') }))
    expect(onTurn).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Stol')).toBeTruthy()
  })

  it('has none for a piece that is not turned (hung on a wall)', () => {
    render(<FurnitureCard name="Oyna" widthM={0.6} depthM={0.05} priceUzs={null} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('names it in every language', () => {
    for (const lng of ['uz', 'ru', 'en']) {
      expect(i18n.getFixedT(lng)('studio.furn.turn')).not.toBe('studio.furn.turn')
    }
  })

  it('owned choice chips are a 44 px touch target and report the choice', () => {
    const onOwnedChoice = vi.fn()
    render(<FurnitureCard name="Divan" widthM={2} depthM={0.9} priceUzs={null} owned="stays" onOwnedChoice={onOwnedChoice} />)
    const chip = screen.getByRole('button', { name: i18n.t('studio.scan_review.choice.replaced') })
    expect(chip.className).toContain('h-11')
    fireEvent.click(chip)
    expect(onOwnedChoice).toHaveBeenCalledWith('replaced')
  })
})
