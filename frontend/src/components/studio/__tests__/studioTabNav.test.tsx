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
  it("goes to the smeta without the wizard's ?phase=, keeping the app's flags", () => {
    const { result } = setup('/studio/r1/ichkarida?phase=quvurlar&app=1')
    act(() => result.current.nav!.goNext())
    expect(result.current.location.pathname).toBe('/smeta/r1')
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
