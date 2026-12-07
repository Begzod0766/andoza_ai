import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useRoomStore } from '@/store/roomStore'
import { MontajSection } from './MontajSection'

const point = (id: string, type: 'socket1' | 'switch1' | 'ac', wallId = 'A', heightMm = 300) => ({ id, type, wallId, positionMm: 500, heightMm })

beforeEach(() => useRoomStore.setState({ electricals: [] }))

describe('MontajSection', () => {
  it('says how to add the first point when there are none, instead of an empty shell', () => {
    render(<MontajSection />)
    expect(screen.getByText("Elektr nuqtalari yo'q")).toBeInTheDocument()
    expect(screen.getByText(/devorni bosing/i)).toBeInTheDocument()
    expect(screen.queryByText(/sozlamalar yo'q/)).toBeNull()
  })

  it('lists the placed points by kind with how many of each and where they are', () => {
    useRoomStore.setState({ electricals: [point('1', 'socket1', 'A', 300), point('2', 'socket1', 'B', 1100), point('3', 'switch1', 'D', 900)] })
    render(<MontajSection />)
    expect(screen.getByText('Elektr nuqtalari (3)')).toBeInTheDocument()
    expect(screen.getByText('Rozetka · 2')).toBeInTheDocument()
    expect(screen.getByText('Kalit (1 tugmali) · 1')).toBeInTheDocument()
    expect(screen.getByText('Devor A · 30 sm balandlikda')).toBeInTheDocument()
    expect(screen.getByText('Devor B · 110 sm balandlikda')).toBeInTheDocument()
  })

  it('takes one point off, and only that one', () => {
    useRoomStore.setState({ electricals: [point('1', 'socket1', 'A'), point('2', 'ac', 'C', 2200)] })
    render(<MontajSection />)
    fireEvent.click(screen.getByLabelText(/Konditsionerni olib tashlash/))
    expect(useRoomStore.getState().electricals.map((e) => e.id)).toEqual(['1'])
    expect(screen.queryByText(/Konditsioner ·/)).toBeNull()
  })
})

describe('MontajSection: a hood socket (kitchen re-check 2026-11-19 R5)', () => {
  it('a socket placed at the hood\'s height reads as the hood\'s, not a plain socket', () => {
    useRoomStore.setState({ electricals: [point('h', 'socket1', 'C', 2000), point('w', 'socket1', 'C', 1100)] })
    render(<MontajSection />)
    expect(screen.getByText('Devor C · 200 sm balandlikda · Vityajka rozetkasi')).toBeInTheDocument()
    expect(screen.getByText('Devor C · 110 sm balandlikda')).toBeInTheDocument()
  })
})

describe('MontajSection compact (radiators first, phone QA 2026-12-07)', () => {
  it('says there are no points in a short line, not a centred block', () => {
    render(<MontajSection compact />)
    const note = screen.getByTestId('montaj-empty')
    expect(note.className).not.toContain('py-6')
    // Phone QA 2026-12-07 #3: one short muted line — no bold heading, no two-line hint under it.
    expect(note.textContent).toBe("Elektr nuqtalari yo'q")
    expect(note.className).toContain('text-ink-muted')
    expect(note.querySelector('.font-semibold')).toBeNull()
    expect(screen.queryByText(/devorni bosing/i)).toBeNull()
  })
})
