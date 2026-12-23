/**
 * The API's room geometry, in the units the store and every renderer speak.
 *
 * This conversion used to live inline inside `roomStore`'s `loadRoom`, which
 * made it reachable by exactly one caller: the room the user has open. That is
 * the root cause of the sibling-room drift this module was extracted for. The
 * other rooms of an apartment arrive from `GET /apartments/{id}/rooms` in the
 * same API shape, and drawing them needed the same conversion — so the sibling
 * layer grew its own flat-slab stand-in instead, and that stand-in then fell
 * further behind the real shell with every feature added to the real one (no
 * ceiling, no trims, no openings, no ceiling design). One shared converter
 * means a sibling room cannot disagree with the room it becomes when you open
 * it, because both are built from the same numbers by the same code.
 *
 * Units are the project's standing trap and this is the boundary where they
 * change, so they are spelled out:
 *
 *  - API: METRES. An opening's `position` is its CENTRE as a 0..1 fraction of
 *    its wall's length.
 *  - Store: MILLIMETRES. An opening's `position` is its LEFT EDGE, measured
 *    from the wall's position-0 end.
 *
 * Every local is therefore named `…M` or `…Mm`, and the fraction is turned
 * into millimetres by `apiPositionToStoreMm` rather than by hand here.
 */
import { nanoid } from 'nanoid'
import { apiFloorToStore, storeFloorToApi } from '@/lib/floorPolygon'
import { apiPositionToStoreMm, wallElementsToApiPositions } from '@/lib/wallPositions'
import type { RoomGeometry, RoomPayloadGeometry, WallElement } from '@/store/types'
import type { RoomGeometryData } from '@/lib/api/rooms'
import {
  apiHingeToStore,
  isDoorKind,
  isDoorSwing,
  storeHingeToApi,
  wallStartIsLeft,
} from '@/lib/doorKinds'

/**
 * How an element's id is minted.
 *
 * The API sends no per-element id, but selection, dragging and removal are all
 * keyed on one, so the store has always minted them. `nanoid` is right for the
 * room being edited: its elements are about to be mutated, and a fresh
 * identity per load is exactly what the editor wants.
 *
 * It is wrong for a sibling room, for two separate reasons, which is why this
 * is a parameter rather than a hardcoded call:
 *
 *  - a sibling's conversion is memoized and re-run whenever its inputs change,
 *    and random ids would give React a brand-new key for every opening on each
 *    re-run, tearing down and rebuilding its frame, leaf and glass;
 *  - the live opening-drag channel (`liveOpeningDrag` in WallComponents) is a
 *    single module-level ref matched on `wallId` + `elId`, and every ABCD room
 *    in the flat has a wall called "A". Only the element id distinguishes them,
 *    so a sibling's ids must be unique across rooms or dragging the active
 *    room's door would move the neighbour's too.
 */
export type MintElementId = (wallId: string, index: number) => string

/** Random ids, as the editor has always had. */
export const randomElementId: MintElementId = () => nanoid()

/**
 * Room-scoped, stable ids — what every read-only room in the flat wants. See
 * `MintElementId` for the two bugs this avoids.
 */
export function roomScopedElementId(roomId: string): MintElementId {
  return (wallId, index) => `${roomId}:${wallId}:${index}`
}

/**
 * Each wall's length as its outline edge `vertices[i] → vertices[i + 1]`
 * (millimetres), or `null` when the lengths are the truth: no outline, a wall
 * count that does not pair with it, or a legacy A/B/C/D rectangle (drawn from
 * its lengths; its vertices are generated from them). Mirrors the server's
 * `sync_wall_lengths_to_vertices`.
 */
export function polygonEdgeLengthsMm(
  wallIds: readonly string[],
  vertices: readonly (readonly [number, number])[] | undefined,
): number[] | null {
  if (!vertices || vertices.length < 3 || vertices.length !== wallIds.length) return null
  if (wallIds.length === 4 && ['A', 'B', 'C', 'D'].every((id, i) => wallIds[i] === id)) return null
  return vertices.map(([x1, z1], i) => {
    const [x2, z2] = vertices[(i + 1) % vertices.length]
    return Math.round(Math.hypot(x2 - x1, z2 - z1))
  })
}

/**
 * API geometry → store geometry, or `null` when there is nothing to convert.
 *
 * `null` rather than a default room on purpose: the two callers want different
 * answers for "this room has no walls". `loadRoom` substitutes
 * `defaultGeometry()`, because the user is standing in that room and must be
 * given something to edit; the sibling layer skips the room entirely, because
 * inventing a 4x3 box in the middle of someone's flat is worse than leaving a
 * gap where the unconfigured room is.
 */
export function apiGeometryToStoreGeometry(
  api: RoomPayloadGeometry | null | undefined,
  mintId: MintElementId = randomElementId,
): RoomGeometry | null {
  if (!api?.walls?.length) return null
  const vertices = api.vertices?.map(([xM, zM]) => [
    Math.round(xM * 1000),
    Math.round(zM * 1000),
  ]) as [number, number][] | undefined
  // A polygon room is drawn from its outline, so each wall's length is its
  // edge. The stored number can disagree: the mobile app clamps every wall to
  // at least 0.51 m, so a 0.25 m jog arrived as 0.51 m (prod room 9fda9652,
  // 2026-12-10). The server now rewrites lengths from the vertices on save
  // (RoomGeometry._normalize_polygon); this keeps rooms saved before that
  // agreeing with themselves — the openings on that wall are placed against
  // the length the shell draws.
  const edgeMm = polygonEdgeLengthsMm(api.walls.map((w) => w.id), vertices)
  return {
    walls: api.walls.map((w, wi) => {
      // `hinge` arrives as start/end along this wall's position axis; the
      // store says left/right as seen from inside, which depends on how the
      // wall's frame is turned (and so on the outline's winding).
      const startIsLeft = wallStartIsLeft({ walls: api.walls, vertices }, w.id)
      const lengthMm = edgeMm?.[wi] ?? Math.round(w.length * 1000)
      return {
        id: w.id,
        length: lengthMm,
        elements: (w.elements ?? []).map((e, i) => {
          const widthMm = Math.round(e.width * 1000)
          return {
            id: mintId(w.id, i),
            type: e.type as WallElement['type'],
            width: widthMm,
            height: Math.round(e.height * 1000),
            sill_height: Math.round((e.sill_height ?? 0) * 1000),
            // Centre fraction → left-edge mm. This is the one place the API's
            // convention is translated on the way in.
            position: apiPositionToStoreMm(e.position ?? 0.5, lengthMm, widthMm),
            // A saved element is a real placement, never a placeholder.
            // Without this, the legacy `position <= 0` fallback in
            // `resolveElementPositions` would re-centre any opening whose
            // centre sits within half its width of the start corner — exactly
            // where the conversion above legitimately puts a corner door, at a
            // negative left edge.
            positionAuto: false,
            ...(e.style_id ? { styleId: e.style_id } : {}),
            ...(e.sashes === 1 || e.sashes === 2 ? { sashes: e.sashes as 1 | 2 } : {}),
            ...(e.open_angle != null ? { openAngle: e.open_angle } : {}),
            ...(isDoorKind(e.door_kind) ? { doorKind: e.door_kind } : {}),
            ...(e.hinge === 'start' || e.hinge === 'end'
              ? { hinge: apiHingeToStore(e.hinge, startIsLeft) }
              : {}),
            ...(isDoorSwing(e.swing) ? { swing: e.swing } : {}),
            ...(e.shop_material_id ? { shopMaterialId: e.shop_material_id } : {}),
            ...(e.shop_photo_url ? { shopPhotoUrl: e.shop_photo_url } : {}),
          }
        }),
      }
    }),
    vertices,
    ...((): Pick<RoomGeometry, 'floorPolygon'> => {
      const floorPolygon = apiFloorToStore(api.floor_polygon, vertices)
      return floorPolygon ? { floorPolygon } : {}
    })(),
  }
}

/**
 * Store geometry → the API's: lengths in metres, openings as centre
 * fractions (auto placeholders resolved first, so what is saved is what was
 * drawn), the window style and sashes kept, a door's kind, hinge and swing
 * kept, and a polygon's outline in
 * metres. The one conversion on the way out — the studio's save and saving a
 * neighbouring room the user resized in place both go through it.
 */
export function storeGeometryToApiGeometry(geometry: RoomGeometry): RoomGeometryData {
  return {
    walls: geometry.walls.map((w) => {
      const positions = wallElementsToApiPositions(w.elements, w.length)
      const startIsLeft = wallStartIsLeft(geometry, w.id)
      return {
        id: w.id,
        length: w.length / 1000,
        elements: w.elements.map((e, i) => ({
          type: e.type,
          width: e.width / 1000,
          height: e.height / 1000,
          sill_height: (e.sill_height ?? 0) / 1000,
          position: positions[i],
          style_id: e.styleId ?? null,
          sashes: e.sashes ?? null,
          // Door details, sent only when the door has them: a window, or a
          // door drawn before they existed, keeps the old body exactly.
          ...(e.type === 'eshik' && !e.bare && e.openAngle != null ? { open_angle: e.openAngle } : {}),
          ...(e.doorKind ? { door_kind: e.doorKind } : {}),
          ...(e.hinge && e.type !== 'deraza' ? { hinge: storeHingeToApi(e.hinge, startIsLeft) } : {}),
          ...(e.swing ? { swing: e.swing } : {}),
          // A shop door or window picked for it (lib/shopOpenings), sent only when there is one.
          ...(e.shopMaterialId ? { shop_material_id: e.shopMaterialId } : {}),
          ...(e.shopMaterialId && e.shopPhotoUrl ? { shop_photo_url: e.shopPhotoUrl } : {}),
        })),
      }
    }),
    // Polygon rooms carry their outline; without it the backend rebuilds a
    // rectangle or rejects the room. Omitted for plain 4-wall rooms.
    ...(geometry.vertices
      ? { vertices: geometry.vertices.map(([x, z]) => [x / 1000, z / 1000] as [number, number]) }
      : {}),
    // The scanned floor, only while the outline it was measured with is
    // unchanged (lib/floorPolygon); otherwise the server drops it too.
    ...((): Pick<RoomGeometryData, 'floor_polygon'> => {
      const floor = storeFloorToApi(geometry)
      return floor ? { floor_polygon: floor } : {}
    })(),
  } as RoomGeometryData
}
