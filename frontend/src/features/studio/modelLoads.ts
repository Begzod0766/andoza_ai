import { create } from 'zustand'

type Retry = () => void
type Pending = ReadonlyMap<symbol, Retry | undefined>

// Mounted stand-ins are a more useful count than Three's file progress.
// A GLB can trigger several dependent requests after its own bytes arrive.
export const useModelLoads = create<{ items: Pending }>(() => ({ items: new Map() }))

export function trackModel(retry?: Retry) {
  const token = Symbol()
  useModelLoads.setState(({ items }) => ({ items: new Map(items).set(token, retry) }))
  return () => {
    useModelLoads.setState(({ items }) => {
      const next = new Map(items)
      next.delete(token)
      return { items: next }
    })
  }
}
