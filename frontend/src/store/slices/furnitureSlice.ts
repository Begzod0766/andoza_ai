import type { StateCreator } from 'zustand'
import type { CatalogFurniture } from '@/lib/api'
import type { FurnitureCategory, FurniturePlacement } from '@/lib/furnitureCatalog'
import type { PlacedFurniture, ScanBox, UserFurnitureEntry, Washer } from '../types'
import type { RoomStore } from '../roomStoreTypes'
import { roomFixturePoints } from '@/lib/plumbingPoints'
import { track } from '@/lib/track'
import { removeEntries } from '@/lib/ownedItems'
import { isMadeId } from '@/lib/madePiece'
import { shownFurniture } from '@/lib/shownFurniture'
import { followTables, onFloor } from '@/lib/tabletop'
import { edited } from '@/lib/userShelf'
import { nanoid } from 'nanoid'

export interface FurnitureSlice {
  furniture: PlacedFurniture[]
  userFurniture: UserFurnitureEntry[]
  /** Made pieces (/mebel) that have nothing to show now: on no shelf, though rooms may still hold copies. */
  emptyMade: string[]
  emptyVersions?: Record<string, number>
  /** Whose shelf this is. Null on one saved before this was written down, and right after `resetRoom()`. */
  shelfOwner: string | null
  /** Do'kon-managed 3D models from the admin catalog (GET /furniture) — fetched
   *  by the studio page and stored here (not persisted) so every placement
   *  path can price/label a placed shop model the same way it already does
   *  for a user's own uploaded model, via placeFurniture's enrichment below. */
  catalogFurniture: CatalogFurniture[]

  offsetTabletop(id: string, dx: number, dy: number): void
  setTabletop(id: string, table?: { id: string; heightMm: number }): void
  placeFurniture(item: PlacedFurniture): void
  /** `hang` moves a hung piece along or up its wall (or onto another one); without it a hung piece
   *  keeps its wall and height. */
  moveFurniture(id: string, x: number, y: number, rotation: number, hang?: { wallId: string; elevationMm: number }): void
  resizeFurniture(id: string, scaleOverride: number): void
  removeFurniture(id: string): void
  /** An owned piece (from the scan) stays or is taken out; Qoladi also drops a replacement standing in
   *  its place. One undo step. */
  setOwnedFurnitureChoice(id: string, choice: 'stays' | 'removed'): void
  /** Stands catalog piece `furnitureId` where the owned piece is and marks it replaced; returns the new id. */
  replaceOwnedFurniture(id: string, furnitureId: string): string
  /** Adds the owned pieces and washers built from a scan: one `set`, one undo step. An index already
   *  imported (same `scanIndex`) is skipped. */
  /** `boxes`: scanned pieces kept as plain boxes (designState.scanBoxes). */
  importScanItems(entries: { furniture: PlacedFurniture[]; washers: Washer[]; boxes?: ScanBox[] }): void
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
  /** The shelf as the server's list leaves it (lib/userShelf). Not an edit of the room: no undo step, nothing to save. */
  setShelf(next: { userFurniture: UserFurnitureEntry[]; emptyMade: string[]; emptyVersions?: Record<string, number>; shelfOwner: string }): void
}

const sameItems = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** The placed item with its name/price snapshot when it is a user or shop model. */
function enrichPlaced(state: RoomStore, item: PlacedFurniture): PlacedFurniture {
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
  return enriched
}

export const createFurnitureSlice: StateCreator<
  RoomStore,
  [],
  [],
  FurnitureSlice
> = (set, get) => ({
  furniture: [],
  userFurniture: [],
  emptyMade: [],
  shelfOwner: null,
  catalogFurniture: [],

  placeFurniture(item) {
    set((state) => {
      const enriched = enrichPlaced(state, item)
      const furniture = [...state.furniture, enriched]
      // Only the kind of source, never the model's id or name.
      const userEntry = state.userFurniture.find((f) => f.id === item.furniture_id)
      const catalogEntry = state.catalogFurniture.find((f) => f.id === item.furniture_id)
      track('item_placed', { source: userEntry ? 'user' : catalogEntry ? 'catalog' : 'other' })
      return { isDirty: true, furniture: followTables(furniture), plumbing: roomFixturePoints(state, furniture) }
    })
  },

  setOwnedFurnitureChoice(id, choice) {
    set((state) => {
      const item = state.furniture.find((f) => f.id === id)
      if (!item || !item.owned) return state
      if (choice === 'stays' && !item.removed && !item.replacedBy) return state
      const drop = item.replacedBy
      const furniture = state.furniture
        .filter((f) => f.id !== drop)
        .map((f) => {
          if (f.id !== id) return f
          const { replacedBy: _r, removed: _x, ...rest } = f
          return choice === 'removed' ? { ...rest, removed: true as const } : rest
        })
      return { isDirty: true, furniture: followTables(furniture), plumbing: roomFixturePoints(state, furniture) }
    })
  },

  importScanItems(entries) {
    set((state) => {
      const have = new Set<number>()
      for (const f of state.furniture) if (f.scanIndex !== undefined) have.add(f.scanIndex)
      for (const w of state.washers) if (w.scanIndex !== undefined) have.add(w.scanIndex)
      for (const b of state.designState.scanBoxes ?? []) have.add(b.scanIndex)
      const newF = entries.furniture.filter((f) => f.scanIndex === undefined || !have.has(f.scanIndex)).map((f) => enrichPlaced(state, f))
      const newW = entries.washers.filter((w) => w.scanIndex === undefined || !have.has(w.scanIndex))
      const newB = (entries.boxes ?? []).filter((b) => !have.has(b.scanIndex))
      if (!newF.length && !newW.length && !newB.length) return state
      const furniture = [...state.furniture, ...newF]
      return {
        isDirty: true, furniture, washers: [...state.washers, ...newW],
        ...(newB.length ? { designState: { ...state.designState, scanBoxes: [...(state.designState.scanBoxes ?? []), ...newB] } } : {}),
        plumbing: roomFixturePoints(state, furniture),
      }
    })
  },

  replaceOwnedFurniture(id, furnitureId) {
    const newId = nanoid()
    let done = false
    set((state) => {
      const old = state.furniture.find((f) => f.id === id)
      if (!old || !old.owned) return state
      done = true
      const userEntry = state.userFurniture.find((f) => f.id === furnitureId)
      const catalogEntry = state.catalogFurniture.find((f) => f.id === furnitureId)
      track('item_placed', { source: userEntry ? 'user' : catalogEntry ? 'catalog' : 'other' })
      const placed = enrichPlaced(state, {
        id: newId, furniture_id: furnitureId, x: old.x, y: old.y, rotation: old.rotation,
        ...(old.wallId !== undefined ? { wallId: old.wallId } : {}),
        ...(old.elevationMm !== undefined ? { elevationMm: old.elevationMm } : {}),
        ...(old.onCeiling ? { onCeiling: old.onCeiling } : {}),
      })
      const furniture = state.furniture
        .filter((f) => f.id !== old.replacedBy)
        .map((f) => {
          if (f.id !== id) return f
          const { removed: _x, ...rest } = f
          return { ...rest, replacedBy: newId }
        })
      furniture.push(placed)
      return { isDirty: true, furniture: followTables(furniture), plumbing: roomFixturePoints(state, furniture) }
    })
    return done ? newId : ''
  },

  offsetTabletop(id, dx, dy) {
    set(state => ({
      isDirty: true,
      furniture: followTables(state.furniture.map(f => f.id === id && f.tabletop
        ? { ...f, tabletop: { ...f.tabletop, dx, dy } } : f)),
    }))
  },

  setTabletop(id, table) {
    set(state => {
      // Off an empty made piece it is still linked to, it is shown on the floor: that is where it comes back to.
      const shown = shownFurniture(state).find(f => f.id === id)
      const furniture = state.furniture.map(f => {
        if (f.id !== id) return f
        if (!table) return onFloor(f)
        const { x, y, rotation } = shown ?? f
        return { ...f, tabletop: { id: table.id, x, y, rotation }, elevationMm: table.heightMm }
      })
      return { isDirty: true, furniture: followTables(furniture) }
    })
  },

  moveFurniture(id, x, y, rotation, hang) {
    set((state) => {
      const furniture = state.furniture.map((f) => (f.id === id ? { ...onFloor(f), x, y, rotation, ...hang } : f))
      return { isDirty: true, furniture: followTables(furniture), plumbing: roomFixturePoints(state, furniture) }
    })
  },

  resizeFurniture(id, scaleOverride) {
    set((state) => {
      // One made on /mebel is as big as it was made (lib/madePlaced).
      if (isMadeId(state, state.furniture.find((f) => f.id === id)?.furniture_id ?? '')) return state
      const furniture = state.furniture.map((f) => (f.id === id ? { ...onFloor(f), scaleOverride } : f.tabletop?.id === id ? onFloor(f) : f))
      return { isDirty: true, furniture: followTables(furniture), plumbing: roomFixturePoints(state, furniture) }
    })
  },

  removeFurniture(id) {
    set((state) => {
      const furniture = removeEntries(state.furniture, [id])
      if (furniture === state.furniture) return state
      track('item_removed')
      return { isDirty: true, furniture: followTables(furniture), plumbing: roomFixturePoints(state, furniture) }
    })
  },

  removeFurnitureMany(ids) {
    set((state) => {
      const furniture = removeEntries(state.furniture, ids)
      if (furniture === state.furniture) return state
      track('item_removed', { count: ids.length })
      return { isDirty: true, furniture: followTables(furniture), plumbing: roomFixturePoints(state, furniture) }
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
      const furniture = followTables(state.furniture.filter((f) => f.furniture_id !== id))
      return {
        userFurniture: state.userFurniture.filter((f) => f.id !== id),
        furniture,
        plumbing: roomFixturePoints(state, furniture),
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
      userFurniture: state.userFurniture.map((f) => f.id === id ? edited(f, { category }) : f),
    }))
  },

  setUserFurniturePlacement(id, placement) {
    set((state) => ({
      userFurniture: state.userFurniture.map((f) => f.id === id ? edited(f, { placement }) : f),
    }))
  },

  setUserFurniturePrice(id, priceUzs) {
    set((state) => ({
      userFurniture: state.userFurniture.map((f) => f.id === id ? edited(f, { priceUzs }) : f),
    }))
  },

  setCatalogFurniture(items) {
    set({ catalogFurniture: items })
  },

  setShelf({ userFurniture, emptyMade, emptyVersions, shelfOwner }) {
    // Nothing differs on most returns to the page, and then there is no set() at all: each one ends in
    // a write to localStorage, changed or not, over what another tab has kept there since.
    const now = get()
    if (now.shelfOwner === shelfOwner && sameItems(now.userFurniture, userFurniture) && sameItems(now.emptyMade, emptyMade)
      && JSON.stringify(now.emptyVersions) === JSON.stringify(emptyVersions)) return
    set({ userFurniture, emptyMade, emptyVersions, shelfOwner })
  },
})
