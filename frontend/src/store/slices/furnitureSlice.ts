import type { StateCreator } from 'zustand'
import type { CatalogFurniture } from '@/lib/api'
import type { FurnitureCategory, FurniturePlacement } from '@/lib/furnitureCatalog'
import type { PlacedFurniture, UserFurnitureEntry } from '../types'
import type { RoomStore } from '../roomStoreTypes'
import { withFixturePoints } from '@/lib/plumbingPoints'
import { track } from '@/lib/track'

export interface FurnitureSlice {
  furniture: PlacedFurniture[]
  userFurniture: UserFurnitureEntry[]
  /** Do'kon-managed 3D models from the admin catalog (GET /furniture) — fetched
   *  by the studio page and stored here (not persisted) so every placement
   *  path can price/label a placed shop model the same way it already does
   *  for a user's own uploaded model, via placeFurniture's enrichment below. */
  catalogFurniture: CatalogFurniture[]

  placeFurniture(item: PlacedFurniture): void
  /** `hang` moves a hung piece along or up its wall (or onto another one); without it a hung piece
   *  keeps its wall and height. */
  moveFurniture(id: string, x: number, y: number, rotation: number, hang?: { wallId: string; elevationMm: number }): void
  resizeFurniture(id: string, scaleOverride: number): void
  removeFurniture(id: string): void
  /** Removes several items in one `set` (one undo step); unknown ids are ignored. */
  removeFurnitureMany(ids: readonly string[]): void
  setFurnitureColors(id: string, overrides: Record<string, string>): void
  hideFurniturePart(id: string, partKey: string): void
  addUserFurniture(entry: UserFurnitureEntry): void
  removeUserFurniture(id: string): void
  setUserFurniturePath(id: string, path: string): void
  setUserFurnitureServer(id: string, serverId: string, remoteUrl: string): void
  setUserFurnitureCategory(id: string, category: FurnitureCategory): void
  setUserFurniturePlacement(id: string, placement: FurniturePlacement): void
  setUserFurniturePrice(id: string, priceUzs: number): void
  setCatalogFurniture(items: CatalogFurniture[]): void
}

export const createFurnitureSlice: StateCreator<
  RoomStore,
  [],
  [],
  FurnitureSlice
> = (set) => ({
  furniture: [],
  userFurniture: [],
  catalogFurniture: [],

  placeFurniture(item) {
    set((state) => {
      // A user-uploaded model has no shared catalog slug to price by later —
      // snapshot its name/price onto the placed instance now, at the one
      // point every placement path (drag-in, AI builder, add-object sheet)
      // funnels through, so callers don't each need to know about pricing.
      // A do'kon (shop) catalog model DOES have a shared id, but the backend
      // smeta engine has no DB access to that catalog either — it only reads
      // the room's own saved state — so the same per-instance snapshot is the
      // only way its real price/name reach the estimate.
      const userEntry = state.userFurniture.find((f) => f.id === item.furniture_id)
      const catalogEntry = state.catalogFurniture.find((f) => f.id === item.furniture_id)
      const priceSource = userEntry?.priceUzs ?? catalogEntry?.price_uzs ?? undefined
      const nameSource = userEntry?.name ?? catalogEntry?.name_uz
      const enriched = (userEntry || catalogEntry)
        ? {
            ...item,
            name: item.name ?? nameSource,
            unitPriceUzs: item.unitPriceUzs ?? priceSource,
          }
        : item
      const furniture = [...state.furniture, enriched]
      // Only the kind of source, never the model's id or name.
      track('item_placed', { source: userEntry ? 'user' : catalogEntry ? 'catalog' : 'other' })
      return { isDirty: true, furniture, plumbing: withFixturePoints(state.plumbing, furniture, state.catalogFurniture, state.geometry) }
    })
  },

  moveFurniture(id, x, y, rotation, hang) {
    set((state) => {
      const furniture = state.furniture.map((f) => (f.id === id ? { ...f, x, y, rotation, ...hang } : f))
      return { isDirty: true, furniture, plumbing: withFixturePoints(state.plumbing, furniture, state.catalogFurniture, state.geometry) }
    })
  },

  resizeFurniture(id, scaleOverride) {
    set((state) => {
      const furniture = state.furniture.map((f) => (f.id === id ? { ...f, scaleOverride } : f))
      return { isDirty: true, furniture, plumbing: withFixturePoints(state.plumbing, furniture, state.catalogFurniture, state.geometry) }
    })
  },

  removeFurniture(id) {
    set((state) => {
      const furniture = state.furniture.filter((f) => f.id !== id)
      if (furniture.length !== state.furniture.length) track('item_removed')
      return { isDirty: true, furniture, plumbing: withFixturePoints(state.plumbing, furniture, state.catalogFurniture, state.geometry) }
    })
  },

  removeFurnitureMany(ids) {
    set((state) => {
      const drop = new Set(ids)
      const furniture = state.furniture.filter((f) => !drop.has(f.id))
      if (furniture.length === state.furniture.length) return state
      track('item_removed', { count: state.furniture.length - furniture.length })
      return { isDirty: true, furniture, plumbing: withFixturePoints(state.plumbing, furniture, state.catalogFurniture, state.geometry) }
    })
  },

  setFurnitureColors(id, overrides) {
    set((state) => ({
      isDirty: true,
      furniture: state.furniture.map((f) =>
        f.id === id ? { ...f, colorOverrides: overrides } : f,
      ),
    }))
  },

  hideFurniturePart(id, partKey) {
    set((state) => ({
      isDirty: true,
      furniture: state.furniture.map((f) =>
        f.id === id && !(f.hiddenParts ?? []).includes(partKey)
          ? { ...f, hiddenParts: [...(f.hiddenParts ?? []), partKey] }
          : f,
      ),
    }))
  },

  addUserFurniture(entry) {
    set((state) => ({ userFurniture: [...state.userFurniture, entry] }))
  },

  removeUserFurniture(id) {
    // Placed copies must go with the model. Left behind, they reference an
    // entry that no longer exists and the scene can only guess what to draw.
    set((state) => {
      const placed = state.furniture.filter((f) => f.furniture_id === id)
      if (placed.length === 0) {
        return { userFurniture: state.userFurniture.filter((f) => f.id !== id) }
      }
      const furniture = state.furniture.filter((f) => f.furniture_id !== id)
      return {
        userFurniture: state.userFurniture.filter((f) => f.id !== id),
        furniture,
        plumbing: withFixturePoints(state.plumbing, furniture, state.catalogFurniture, state.geometry),
        isDirty: true,
      }
    })
  },

  setUserFurniturePath(id, path) {
    set((state) => ({
      userFurniture: state.userFurniture.map((f) => f.id === id ? { ...f, modelPath: path } : f),
    }))
  },

  setUserFurnitureServer(id, serverId, remoteUrl) {
    set((state) => ({
      userFurniture: state.userFurniture.map((f) => f.id === id ? { ...f, serverId, remoteUrl } : f),
    }))
  },

  setUserFurnitureCategory(id, category) {
    set((state) => ({
      userFurniture: state.userFurniture.map((f) => f.id === id ? { ...f, category } : f),
    }))
  },

  setUserFurniturePlacement(id, placement) {
    set((state) => ({
      userFurniture: state.userFurniture.map((f) => f.id === id ? { ...f, placement } : f),
    }))
  },

  setUserFurniturePrice(id, priceUzs) {
    set((state) => ({
      userFurniture: state.userFurniture.map((f) => f.id === id ? { ...f, priceUzs } : f),
    }))
  },

  setCatalogFurniture(items) {
    set({ catalogFurniture: items })
  },
})
