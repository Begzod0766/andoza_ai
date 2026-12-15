import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { useStudioTabNav } from '@/components/studio/StudioTabStrip'

function setup(start: string) {
  const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[start]}>{children}</MemoryRouter>
  return renderHook(() => ({ nav: useStudioTabNav('r1'), location: useLocation() }), { wrapper })
}

describe('3D ↔ Smeta hop (phone QA 2026-12-06 b, #9b)', () => {
  it("from the studio, opens the smeta over it (the scene stays mounted), keeping the app's flags", () => {
    const { result } = setup('/studio/r1/ichkarida?app=1')
    act(() => result.current.nav!.goNext())
    expect(result.current.location.pathname).toBe('/studio/r1/ichkarida')
    expect(result.current.location.search).toBe('?app=1&smeta=1')
  })
  it('the 3D tab closes the smeta open over the studio', () => {
    const { result } = setup('/studio/r1/ichkarida?app=1&smeta=1')
    act(() => result.current.nav!.goPrev())
    expect(result.current.location.pathname).toBe('/studio/r1/ichkarida')
    expect(result.current.location.search).toBe('?app=1')
  })
  it('comes back to the 3D with no stage in the link, so it opens on the finished room', () => {
    const { result } = setup('/smeta/r1?phase=quvurlar&app=1&lang=uz')
    act(() => result.current.nav!.goPrev())
    expect(result.current.location.pathname).toBe('/studio/r1/ichkarida')
    expect(new URLSearchParams(result.current.location.search).has('phase')).toBe(false)
    expect(result.current.location.search).toBe('?app=1&lang=uz')
  })
})
