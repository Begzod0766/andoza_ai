import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { CabinetView } from './CabinetView'
import { computeProject, EMPTY_PRICE_BOOK, newFreePart, newProject } from '@/features/mebel/engine'
import i18n from '@/i18n'

// The canvas as plain elements: its meshes take the clicks a browser sends after a press.
const gl = vi.hoisted(() => ({ works: true }))
vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }: { children: ReactNode }) => {
    if (!gl.works) throw new Error('Error creating WebGL context.')
    return <div data-testid="canvas">{children}</div>
  },
  useThree: () => ({ camera: { position: { set() {} }, lookAt() {} }, size: { width: 800, height: 400 }, controls: null }),
}))
vi.mock('@react-three/drei', () => ({ OrbitControls: () => null }))

const project = newProject('x')
const { parts } = computeProject(project, EMPTY_PRICE_BOOK, {})
const t = (k: string) => i18n.t(k)
const quiet = vi.spyOn(console, 'error')
beforeEach(() => { gl.works = true; quiet.mockImplementation(() => {}) }) // <mesh> is no HTML element
afterEach(() => quiet.mockReset())

function view(onSelect = vi.fn()) {
  const { container } = render(<CabinetView parts={parts} selectedPartId={null} onSelect={onSelect} />)
  return { onSelect, mesh: container.querySelector('mesh')! }
}
/** jsdom has no PointerEvent: a mouse event that also knows whose it is. */
class Press extends MouseEvent {
  isPrimary: boolean
  pointerType: string
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init)
    this.isPrimary = !!init.isPrimary
    this.pointerType = init.pointerType ?? ''
  }
}
Object.defineProperty(window, 'PointerEvent', { value: Press, configurable: true })
const finger = (id: number, x: number, y: number, over = {}) => ({ pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, buttons: 1, ...over })
const mouse = (x: number, y: number) => ({ pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y, buttons: 1 })

describe('CabinetView: a press', () => {
  it('that stays where it is selects the part, by mouse and by finger', () => {
    const { onSelect, mesh } = view()
    fireEvent.pointerDown(mesh, mouse(100, 100))
    fireEvent.pointerMove(mesh, mouse(101, 101))
    fireEvent.click(mesh)
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith(parts[0].id)
    fireEvent.pointerDown(mesh, finger(1, 100, 100))
    fireEvent.pointerMove(mesh, finger(1, 104, 105)) // a finger is never quite still
    fireEvent.click(mesh)
    expect(onSelect).toHaveBeenCalledTimes(2)
  })

  it('that turned the view does not, even when it ends where it began', () => {
    const { onSelect, mesh } = view()
    for (const at of [mouse, (x: number, y: number) => finger(1, x, y)]) {
      fireEvent.pointerDown(mesh, at(100, 100))
      fireEvent.pointerMove(mesh, at(160, 100))
      fireEvent.pointerMove(mesh, at(100, 100))
      fireEvent.click(mesh)
    }
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('during which the wheel zoomed the view does not; a wheel before the press changes nothing', () => {
    const { onSelect, mesh } = view()
    fireEvent.pointerDown(mesh, mouse(100, 100))
    fireEvent.wheel(mesh, { deltaY: 120 })
    fireEvent.click(mesh)
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.wheel(mesh, { deltaY: 120 })
    fireEvent.pointerDown(mesh, mouse(100, 100))
    fireEvent.click(mesh)
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('of two fingers, a zoom, does not', () => {
    const { onSelect, mesh } = view()
    fireEvent.pointerDown(mesh, finger(1, 100, 100))
    fireEvent.pointerDown(mesh, finger(2, 200, 100))
    fireEvent.click(mesh)
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.pointerDown(mesh, finger(1, 100, 100)) // the next tap is a tap
    fireEvent.click(mesh)
    expect(onSelect).toHaveBeenCalledTimes(1)
  })
})

describe('CabinetView with nothing to draw', () => {
  const p = newProject('x')
  p.freeParts = [newFreePart('D1')]

  it('free parts alone: one line says they are not shown in 3D', () => {
    const { container } = render(<CabinetView parts={computeProject({ ...p, cabinets: [] }, EMPTY_PRICE_BOOK, {}).parts} selectedPartId={null} onSelect={() => {}} />)
    expect(screen.getByRole('status')).toHaveTextContent(t('mebel.view3d_free'))
    expect(container.querySelector('mesh')).toBeNull()
  })

  it('says nothing beside a cabinet, nor while a size is being typed', () => {
    const { rerender } = render(<CabinetView parts={computeProject(p, EMPTY_PRICE_BOOK, {}).parts} selectedPartId={null} onSelect={() => {}} />)
    expect(screen.queryByRole('status')).toBeNull()
    rerender(<CabinetView parts={[]} selectedPartId={null} onSelect={() => {}} />)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('no WebGL: a line in the picture\'s place, and what stands round it stays', () => {
    gl.works = false
    render(<div><CabinetView parts={parts} selectedPartId={null} onSelect={() => {}} /><p>Raskroy</p></div>)
    expect(screen.getByRole('status')).toHaveTextContent(t('mebel.view3d_off'))
    expect(screen.getByText('Raskroy')).toBeInTheDocument()
  })
})
