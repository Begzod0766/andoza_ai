/**
 * Phone QA 2026-12, K8: ⋮ → O'lcham → «+ Deraza» → Panorama still added a 0.9 x 1.2 m window 0.8 m up.
 * Picking a panorama now fills in its own size for the wall; picking another style puts the usual back.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import NewWindowSheet from './NewWindowSheet'

describe('NewWindowSheet: a panorama window brings its size', () => {
  it('Panorama → floor to near the ceiling and 2.4 m wide on a 4 m wall', () => {
    const onConfirm = vi.fn()
    render(<NewWindowSheet isOpen onClose={() => {}} onConfirm={onConfirm} wallHeightMm={2700} wallLengthMm={4000} />)
    fireEvent.click(screen.getByTitle('Panorama'))
    fireEvent.click(screen.getByText("+ Deraza qo'shish"))
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ styleId: 'panorama', width: 2400, height: 2450, sill_height: 100 }))
  })

  it('back to another style: the usual 0.9 x 1.2 m, 0.8 m up', () => {
    const onConfirm = vi.fn()
    render(<NewWindowSheet isOpen onClose={() => {}} onConfirm={onConfirm} wallHeightMm={2700} wallLengthMm={4000} />)
    fireEvent.click(screen.getByTitle('Panorama'))
    fireEvent.click(screen.getByTitle('Ikki tavaqa'))
    fireEvent.click(screen.getByText("+ Deraza qo'shish"))
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ width: 900, height: 1200, sill_height: 800 }))
  })
})
