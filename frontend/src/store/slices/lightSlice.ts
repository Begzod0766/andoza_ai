import type { StateCreator } from 'zustand'
import type { PlacedLight } from '../types'
import type { RoomStore } from '../roomStoreTypes'

export interface LightSlice {
  lights: PlacedLight[]

  addLight(l: PlacedLight): void
  updateLight(id: string, patch: Partial<Omit<PlacedLight, 'id'>>): void
  moveLight(id: string, xMm: number, zMm: number): void
  removeLight(id: string): void
  setLightsOff(off: boolean): void
  clearLights(): void
  /** The scan's lights (lib/scanLights) in place of the ones it placed before; the user's own stay. */
  setScanLights(lights: PlacedLight[]): void
}

export const createLightSlice: StateCreator<
  RoomStore,
  [],
  [],
  LightSlice
> = (set) => ({
  lights: [],

  addLight(l) {
    set((state) => ({ lights: [...state.lights, l], isDirty: true }))
  },

  updateLight(id, patch) {
    set((state) => ({
      lights: state.lights.map((l) => l.id === id ? { ...l, ...patch } : l),
      isDirty: true,
    }))
  },

  moveLight(id, xMm, zMm) {
    set((state) => ({
      lights: state.lights.map((l) => l.id === id ? { ...l, xMm, zMm } : l),
      isDirty: true,
    }))
  },

  removeLight(id) {
    set((state) => ({ lights: state.lights.filter((l) => l.id !== id), isDirty: true }))
  },

  setLightsOff(off) {
    set(state => ({ lights: state.lights.map(l => ({ ...l, off })), isDirty: true }))
  },

  clearLights() {
    set({ lights: [], isDirty: true })
  },

  setScanLights(lights) {
    set((state) => ({ lights: [...state.lights.filter((l) => !l.fromScan), ...lights], isDirty: true }))
  },
})
