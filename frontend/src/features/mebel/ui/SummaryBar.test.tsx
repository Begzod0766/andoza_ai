import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import i18n from '@/i18n'
import { SummaryBar } from './SummaryBar'

afterEach(() => { void i18n.changeLanguage('uz') })

describe('SummaryBar', () => {
  it('writes the metres with the UI language\'s decimal mark, not the browser\'s', async () => {
    await i18n.changeLanguage('ru')
    render(<SummaryBar summary={{ sheets: 1, offcuts: 0, edgeMeters: 42.5, parts: 3, total: null, unpriced: 4, warnings: 0 }} priceReady={false} onOpen={() => {}} />)
    expect(screen.getByRole('group').textContent).toContain('42,5')
  })

  // A total short of the doors read as the job's price (review 2026-12-31, cutting-7).
  const price = (over: object, ready = true) => {
    const summary = { sheets: 1, offcuts: 0, edgeMeters: 42.5, parts: 3, total: 1_500_000, unpriced: 0, warnings: 0, ...over }
    const { container, unmount } = render(<SummaryBar summary={summary} priceReady={ready} onOpen={() => {}} />)
    const button = within(container).getByRole('button', { name: /^(Narx|Цена|Стоимость|Price)/ })
    const said = [button.textContent, button.getAttribute('aria-label')]
    unmount()
    return said
  }
  it.each([
    ['uz', 1, '1 ta narxsiz qator'], ['uz', 7, '7 ta narxsiz qator'],
    ['ru', 1, '1 строка без цены'], ['ru', 3, '3 строки без цены'], ['ru', 5, '5 строк без цены'], ['ru', 21, '21 строка без цены'],
    ['en', 1, '1 unpriced line'], ['en', 2, '2 unpriced lines'],
  ])('says next to the total how many lines it leaves out, to a screen reader too (%s, %s)', async (lng, unpriced, words) => {
    await i18n.changeLanguage(lng)
    for (const said of price({ unpriced })) {
      expect(said).toMatch(/1.500.000/)
      expect(said).toMatch(new RegExp(`${words}$`))
    }
  })

  it('says nothing of it when every line is priced, or there is no total to speak of', () => {
    for (const said of [...price({}), ...price({ unpriced: 3, total: null }), ...price({ unpriced: 3 }, false)]) expect(said).not.toMatch(/narxsiz/)
  })
})

describe('SummaryBar on a phone', () => {
  it('keeps a sum on one line; only the words after it may go to the next', () => {
    render(<SummaryBar summary={{ sheets: 1, offcuts: 0, edgeMeters: 1, parts: 3, total: 1_253_640_780, unpriced: 2, warnings: 0 }} priceReady onOpen={() => {}} />)
    const button = screen.getByRole('button', { name: new RegExp(`^${i18n.t('mebel.summary.price_label')}`) })
    expect(button.className).not.toContain('whitespace-nowrap')
    const sum = [...button.children].find((e) => e.textContent!.replace(/\D/g, '') === '1253640780')!
    expect(sum.className).toContain('whitespace-nowrap')
  })
})
