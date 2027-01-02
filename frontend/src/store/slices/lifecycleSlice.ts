import type { StateCreator } from 'zustand'
import { isRoomType } from '@/lib/roomType'
import { defaultRoomName } from '@/lib/defaultNames'
import { saneRails } from '@/lib/towelRail'
import { saneWashers } from '@/lib/washer'
import { saneRiser } from '@/lib/plumbingRuns'
import { apiGeometryToStoreGeometry, randomElementId } from '@/lib/apiRoomGeometry'
import type {
  AppliedSurfaces,
  DesignState,
  PlacedElectrical,
  PlumbingPoint,
  PlacedFurniture,
  PlacedLight,
  RoomGeometry,
  RoomPayload,
  UserFurnitureEntry,
} from '../types'
import { defaultGeometry } from '../utils/geometryHelpers'
import { DEFAULT_DESIGN_STATE, repairDesignState } from '../utils/designStateHelpers'
import type { RoomStore } from '../roomStoreTypes'
// Value import from the composed store — safe because it is only referenced
// inside action bodies below (loadRoom/loadDraftState), never at module
// evaluation time, so the circular import resolves fine: by the time a user
// actually triggers these actions, roomStore.ts has finished initializing
// and `useRoomStore` is a real, fully-formed hook.
import { useRoomStore } from '../roomStore'

export interface LifecycleSlice {
  loadRoom(room: RoomPayload): void
  loadDraftState(state: Record<string, unknown>): void
  resetRoom(): void
}

export const createLifecycleSlice: StateCreator<
  RoomStore,
  [],
  [],
  LifecycleSlice
> = (set) => ({
  loadRoom(room) {
    // API geometry is in metres with 0–1 CENTRE fractions; the store uses mm
    // measured to the opening's left edge (see apiPositionToStoreMm).
    // Sets only identity + authoritative geometry — design state, furniture and
    // lights are per-room data restored separately from the room's state blob.
    // The conversion itself lives in lib/apiRoomGeometry so the OTHER rooms of
    // the apartment can be built from the same code — see that module's header
    // for why having it only here is what let the sibling-room renderer drift
    // into a flat coloured slab. `null` means "no walls to convert", and the
    // room the user is standing in must always have something to edit.
    const geometry: RoomGeometry =
      apiGeometryToStoreGeometry(room.geometry, randomElementId) ?? defaultGeometry()
    set({
      roomId: room.id ?? null,
      apartmentId: room.apartment_id ?? null,
      name: room.name ?? defaultRoomName(),
      roomType: isRoomType(room.room_type) ? room.room_type : null,
      ceilingHeight: Math.round((room.ceiling_h ?? 2.7) * 1000),
      geometry,
      surfaces: (room.surfaces ?? {}) as AppliedSurfaces,
      isDirty: false,
    })
    // This is the room's starting point, not an edit — without clearing,
    // a user's very first Ctrl+Z would "undo" past it into whatever
    // in-memory default state happened to precede this load (an empty
    // room, or worse, a previous room's leftover history).
    useRoomStore.temporal.getState().clear()
  },

  loadDraftState(state) {
    const s = state as {
      ceilingHeight?: number
      geometry?: RoomGeometry
      wizardStep?: number
      designState?: DesignState
      name?: string
      roomId?: string
      roomType?: string | null
      furniture?: PlacedFurniture[]
      electricals?: PlacedElectrical[]
      plumbing?: PlumbingPoint[]
      towelRails?: unknown
      washers?: unknown
      plumbingRiser?: unknown
      lights?: PlacedLight[]
      userFurniture?: UserFurnitureEntry[]
      layoutPos?: { x: number; z: number }
    }
    // Clear wall elements to prevent cross-room contamination from localStorage
    const cleanGeometry = (s.geometry ? {
      ...s.geometry,
      walls: s.geometry.walls.map(w => ({ ...w, elements: [] })),
    } : defaultGeometry());
    set((state) => ({
      ceilingHeight: s.ceilingHeight ?? 2700,
      geometry: cleanGeometry,
      wizardStep: s.wizardStep ?? 0,
      // Rooms saved before floorConfigured existed have a real, user-visible
      // floor already — default the backfill to true so they don't suddenly
      // go neutral. A genuinely new room has no designState at all yet, so it
      // falls through to DEFAULT_DESIGN_STATE's explicit floorConfigured: false.
      designState: s.designState
        ? repairDesignState({ floorConfigured: true, ...s.designState })
        : DEFAULT_DESIGN_STATE,
      name: s.name ?? defaultRoomName(),
      roomId: s.roomId ?? null,
      roomType: isRoomType(s.roomType) ? s.roomType : null,
      furniture: s.furniture ?? [],
      electricals: s.electricals ?? [],
      plumbing: s.plumbing ?? [],
      towelRails: saneRails(s.towelRails),
      washers: saneWashers(s.washers),
      plumbingRiser: saneRiser(s.plumbingRiser),
      lights: s.lights ?? [],
      // The user's own models are theirs, not this room's: only a shelf that is given replaces them.
      userFurniture: s.userFurniture ?? state.userFurniture,
      layoutPos: s.layoutPos ?? null,
      isDirty: false,
    }))
    // Same reasoning as loadRoom above — a bulk restore is the starting
    // point for this session, not a step the user should be able to
    // undo away from.
    useRoomStore.temporal.getState().clear()
  },

  resetRoom() {
    set({
      draftId: null,
      roomId: null,
      apartmentId: null,
      roomType: null,
      name: defaultRoomName(),
      ceilingHeight: 2700,
      geometry: defaultGeometry(),
      surfaces: {},
      furniture: [],
      electricals: [],
      plumbing: [],
      towelRails: [],
      washers: [],
      plumbingRiser: null,
      plumbingPrices: null,
      lights: [],
      userFurniture: [],
      emptyMade: [],
      emptyVersions: undefined,
      shelfOwner: null,
      isDirty: false,
      wizardStep: 0,
      designState: DEFAULT_DESIGN_STATE,
      layoutPos: null,
      // Not viewStage: the 3D page sets it per room (and back to 'full' when it closes). Reset here,
      // a room's server copy loading put a linked ?phase= view back to the finished room ~1.2 s after
      // its first frame (mobile measure 2026-12-10 #3).
    })
  },
})
