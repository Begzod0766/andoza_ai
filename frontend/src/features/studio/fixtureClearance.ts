import { useMemo } from 'react'
import { useShownFurniture } from '@/hooks/useShownFurniture'
import { shownFurniture } from '@/lib/shownFurniture'
import { useRoomStore } from '@/store/roomStore'
import { fixtureClearances, fixtureOverlaps, type ClearanceWarning } from '@/lib/fixtureClearance'
import { furnitureFitWarnings, type FitWarning } from '@/lib/furnitureFit'
import { placedFurnitureBoxes, placementGeometry } from '@/features/studio/nextFurnitureSpot'
import { boilerSpot, hatchBlockers, railSpans, wetSpans } from '@/lib/bathroomBoxes'
import { namedPieces } from '@/lib/madePiece'
import { roomRiser } from '@/lib/plumbingRuns'

type State = ReturnType<typeof useRoomStore.getState>

/** The fixtures short of free floor in front (2026-11-18), from the room as drawn. A warning only. */
function pieces(s: State) {
  return placedFurnitureBoxes(s).map((p, i) => ({
    id: p.id ?? String(i),
    name: p.name ?? '',
    role: p.role,
    rect: { x: p.x / 1000, z: p.y / 1000, w: p.w, d: p.d, rotation: p.rotation },
    ...(p.made ? { made: true, heightMm: Math.round((p.h ?? 0) * 1000) } : {}),
  }))
}

export function roomClearances(s: State): ClearanceWarning[] {
  return fixtureClearances(pieces(s), s.geometry)
}

/** The pieces out of the room, through a wall, in a door's swing or too high for it (prod e2e 2026-11-18). A warning only. */
export function roomFitWarnings(s: State): FitWarning[] {
  return furnitureFitWarnings(pieces(s), placementGeometry(s), s.ceilingHeight)
}

/** The same, kept up to date with the room. */
export function useFurnitureFitWarnings(): FitWarning[] {
  const furniture = useShownFurniture()
  const geometry = useRoomStore((s) => s.geometry)
  const catalog = useRoomStore((s) => s.catalogFurniture)
  const user = useRoomStore((s) => s.userFurniture)
  const ceiling = useRoomStore((s) => s.ceilingHeight)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => roomFitWarnings(useRoomStore.getState()), [furniture, geometry, catalog, user, ceiling])
}

/** The pieces in front of the riser box's revision hatch (2026-11-18), by name. */
export function roomHatchBlockers(s: State): string[] {
  return hatchBlockers(s.geometry, roomRiser(s.geometry, s.plumbingRiser), pieces(s))
}

/** The pairs of pieces standing in each other, a fixture among them (mobile QA 2026-11-18), by name. */
export function roomFixtureOverlaps(s: State): Array<[string, string]> {
  return fixtureOverlaps(pieces(s))
}

/** The same, kept up to date with the room. */
export function useFixtureOverlaps(): Array<[string, string]> {
  const furniture = useShownFurniture()
  const catalog = useRoomStore((s) => s.catalogFurniture)
  const user = useRoomStore((s) => s.userFurniture)
  const ceiling = useRoomStore((s) => s.ceilingHeight)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => roomFixtureOverlaps(useRoomStore.getState()), [furniture, catalog, user, ceiling])
}

/** The same, kept up to date with the room. */
export function useFixtureClearances(): ClearanceWarning[] {
  const furniture = useShownFurniture()
  const geometry = useRoomStore((s) => s.geometry)
  const catalog = useRoomStore((s) => s.catalogFurniture)
  const user = useRoomStore((s) => s.userFurniture)
  const ceiling = useRoomStore((s) => s.ceilingHeight)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => roomClearances(useRoomStore.getState()), [furniture, geometry, catalog, user, ceiling])
}

/** The same for the hatch, kept up to date with the room. */
export function useHatchBlockers(): string[] {
  const furniture = useShownFurniture()
  const geometry = useRoomStore((s) => s.geometry)
  const catalog = useRoomStore((s) => s.catalogFurniture)
  const user = useRoomStore((s) => s.userFurniture)
  const riser = useRoomStore((s) => s.plumbingRiser)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => roomHatchBlockers(useRoomStore.getState()), [furniture, geometry, catalog, user, riser])
}

/** Where the water heater hangs (2026-11-18): by the riser if it can, else the nearest free wall; null when
 * no wall takes it. The 3D draws it here and the panel warns when it is null. */
export function roomBoilerSpot(s: State) {
  const blocked = [...wetSpans(namedPieces(s, shownFurniture(s)), s.catalogFurniture, s.geometry), ...railSpans(s.towelRails)]
  return boilerSpot(s.geometry, roomRiser(s.geometry, s.plumbingRiser), s.ceilingHeight, blocked)
}

/** Whether the water heater is in the estimate but no wall takes it, kept up to date with the room. */
export function useBoilerHomeless(): boolean {
  const on = useRoomStore((s) => s.designState.waterHeater === true)
  const furniture = useShownFurniture()
  const geometry = useRoomStore((s) => s.geometry)
  const catalog = useRoomStore((s) => s.catalogFurniture)
  const rails = useRoomStore((s) => s.towelRails)
  const riser = useRoomStore((s) => s.plumbingRiser)
  const ceiling = useRoomStore((s) => s.ceilingHeight)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => on && roomBoilerSpot(useRoomStore.getState()) === null, [on, furniture, geometry, catalog, rails, riser, ceiling])
}
