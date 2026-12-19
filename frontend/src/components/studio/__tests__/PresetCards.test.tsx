import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { PresetCards } from '../PresetCards'
import { DESIGN_PRESETS } from '@/lib/aiDesignPresets'
import i18n from '@/i18n'

describe('PresetCards: ready-made styles as picture cards', () => {
  it('shows one card per style, named, with a drawing of the room and its palette', () => {
    render(<PresetCards onPick={() => {}} />)
    const cards = screen.getAllByRole('button')
    expect(cards).toHaveLength(DESIGN_PRESETS.length)
    for (const p of DESIGN_PRESETS) {
      const card = screen.getByRole('button', { name: i18n.t(p.labelKey) })
      expect(card.querySelector('[data-part="room"]')).not.toBeNull()
      expect(card.querySelectorAll('[data-part="swatch"]').length).toBeGreaterThan(1)
    }
  })

  it('every card shows its style\'s photo, lazily, over the drawing', () => {
    render(<PresetCards onPick={() => {}} />)
    for (const p of DESIGN_PRESETS) {
      const card = screen.getByRole('button', { name: i18n.t(p.labelKey) })
      const img = card.querySelector('img[data-part="photo"]') as HTMLImageElement
      expect(img).not.toBeNull()
      expect(img.getAttribute('src')).toMatch(new RegExp(`/presets/${p.id}\\.webp$`))
      expect(img.getAttribute('loading')).toBe('lazy')
      expect(img.getAttribute('alt')).toBe('')
    }
  })

  it('a photo that fails to load leaves the drawing, and the card still works', () => {
    const onPick = vi.fn()
    render(<PresetCards onPick={onPick} />)
    const card = screen.getByRole('button', { name: i18n.t(DESIGN_PRESETS[0].labelKey) })
    fireEvent.error(card.querySelector('img[data-part="photo"]')!)
    expect(card.querySelector('img[data-part="photo"]')).toBeNull()
    expect(card.querySelector('[data-part="room"]')).not.toBeNull()
    fireEvent.click(card)
    expect(onPick).toHaveBeenCalledWith(DESIGN_PRESETS[0].id)
    // the other cards keep their photos
    const other = screen.getByRole('button', { name: i18n.t(DESIGN_PRESETS[1].labelKey) })
    expect(other.querySelector('img[data-part="photo"]')).not.toBeNull()
  })

  it('every card says in a line what the style is, in each language', () => {
    for (const lng of ['uz', 'ru', 'en']) {
      for (const p of DESIGN_PRESETS) {
        const key = p.labelKey.replace(/\.label$/, '.short')
        expect(i18n.exists(key, { lng }), `${lng} ${key}`).toBe(true)
      }
    }
    render(<PresetCards onPick={() => {}} />)
    const card = screen.getByRole('button', { name: i18n.t(DESIGN_PRESETS[0].labelKey) })
    expect(card).toHaveTextContent(i18n.t(DESIGN_PRESETS[0].labelKey.replace(/\.label$/, '.short') as never))
  })

  it('lays the cards out two to a row', () => {
    const { container } = render(<PresetCards onPick={() => {}} />)
    expect(container.firstElementChild).toHaveClass('grid-cols-2')
  })

  it('a tap applies that style', () => {
    const onPick = vi.fn()
    render(<PresetCards onPick={onPick} />)
    fireEvent.click(screen.getByRole('button', { name: i18n.t(DESIGN_PRESETS[1].labelKey) }))
    expect(onPick).toHaveBeenCalledWith(DESIGN_PRESETS[1].id)
  })

  it('marks the style last applied, and only it', () => {
    render(<PresetCards onPick={() => {}} selected={DESIGN_PRESETS[2].id} />)
    const pressed = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true')
    expect(pressed).toHaveLength(1)
    expect(pressed[0]).toHaveAccessibleName(i18n.t(DESIGN_PRESETS[2].labelKey))
  })

  it('every card is disabled while a design is being applied', () => {
    render(<PresetCards onPick={() => {}} disabled />)
    for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled()
  })
})
