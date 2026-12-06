import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { applyLanguage } from '@/i18n'
import Footer from './landing/Footer'

const credit = {
  id: 'a1', name_uz: "Bolalar karavoti, ko'k yulduzli", room_type: 'yotoqxona', thumbnail_url: null,
  title: 'Kids Bed', author: 'DKDTheGreat1', source_url: 'https://sketchfab.com/3d-models/b9ac989e61024b2a8959959ac51d149d',
  license: 'CC BY 4.0', license_url: 'https://creativecommons.org/licenses/by/4.0/',
}
const listModelCredits = vi.fn()
vi.mock('@/lib/api', () => ({ listModelCredits: () => listModelCredits() }))

const { default: CreditsPage } = await import('./CreditsPage')

afterEach(() => {
  applyLanguage('uz')
  listModelCredits.mockReset()
})

describe('3D model credits page', () => {
  it('credits each model: its title linked to Sketchfab, the author and the licence', async () => {
    listModelCredits.mockResolvedValue([credit])
    render(<MemoryRouter><CreditsPage /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: '3D modellar mualliflari' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Kids Bed' })).toHaveAttribute('href', credit.source_url)
    expect(screen.getByText(/muallif: DKDTheGreat1 \(Sketchfab\)/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', credit.license_url)

    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    expect(screen.getByRole('heading', { level: 1, name: '3D model credits' })).toBeInTheDocument()
    expect(screen.getByText(/by DKDTheGreat1 \(Sketchfab\)/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Русский' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Авторы 3D-моделей' })).toBeInTheDocument()
  })

  it('names the site a model came from, and its own licence (poly.pizza, CC BY 3.0)', async () => {
    listModelCredits.mockResolvedValue([{
      ...credit, id: 'a2', name_uz: 'Konditsioner, ichki blok (split)', title: 'Air conditioner', author: 'Poly by Google',
      source_url: 'https://poly.pizza/m/5KohLH0xc8d', license: 'CC BY 3.0', license_url: 'https://creativecommons.org/licenses/by/3.0/',
    }])
    render(<MemoryRouter><CreditsPage /></MemoryRouter>)
    expect(await screen.findByText(/muallif: Poly by Google \(Poly Pizza\)/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'CC BY 3.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/3.0/')
  })

  it('says so when the list cannot be loaded', async () => {
    listModelCredits.mockRejectedValue(new Error('offline'))
    render(<MemoryRouter><CreditsPage /></MemoryRouter>)
    expect(await screen.findByText(/Ro'yxatni yuklab bo'lmadi/)).toBeInTheDocument()
  })

  it('is linked from the landing footer', () => {
    render(<MemoryRouter><Footer /></MemoryRouter>)
    expect(screen.getByRole('link', { name: '3D modellar mualliflari' })).toHaveAttribute('href', '/mualliflar')
  })
})
