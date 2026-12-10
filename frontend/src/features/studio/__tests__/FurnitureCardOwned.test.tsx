/** A piece the room already had (from the scan): «Sizniki» pill, three choices, no price. */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import i18n from '@/i18n'
import { FurnitureCard } from '../FurnitureCard'

const tt = (k: string) => i18n.t(k)

describe('FurnitureCard — owned', () => {
  it('shows no pill or choices for an ordinary piece', () => {
    render(<FurnitureCard name="Stol" widthM={1} depthM={0.5} priceUzs={1000} />)
    expect(screen.queryByText(tt('studio.scan_review.owned'))).toBeNull()
    expect(screen.queryByRole('button', { name: tt('studio.scan_review.choice.stays') })).toBeNull()
  })

  it('shows the pill, the three chips with the current one pressed, and no price', () => {
    render(<FurnitureCard name="Stol" widthM={1} depthM={0.5} priceUzs={1000} owned="stays" onOwnedChoice={vi.fn()} />)
    expect(screen.getByText(tt('studio.scan_review.owned'))).toBeTruthy()
    const stays = screen.getByRole('button', { name: tt('studio.scan_review.choice.stays') })
    expect(stays.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: tt('studio.scan_review.choice.replaced') }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: tt('studio.scan_review.choice.removed') })).toBeTruthy()
    expect(screen.getByText(new RegExp(tt('studio.furn.owned_no_purchase')))).toBeTruthy()
    expect(screen.queryByText(/1[\s,. ]?000/)).toBeNull()
  })

  it('a chip tap reports the choice', () => {
    const onOwnedChoice = vi.fn()
    render(<FurnitureCard name="Stol" widthM={1} depthM={0.5} priceUzs={null} owned="stays" onOwnedChoice={onOwnedChoice} />)
    fireEvent.click(screen.getByRole('button', { name: tt('studio.scan_review.choice.replaced') }))
    fireEvent.click(screen.getByRole('button', { name: tt('studio.scan_review.choice.removed') }))
    expect(onOwnedChoice.mock.calls).toEqual([['replaced'], ['removed']])
  })

  it('has the no-purchase line in every language', () => {
    for (const lng of ['uz', 'ru', 'en']) {
      expect(i18n.getFixedT(lng)('studio.furn.owned_no_purchase')).not.toBe('studio.furn.owned_no_purchase')
    }
  })
})
