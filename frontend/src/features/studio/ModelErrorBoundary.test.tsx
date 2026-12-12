import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ModelErrorBoundary } from './ModelErrorBoundary'

function Model({ url }: { url: string }) {
  if (url.includes('missing')) throw new Error(`Could not load ${url}: 404`)
  return <p>model {url}</p>
}

describe('ModelErrorBoundary', () => {
  it('draws the piece\'s box when its model will not load, and the rest stays', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    render(
      <>
        <ModelErrorBoundary resetKey="/media/missing.glb" fallback={<p>box</p>}><Model url="/media/missing.glb" /></ModelErrorBoundary>
        <ModelErrorBoundary resetKey="/media/sofa.glb" fallback={<p>box</p>}><Model url="/media/sofa.glb" /></ModelErrorBoundary>
      </>,
    )
    expect(screen.getByText('box')).toBeInTheDocument()
    expect(screen.getByText('model /media/sofa.glb')).toBeInTheDocument()
  })

  it('tries again once the piece has another model', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { rerender } = render(
      <ModelErrorBoundary resetKey="/media/missing.glb" fallback={<p>box</p>}><Model url="/media/missing.glb" /></ModelErrorBoundary>,
    )
    expect(screen.getByText('box')).toBeInTheDocument()
    rerender(<ModelErrorBoundary resetKey="/media/lamp.glb" fallback={<p>box</p>}><Model url="/media/lamp.glb" /></ModelErrorBoundary>)
    expect(screen.getByText('model /media/lamp.glb')).toBeInTheDocument()
  })
})
