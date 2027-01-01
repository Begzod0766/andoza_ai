import { afterEach, describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PartDrawing } from './PartDrawing'
import { HoleTable } from './HoleTable'
import { computeProject, EMPTY_PRICE_BOOK, newCabinet, newProject } from '@/features/mebel/engine'
import type { Part } from '@/features/mebel/engine'
import i18n from '@/i18n'

const r = computeProject(newProject('x'), EMPTY_PRICE_BOOK, {})
const side = (role: 'side_left' | 'side_right') => r.parts.find(p => p.role === role)!

describe('PartDrawing', () => {
  it('draws the left side as seen from inside: its bottom on the right', () => {
    const left = side('side_left')
    const { container } = render(<PartDrawing part={left} />)
    const pin = container.querySelector('[data-hole="shelf_pin"] circle')!
    expect(Number(pin.getAttribute('cx'))).toBe(left.finished.length - 346)
  })

  it('draws the right side unmirrored: its bottom on the left', () => {
    const right = side('side_right')
    const { container } = render(<PartDrawing part={right} />)
    expect(Number(container.querySelector('[data-hole="shelf_pin"] circle')!.getAttribute('cx'))).toBe(346)
  })

  it('names both ends of a side so it is laid the right way round', () => {
    const ends = (role: 'side_left' | 'side_right') => {
      const { container, unmount } = render(<PartDrawing part={side(role)} />)
      const at = (x: number) => [...container.querySelectorAll('[data-end^="W"]')].find(e => Number(e.getAttribute('x')) === x)!.textContent
      const found = [at(0), at(side(role).finished.length)]
      unmount()
      return found
    }
    const top = `W1 · ${i18n.t('mebel.edge_side.top')} · 0.4 mm`, bottom = `W2 · ${i18n.t('mebel.edge_side.bottom')}`
    expect(ends('side_left')).toEqual([top, bottom])
    expect(ends('side_right')).toEqual([bottom, top])
  })
})

describe('PartDrawing dimensions', () => {
  const dims = (c: HTMLElement, axis: 'x' | 'y') =>
    [...c.querySelectorAll(`[data-dim="${axis}"]`)].map(e => ({ value: Number(e.textContent), at: Number(e.getAttribute('data-at')), row: Number(e.getAttribute('data-row')) }))

  it('labels no hole with u/v: positions are dimensions from the left and front edges', () => {
    const left = side('side_left')
    const { container } = render(<PartDrawing part={left} />)
    expect(container.textContent).not.toMatch(/\d+\/\d+/)
    const xs = dims(container, 'x').map(d => d.value)
    // the shelf pin at u = 346 on a mirrored side is 720 − 346 from the drawing's left edge
    expect(xs).toContain(left.finished.length - 346)
    expect(dims(container, 'y').map(d => d.value)).toContain(37)
  })

  it('hinge plate holes 32 mm apart get labels that do not overlap', () => {
    const left = side('side_left')
    const { container } = render(<PartDrawing part={left} />)
    const xs = dims(container, 'x')
    const font = Number(container.querySelector('[data-dim="x"]')!.getAttribute('font-size'))
    for (const a of xs) for (const b of xs) {
      if (a !== b && a.row === b.row) expect(Math.abs(a.at - b.at)).toBeGreaterThanOrEqual(font)
    }
    // 85 and 117 from the bottom end are both there
    expect(xs.map(d => d.value)).toEqual(expect.arrayContaining([left.finished.length - 85, left.finished.length - 117]))
  })
})

describe('HoleTable', () => {
  it('gives each hole as mm from the left and the front edge, as drawn', () => {
    const left = side('side_left')
    render(<HoleTable part={left} />)
    // the drawn left end of a left side is its top; the bottom edge is always L1
    for (const edge of [`W1 · ${i18n.t('mebel.edge_side.top')}`, `L1 · ${i18n.t('mebel.edge_side.front')}`]) {
      expect(screen.getByRole('columnheader', { name: i18n.t('mebel.drill.from_edge', { edge }) })).toBeInTheDocument()
    }
    const pin = screen.getAllByRole('row').find(r => r.textContent?.startsWith(i18n.t('mebel.drill.kinds.shelf_pin')))!
    expect(pin.textContent).toContain(String(left.finished.length - 346))
  })
})

describe('PartDrawing end labels', () => {
  it('sit inside the part, so they never cross the dimensions on the left', () => {
    for (const role of ['side_left', 'side_right'] as const) {
      const { container, unmount } = render(<PartDrawing part={side(role)} />)
      expect(container.querySelectorAll('[data-end^="W"]')).toHaveLength(2)
      for (const e of container.querySelectorAll('[data-end^="W"]')) {
        const x = Number(e.getAttribute('x')), dy = Number(e.getAttribute('dy'))
        // rotated −90°: dy moves the text along x; at the left edge it must move in (+)
        if (x === 0) expect(dy).toBeGreaterThan(0)
        else expect(dy).toBeLessThan(0)
      }
      unmount()
    }
  })
})

describe('one meaning for each end', () => {
  const p = newProject('x')
  p.defaults.bottomJoint = 'under_sides'
  const under = computeProject(p, EMPTY_PRICE_BOOK, {}).parts
  const cells = (role: Part['role']) => {
    render(<HoleTable part={under.find(x => x.role === role)!} />)
    return screen.getAllByRole('row').slice(1).map(r => [...r.querySelectorAll('td')].map(c => c.textContent!))
  }

  it('a side standing on the bottom: its end holes are in W2, the lower end, and at 0 — not a dash', () => {
    const edge = cells('side_right').filter(c => c[0] === i18n.t('mebel.drill.kinds.confirmat_edge'))
    expect(edge).toHaveLength(3)
    // drawn from its lower end: 0 mm along, 50 from the front edge
    expect(edge[0].slice(1, 4)).toEqual([`W2 · ${i18n.t('mebel.edge_side.bottom')}`, '0', '50'])
  })

  it('says which face A and B are', () => {
    const faces = new Set(cells('bottom').map(c => c[1]))
    expect(faces).toEqual(new Set([`B · ${i18n.t('mebel.face.under')}`]))
  })

  it('names each end once, clear of the rings of its holes, on a part as narrow as a rail', () => {
    const rail = under.find(x => x.role === 'rail_back')!
    const { container } = render(<PartDrawing part={rail} />)
    expect([...container.querySelectorAll('text')].filter(e => e.textContent!.startsWith('W1'))).toHaveLength(1)
    const ring = Math.max(...[...container.querySelectorAll('[data-hole="confirmat_edge"] circle')].map(c => Number(c.getAttribute('r'))))
    const left = container.querySelector('[data-end="W1"]')!
    // rotated: dy is how far in the text's foot stands, its height is under one font size
    expect(Number(left.getAttribute('dy')) - Number(left.getAttribute('font-size'))).toBeGreaterThan(ring)
  })

  it('draws the banded edges thick, each on its own side', () => {
    const wall = newProject('x')
    wall.cabinets = [newCabinet('M1', 0, 'wall')]
    const part = computeProject(wall, EMPTY_PRICE_BOOK, {}).parts.find(x => x.role === 'side_right')!
    const { container } = render(<PartDrawing part={part} />)
    const at = (code: string) => ['x1', 'y1', 'x2', 'y2'].map(a => Number(container.querySelector(`[data-band="${code}"]`)!.getAttribute(a)))
    const { length: L, width: W } = part.finished
    expect(at('L1')[1]).toBeGreaterThan(W / 2) // the front edge, along the bottom
    expect(at('W2')[0]).toBeLessThan(L / 2) // the lower end, at the left
    expect(at('W1')[0]).toBeGreaterThan(L / 2)
    expect(container.querySelector('[data-band="L2"]')).toBeNull()
  })
})

describe('the groove for an HDF back', () => {
  const p = newProject('x')
  p.defaults.back.kind = 'hdf_groove'
  p.cabinets = [newCabinet('M1', 0, 'wall')]
  const parts = computeProject(p, EMPTY_PRICE_BOOK, {}).parts
  const of = (role: Part['role']) => parts.find(x => x.role === role)!

  it('is drawn along the rear edge: 16 mm in, 4 mm wide for 3 mm HDF, the whole length', () => {
    const { container } = render(<PartDrawing part={of('side_left')} />)
    const strip = container.querySelector('[data-groove="A"] rect')!
    // the rear edge is the top of the drawing
    expect(['x', 'y', 'width', 'height'].map(a => Number(strip.getAttribute(a)))).toEqual([0, 16, of('side_left').finished.length, 4])
    expect(strip.hasAttribute('stroke-dasharray')).toBe(false)
  })

  it('in the top panel it is in the underside: drawn dashed', () => {
    const { container } = render(<PartDrawing part={of('top')} />)
    expect(container.querySelector('[data-groove="B"] rect')!.hasAttribute('stroke-dasharray')).toBe(true)
  })

  it('has its own line in the hole table: face, place, width and depth', () => {
    render(<HoleTable part={of('top')} />)
    const row = screen.getByTestId('groove-row')
    expect(row).toHaveTextContent(i18n.t('mebel.drill.kinds.groove'))
    expect(row).toHaveTextContent(`B · ${i18n.t('mebel.face.under')}`)
    expect(row).toHaveTextContent(i18n.t('mebel.drill.groove_line', { from: '16', w: '4', d: '8' }))
  })
})

describe('the lines over the drawing fit its width', () => {
  afterEach(async () => { await i18n.changeLanguage('uz') })

  it.each(['uz', 'ru', 'en'])('%s: from the narrowest cabinet to a wide one, nothing runs past the edge or into its neighbour', async (lng) => {
    await i18n.changeLanguage(lng)
    for (const width of [150, 300, 600, 1200]) {
      const p = newProject('x')
      p.defaults.back.kind = 'hdf_groove'
      p.cabinets[0].width = width
      const part = computeProject(p, EMPTY_PRICE_BOOK, {}).parts.find(x => x.role === 'bottom')!
      const { container, unmount } = render(<PartDrawing part={part} title={`${part.id} (×4)`} />)
      const svg = container.querySelector('svg')!
      const [x0, y0, w] = svg.getAttribute('viewBox')!.split(' ').map(Number)
      // 0.6 of the type size is a wide guess for one letter
      const boxes = [...svg.querySelectorAll('text[data-over]')].map((e) => {
        const size = Number(e.getAttribute('font-size')), long = e.textContent!.length * size * 0.6, x = Number(e.getAttribute('x')), y = Number(e.getAttribute('y'))
        return { text: e.textContent!, x1: e.getAttribute('text-anchor') === 'end' ? x - long : x, x2: e.getAttribute('text-anchor') === 'end' ? x : x + long, y1: y - size * 0.8, y2: y }
      })
      expect(boxes.length).toBeGreaterThanOrEqual(3)
      for (const b of boxes) {
        expect(b.x1, `${width} ${b.text}`).toBeGreaterThanOrEqual(x0)
        expect(b.x2, `${width} ${b.text}`).toBeLessThanOrEqual(x0 + w)
        expect(b.y1, `${width} ${b.text}`).toBeGreaterThanOrEqual(y0)
        expect(b.y2).toBeLessThan(0)
        for (const o of boxes) if (o !== b) expect(b.x1 < o.x2 && o.x1 < b.x2 && b.y1 < o.y2 && o.y1 < b.y2, `${width}: ${b.text} × ${o.text}`).toBe(false)
      }
      // the note is whole, however many lines it takes
      const note = [...svg.querySelectorAll('text[data-over="groove"]')].map(e => e.textContent).join(' ')
      expect(note).toBe(i18n.t('mebel.drill.groove_note', { face: `A · ${i18n.t('mebel.face.upper')}`, from: '16', w: '4', d: '8' }))
      unmount()
    }
  })
})

describe('the line of the drawer\'s half of a ball slide', () => {
  const drawers = (type: 'ball45' | 'roller11') => {
    const p = newProject('x')
    p.defaults.slide = { type, narrower: 26 }
    p.cabinets[0].drawers = 3
    return computeProject(p, EMPTY_PRICE_BOOK, {}).parts
  }
  const boxSide = drawers('ball45').find((x) => x.role === 'drawer_side')!

  it('runs along the whole box side, 32 mm from its lower edge, on the outer face', () => {
    const { container } = render(<PartDrawing part={boxSide} />)
    const [line] = container.querySelectorAll('[data-slide-line="32"] line')
    // the lower edge of a drawer box is L2, the top of the drawing
    expect(['x1', 'y1', 'x2', 'y2'].map((a) => Number(line.getAttribute(a)))).toEqual([0, 32, 500, 32])
    expect(line.hasAttribute('stroke-dasharray')).toBe(true)
    const note = [...container.querySelectorAll('text[data-over="slide"]')].map((e) => e.textContent).join(' ')
    expect(note).toBe(i18n.t('mebel.drill.slide_note', { face: `B · ${i18n.t('mebel.face.outer')}`, from: '32' }))
  })

  it('is a line of its own in the hole table, not holes', () => {
    render(<HoleTable part={boxSide} />)
    expect(screen.getByTestId('slide-line-row')).toHaveTextContent(i18n.t('mebel.drill.slide_line', { from: '32' }))
    expect(boxSide.holes!.every((h) => h.kind !== 'slide')).toBe(true)
  })

  it('a roller slide carries the box from below: no line', () => {
    const part = drawers('roller11').find((x) => x.role === 'drawer_side')!
    const { container } = render(<><PartDrawing part={part} /><HoleTable part={part} /></>)
    expect(container.querySelector('[data-slide-line]')).toBeNull()
    expect(screen.queryByTestId('slide-line-row')).toBeNull()
  })

  it.each(['uz', 'ru', 'en'])('%s: its note fits over the shortest box', async (lng) => {
    await i18n.changeLanguage(lng)
    const p = newProject('x')
    p.cabinets[0] = { ...p.cabinets[0], drawers: 4, depth: 300 }
    const part = computeProject(p, EMPTY_PRICE_BOOK, {}).parts.find((x) => x.role === 'drawer_side')!
    expect(part.finished.length).toBe(250)
    const { container, unmount } = render(<PartDrawing part={part} />)
    const [x0, , w] = container.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number)
    for (const e of container.querySelectorAll('text[data-over="slide"]')) {
      expect(Number(e.getAttribute('x')) + e.textContent!.length * Number(e.getAttribute('font-size')) * 0.6).toBeLessThanOrEqual(x0 + w)
    }
    unmount()
    await i18n.changeLanguage('uz')
  })
})

describe('the hole table on paper', () => {
  const parts = () => {
    const p = newProject('x')
    p.defaults.back = { kind: 'hdf_groove', materialId: null, thickness: 3, grooveDepth: 8, grooveOffset: 16 }
    p.cabinets[0].drawers = 4
    return computeProject(p, EMPTY_PRICE_BOOK, {}).parts
  }
  const rows = (root: Element) => [...root.querySelectorAll('tbody tr')].map((e) => e.textContent)

  it('a part with many holes has its rows in two halves side by side, each headed, none left out or moved', () => {
    const part = parts().find((x) => x.role === 'side_left')!
    const screenRows = rows(render(<HoleTable part={part} />).container)
    expect(screenRows).toHaveLength(part.holes!.length + 1) // and the groove
    const { container } = render(<HoleTable part={part} print />)
    const [one, two, ...more] = container.querySelectorAll('table')
    expect(more).toHaveLength(0)
    expect(one.querySelector('thead')!.textContent).toBe(two.querySelector('thead')!.textContent)
    expect(rows(one).length - rows(two).length).toBeLessThanOrEqual(1)
    expect([...rows(one), ...rows(two)]).toEqual(screenRows)
  })

  it('a drawer box side has them in one, the slide\'s line last', () => {
    const part = parts().find((x) => x.role === 'drawer_side')!
    const { container } = render(<HoleTable part={part} print />)
    expect(container.querySelectorAll('table')).toHaveLength(1)
    expect(rows(container).at(-1)).toContain(i18n.t('mebel.drill.slide_line', { from: '32' }))
  })
})

describe('PartDrawing where it is small', () => {
  afterEach(() => { vi.restoreAllMocks() })
  const tall = () => {
    const p = newProject('x')
    p.cabinets = [{ ...newCabinet('M1', 0, 'tall'), height: 2400, shelves: 8 }]
    return computeProject(p, EMPTY_PRICE_BOOK, {}).parts
  }
  /** As the page draws it in a place `width` px wide: each dimension with its box in px. */
  const draw = (part: Part, width: number, print = false) => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width } as DOMRect)
    const { container, unmount } = render(<PartDrawing part={part} print={print} />)
    const svg = container.querySelector('svg')!
    const [vx, vy, vw, vh] = svg.getAttribute('viewBox')!.split(' ').map(Number)
    const k = width / vw
    const boxes = [...svg.querySelectorAll('[data-dim]')].map((e) => {
      const size = Number(e.getAttribute('font-size'))
      const w = e.textContent!.length * 0.56 * size
      const x = Number(e.getAttribute('x')) - (e.getAttribute('text-anchor') === 'middle' ? w / 2 : w)
      const y = Number(e.getAttribute('y')) + (e.getAttribute('data-dim') === 'y' ? 0.35 * size : 0)
      return { text: `${e.getAttribute('data-dim')}${e.textContent}`, px: size * k, x, top: y - 0.72 * size, w, h: 0.72 * size }
    })
    const html = svg.outerHTML
    unmount()
    vi.restoreAllMocks()
    return { boxes, html, view: { vx, vy, vw, vh } }
  }

  it.each([['a 2400 mm side', 0], ['the other side', 1], ['the bottom', 2]])('%s on a 360 px phone: every dimension can be read, lies on no other and is not cut off', (_, i) => {
    const { boxes, view: { vx, vy, vw, vh } } = draw(tall()[i], 290)
    expect(boxes.length).toBeGreaterThan(2)
    for (const a of boxes) {
      expect(a.px).toBeGreaterThanOrEqual(9.9)
      expect(a.x).toBeGreaterThanOrEqual(vx)
      expect(a.x + a.w).toBeLessThanOrEqual(vx + vw)
      expect(a.top).toBeGreaterThanOrEqual(vy)
      expect(a.top + a.h).toBeLessThanOrEqual(vy + vh)
      for (const b of boxes) if (a !== b) {
        expect(a.x < b.x + b.w && b.x < a.x + a.w && a.top < b.top + b.h && b.top < a.top + a.h, `${a.text} ${b.text}`).toBe(false)
      }
    }
  })

  // The band grew with the type, to 44 mm: it lay over the hinge cups and the whole front row of holes
  // (check of 2027-01-01, labels-707-1).
  it.each([246, 286, 340, 480])('%i px wide: the edge bands stay as thin as on a wide place, clear of the holes, and thicker than the outline', (px) => {
    const p = newProject('x')
    p.cabinets[0] = { ...p.cabinets[0], type: 'tall', width: 500, height: 2400, shelves: 5 }
    const parts = computeProject(p, EMPTY_PRICE_BOOK, {}).parts.filter(x => x.role === 'door' || x.role === 'side_left')
    expect(parts).toHaveLength(2)
    for (const part of parts) {
      const look = (width: number) => {
        const svg = new DOMParser().parseFromString(draw(part, width).html, 'text/html').querySelector('svg')!
        const n = (e: Element, a: string) => Number(e.getAttribute(a))
        const thick = n(svg.querySelector('[data-band]')!, 'stroke-width')
        const front = [...svg.querySelectorAll('[data-hole] circle')].filter(c => c.getAttribute('stroke') === '#111')
        // the holes a band along the front edge would reach
        const under = front.filter(c => part.finished.width - n(c, 'cy') < thick).length
        return { thick, under, outline: n(svg.querySelector('rect')!, 'stroke-width') }
      }
      const small = look(px)
      expect(small.thick).toBe(look(2000).thick)
      expect(small.thick).toBeLessThan(10)
      expect(small.under).toBe(0)
      expect(small.outline).toBeLessThan(small.thick * 0.6)
    }
  })

  it('a wide place and paper have the drawing they always had', () => {
    const [side] = tall()
    const plain = render(<PartDrawing part={side} />).container.querySelector('svg')!.outerHTML
    expect(draw(side, 2600).html).toBe(plain)
    expect(draw(side, 290).html).not.toBe(plain)
    expect(draw(side, 290, true).html).toBe(draw(side, 0, true).html)
  })
})
