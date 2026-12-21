import { afterEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { applyLanguage } from '@/i18n'
import ru from '@/i18n/locales/ru.json'
import uz from '@/i18n/locales/uz.json'
import Nav from './Nav'
import Footer from './Footer'

// The header and footer of the public pages that are not the landing (/smeta).
afterEach(() => applyLanguage('uz'))

describe('public header', () => {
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

describe('where the public header and footer go', () => {
  const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href')

  it('keeps «Kirish» for accounts and sends «Sinab ko‘rish» to the landing’s sample room', () => {
    render(<MemoryRouter><Nav /></MemoryRouter>)
    expect(href(uz.landing.nav.login)).toBe('/login')
    expect(href(uz.landing.nav.start)).toBe('/#story')
  })

  it('sends Do‘kon and Ustalar to their own sections', () => {
    render(<MemoryRouter><Footer /></MemoryRouter>)
    expect(href(uz.landing.footer.links.dokon)).toBe('/dokon')
    expect(href(uz.landing.footer.links.ustalar)).toBe('/ustalar')
    expect(href(uz.landing.footer.links.kirish)).toBe('/login')
  })
})
