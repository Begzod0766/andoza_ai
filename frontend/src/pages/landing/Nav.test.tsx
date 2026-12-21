import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { applyLanguage } from '@/i18n'
import ru from '@/i18n/locales/ru.json'
import Nav from './Nav'
import Hero from './Hero'
import Footer from './Footer'
import uz from '@/i18n/locales/uz.json'

// The hero scrolls things into view; jsdom has no IntersectionObserver.
beforeAll(() => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => applyLanguage('uz'))

describe('landing header', () => {
  it('uses the shared language switcher and follows the visitor’s pick, <html lang> included', () => {
    render(<MemoryRouter><Nav /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'Kirish' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Русский' }))
    expect(document.documentElement.lang).toBe('ru')
    expect(screen.getByRole('link', { name: ru.landing.nav.login })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    expect(document.documentElement.lang).toBe('en')
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('leaves <html lang> to applyLanguage: unmounting does not touch it', () => {
    const view = render(<MemoryRouter><Nav /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Русский' }))
    view.unmount()
    expect(document.documentElement.lang).toBe('ru')
  })
})

describe('landing hero', () => {
  it('shows the main heading from ru.json when the language is Russian', () => {
    applyLanguage('ru')
    render(<MemoryRouter><Hero /></MemoryRouter>)
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(h1).toHaveTextContent(ru.landing.hero.title1)
    expect(h1).toHaveTextContent(ru.landing.hero.title2)
  })
})

describe('where the landing buttons go', () => {
  const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href')

  it('keeps «Kirish» for accounts and sends «Sinab ko‘rish» to the sample room', () => {
    render(<MemoryRouter><Nav /></MemoryRouter>)
    expect(href(uz.landing.nav.login)).toBe('/login')
    expect(href(uz.landing.nav.start)).toBe('#story')
  })

  it('opens the sample room without an account and starts the own room from its measurements', () => {
    render(<MemoryRouter><Hero /></MemoryRouter>)
    expect(href(uz.landing.hero.primary)).toBe('#story')
    expect(href(uz.landing.hero.secondary)).toBe('/scan/draw')
    expect(screen.getByText(uz.landing.hero.noLidar)).toBeInTheDocument()
  })

  it('sends Do‘kon and Ustalar to their own sections', () => {
    render(<MemoryRouter><Footer /></MemoryRouter>)
    expect(href(uz.landing.footer.links.dokon)).toBe('/dokon')
    expect(href(uz.landing.footer.links.ustalar)).toBe('/ustalar')
    expect(href(uz.landing.footer.links.kirish)).toBe('/login')
  })
})
