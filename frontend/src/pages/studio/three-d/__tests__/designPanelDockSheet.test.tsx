/**
 * Every stage's design panel is one bottom sheet (2026-12-07): on the phone the right half was ~187 px, so the
 * recent sections broke every label over 3–4 lines. The plumbing sheet (mobile QA 2026-11-09 #1) was already
 * right; now all stages use it, the 3D stays visible above it.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
vi.mock('@/components/studio/DesignPanel', () => ({ DesignPanel: () => <div>panel</div> }))
import { DesignPanelDock, sheetCap } from '../DesignPanelDock'

const props = (activePhase: string) => ({
  showPanel: true, setShowPanel: () => {}, room: {} as never,
  activePhase: activePhase as never, selectedWall: null, setSelectedWall: () => {}, selectedLightId: null,
  selectLight: () => {}, armedLightType: null, setArmedLightType: () => {}, planMode: false,
})

const STAGES = ['boyoq', 'pol', 'demontaj', 'montaj', 'suvoq', 'shpaklovka', 'quvurlar', 'jihozlar', 'mebel', 'chiroq']

describe('the design panel is a bottom sheet for every stage', () => {
  it.each(STAGES)('%s comes up from the bottom at full width', (phase) => {
    render(<DesignPanelDock {...props(phase)} />)
    const cls = screen.getByTestId('design-panel-mobile').className
    for (const c of ['w-full', 'bottom-0', 'inset-x-0', 'rounded-t-3xl', 'overflow-hidden']) expect(cls).toContain(c)
    expect(cls).not.toContain('w-1/2')
    expect(cls).not.toContain('translate-x')
    expect(cls).not.toContain('lg:')
    // Re-check 2026-11-12, #244: a 1 pt light line down the sheet's left edge — the sidebar's border.
    expect(cls).not.toMatch(/border-l/)
  })

  // Mobile QA 2026-11-12 (#244): only the body below the header scrolls, inside a sheet that clips, and the
  // last line clears the home indicator.
  it.each(STAGES)('%s scrolls its body only, below a header that stays put', (phase) => {
    render(<DesignPanelDock {...props(phase)} />)
    expect(screen.getByTestId('design-panel-mobile').className).not.toMatch(/(^| )overflow-y-auto/)
    const body = screen.getByTestId('design-panel-scroll')
    for (const c of ['overflow-y-auto', 'min-h-0', 'pb-[env(safe-area-inset-bottom)]']) expect(body.className).toContain(c)
    const header = screen.getByTestId('design-panel-handle')
    expect(body.contains(header)).toBe(false)
    expect(header.className).toContain('shrink-0')
    expect(header.contains(screen.getByRole('button', { name: /yopish|close|закрыть/i }))).toBe(true)
  })

  it.each(STAGES)('%s consumes outside taps except for live plumbing controls', (phase) => {
    const setShowPanel = vi.fn()
    const { container } = render(<DesignPanelDock {...props(phase)} setShowPanel={setShowPanel} />)
    const backdrop = container.querySelector('.fixed.inset-0')
    if (phase === 'quvurlar' || phase === 'jihozlar') {
      expect(backdrop).toBeNull()
    } else {
      fireEvent.click(backdrop!)
      expect(setShowPanel).toHaveBeenCalledWith(false)
    }
  })

  it('the stages that put a finish on a surface stop lower, so the wall stays in view', () => {
    for (const p of ['boyoq', 'pol', 'suvoq', 'shpaklovka']) expect(sheetCap(p as never)).toBe('max-h-[50vh]')
    for (const p of ['demontaj', 'montaj', 'quvurlar', 'jihozlar', 'mebel', 'chiroq']) expect(sheetCap(p as never)).toBe('max-h-[60vh]')
    render(<DesignPanelDock {...props('pol')} />)
    expect(screen.getByTestId('design-panel-mobile').className).toContain('max-h-[50vh]')
  })

  it('reserves separate preview space only for lighting', () => {
    const { rerender } = render(<DesignPanelDock {...props('chiroq')} />)
    expect(screen.getByTestId('design-panel-mobile')).toHaveAttribute('data-light-controls')
    rerender(<DesignPanelDock {...props('mebel')} />)
    expect(screen.getByTestId('design-panel-mobile')).not.toHaveAttribute('data-light-controls')
  })

  it('the close button closes it', () => {
    const setShowPanel = vi.fn()
    render(<DesignPanelDock {...props('demontaj')} setShowPanel={setShowPanel} />)
    fireEvent.click(screen.getByRole('button', { name: /yopish|close|закрыть/i }))
    expect(setShowPanel).toHaveBeenCalledWith(false)
  })
})

describe('a swipe down on the header closes the sheet', () => {
  const swipe = (el: Element, from: number, to: number) => {
    fireEvent.touchStart(el, { touches: [{ clientX: 100, clientY: from }] })
    fireEvent.touchEnd(el, { changedTouches: [{ clientX: 100, clientY: to }] })
  }
  it('80 px down on the header closes it', () => {
    const setShowPanel = vi.fn()
    render(<DesignPanelDock {...props('boyoq')} setShowPanel={setShowPanel} />)
    swipe(screen.getByTestId('design-panel-handle'), 100, 180)
    expect(setShowPanel).toHaveBeenCalledWith(false)
  })
  it('a short drag does not', () => {
    const setShowPanel = vi.fn()
    render(<DesignPanelDock {...props('boyoq')} setShowPanel={setShowPanel} />)
    swipe(screen.getByTestId('design-panel-handle'), 100, 120)
    expect(setShowPanel).not.toHaveBeenCalled()
  })
  it('the same swipe in the body scrolls the list, it does not close the sheet', () => {
    const setShowPanel = vi.fn()
    render(<DesignPanelDock {...props('boyoq')} setShowPanel={setShowPanel} />)
    swipe(screen.getByTestId('design-panel-scroll'), 100, 180)
    expect(setShowPanel).not.toHaveBeenCalled()
  })
})

// QA #380 3: a tap within the 300 ms the closed sheet takes to slide away landed on the sheet, not the 3D.
describe('the closed sheet lets taps through as it slides away', () => {
  it.each(['quvurlar', 'boyoq', 'montaj'])('%s: closed, it catches no taps', (phase) => {
    render(<DesignPanelDock {...props(phase)} showPanel={false} />)
    const cls = screen.getByTestId('design-panel-mobile').className
    expect(cls).toMatch(/(^| )pointer-events-none( |$)/)
    expect(cls).toContain('translate-y-full')
  })
  it('open, it does', () => {
    render(<DesignPanelDock {...props('boyoq')} />)
    const cls = screen.getByTestId('design-panel-mobile').className
    expect(cls).not.toMatch(/(^| )pointer-events-none( |$)/)
    expect(cls).toContain('translate-y-0')
  })
})

// Phone QA 2026-12-07 #1: the body kept the last panel's offset, so Suvoq opened with its title cut off and
// Shpaklovka scrolled down. Each stage's panel now opens at the top.
describe('each panel opens at its top', () => {
  it('a new stage starts at the top of the body', () => {
    const { rerender } = render(<DesignPanelDock {...props('pol')} />)
    const body = screen.getByTestId('design-panel-scroll')
    body.scrollTop = 300
    rerender(<DesignPanelDock {...props('shpaklovka')} />)
    expect(body.scrollTop).toBe(0)
  })
  it('opening the sheet again starts at the top', () => {
    const { rerender } = render(<DesignPanelDock {...props('suvoq')} />)
    const body = screen.getByTestId('design-panel-scroll')
    body.scrollTop = 200
    rerender(<DesignPanelDock {...props('suvoq')} showPanel={false} />)
    rerender(<DesignPanelDock {...props('suvoq')} />)
    expect(body.scrollTop).toBe(0)
  })
  it('a re-render at the same stage keeps where the user scrolled to', () => {
    const { rerender } = render(<DesignPanelDock {...props('pol')} />)
    const body = screen.getByTestId('design-panel-scroll')
    body.scrollTop = 120
    rerender(<DesignPanelDock {...props('pol')} selectedWall="A" />)
    expect(body.scrollTop).toBe(120)
  })
  it('marks the sheet so the wall ring\'s layer stops at its top', () => {
    render(<DesignPanelDock {...props('boyoq')} />)
    expect(screen.getByTestId('design-panel-mobile').hasAttribute('data-radial-exempt')).toBe(true)
  })
})

// QA #9 (2026-12-08): the 3D took ~20 s on a phone. The closed sheet still rendered its panel, and the
// furniture stage's catalog downloaded ~60–140 thumbnails (~1 MB on prod) nobody could see, racing the sky and
// the walls' textures. The panel now mounts the first time the sheet opens, and stays mounted after.
describe('the panel waits for the sheet to open', () => {
  it('closed from the start, the panel is not rendered', () => {
    render(<DesignPanelDock {...props('mebel')} showPanel={false} />)
    expect(screen.queryByText('panel')).toBeNull()
    // The sheet itself is still there, so it can slide up when opened.
    expect(screen.getByTestId('design-panel-mobile')).toBeTruthy()
  })
  it('opening the sheet renders the panel', () => {
    const { rerender } = render(<DesignPanelDock {...props('mebel')} showPanel={false} />)
    rerender(<DesignPanelDock {...props('mebel')} />)
    expect(screen.getByText('panel')).toBeTruthy()
  })
  it('closing it again keeps the panel, so it slides away with its content', () => {
    const { rerender } = render(<DesignPanelDock {...props('mebel')} />)
    rerender(<DesignPanelDock {...props('mebel')} showPanel={false} />)
    expect(screen.getByText('panel')).toBeTruthy()
  })
})

describe('mobile plumbing sheet', () => {
  it.each(['quvurlar', 'jihozlar'])('keeps Done accessible above the scrolling %s form', phase => {
    const setShowPanel = vi.fn()
    render(<DesignPanelDock {...props(phase)} setShowPanel={setShowPanel} />)
    const done = screen.getByRole('button', { name: /Tayyor|Done|Готово/i })
    expect(screen.getByTestId('design-panel-handle')).toContainElement(done)
    fireEvent.click(done)
    expect(setShowPanel).toHaveBeenCalledWith(false)
  })

  it('expands by tap, collapses by swipe, and reopens compact', () => {
    const setShowPanel = vi.fn()
    const { rerender } = render(<DesignPanelDock {...props('quvurlar')} setShowPanel={setShowPanel} />)
    const panel = screen.getByTestId('design-panel-mobile')
    const handle = screen.getByTestId('design-panel-handle')
    expect(panel.className).toContain('max-h-[46dvh]')
    fireEvent.click(screen.getByRole('button', { expanded: false }))
    expect(panel.className).toContain('max-h-[76dvh]')
    fireEvent.touchStart(handle, { touches: [{ clientY: 80 }] })
    fireEvent.touchEnd(handle, { changedTouches: [{ clientY: 180 }] })
    expect(panel.className).toContain('max-h-[46dvh]')
    expect(setShowPanel).not.toHaveBeenCalled()
    fireEvent.touchStart(handle, { touches: [{ clientY: 180 }] })
    fireEvent.touchEnd(handle, { changedTouches: [{ clientY: 80 }] })
    expect(panel.className).toContain('max-h-[76dvh]')
    rerender(<DesignPanelDock {...props('quvurlar')} showPanel={false} />)
    rerender(<DesignPanelDock {...props('quvurlar')} />)
    expect(panel.className).toContain('max-h-[46dvh]')
  })

  it('dismisses the previous sheet when the stage picker opens', () => {
    const setShowPanel = vi.fn()
    const { rerender } = render(<DesignPanelDock {...props('quvurlar')} setShowPanel={setShowPanel} />)
    rerender(<DesignPanelDock {...props('quvurlar')} setShowPanel={setShowPanel} menuOpen />)
    expect(screen.getByTestId('design-panel-mobile')).toHaveClass('invisible')
    expect(setShowPanel).toHaveBeenCalledWith(false)
  })
})
