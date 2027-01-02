/**
 * «Mebel» on the floor and wall rings (spec 2026-12-02, mebel pol va devor halqasida): the floor offers
 * the pieces that stand on the floor (`placement = 'pol'`), the wall the ones that hang (`'devor'`), from
 * the same source as the corner menu's Mebel. The room's own models straight away, then «Boshqa xonalar»
 * and «Yuklanganlar» («Yasaganlarim» before it: the pieces made on /mebel), so the ring goes one level deep, not two. A room of no known kind, or one with no
 * pieces of its own (a bathroom), gets the rooms, as the corner menu does; a level holding one group
 * alone is left out (QA #456 6e).
 *
 * The catalog's lamps (`category = 'lampa'`) are not Mebel's (furnitureRoomFit mebelForRoom): a wall
 * lamp (a bra, `'devor'`) is offered on the wall's «Mebel» after the room's own pieces, hung as a wall
 * piece is; a ceiling lamp (`'shift'`) in the ceiling ring's «Chiroq», beside the studio's own fixtures
 * (`ceilingLampItems`), hung from where the ceiling was tapped.
 */
import { BedDouble, Bath, ChefHat, DoorOpen, Hammer, Sofa, Store, Upload, Home, SlidersHorizontal } from 'lucide-react'
import { distinctTags } from '@/lib/catalogLabels'
import i18n from '@/i18n'
import type { RadialItem } from '@/components/studio/SurfaceRadialMenu'
import type { CatalogFurniture } from '@/lib/api'
import type { UserFurnitureEntry } from '@/store/types'
import type { FurniturePlacement } from '@/lib/furnitureCatalog'
import { FurnitureSymbol } from '@/lib/catalogIcons'
import { catalogLamps, fitsCatalogRoom, isHallwayPiece, mebelForRoom } from '@/lib/furnitureRoomFit'
import { catalogRoomType } from '@/lib/roomType'
import { catalogPick, uploadPick, type MebelPick } from '@/features/studio/placeAt'
import { showToast } from '@/components/ui/Toast'
import { restoreModel } from '@/lib/restoreModel'
import { isMade } from '@/lib/userShelf'

/** The catalog's rooms, in the corner menu's order, with its keys and labels. */
const ROOMS = [
  { room: 'mehmonxona', key: 'room:mehmonxona', label: 'studio.add.room_mehmonxona', Icon: Sofa },
  { room: 'oshxona', key: 'room:oshxona', label: 'studio.add.room_oshxona', Icon: ChefHat },
  { room: 'yotoqxona', key: 'room:yotoqxona', label: 'studio.add.room_yotoqxona', Icon: BedDouble },
  { room: 'hammom', key: 'room:vanna', label: 'studio.add.room_vanna', Icon: Bath },
  // No room kind of its own: the hallway pieces (lib/furnitureRoomFit isHallwayPiece), phone QA 2026-12-06 #7.
  { room: 'dahliz', key: 'room:dahliz', label: 'studio.add.room_dahliz', Icon: DoorOpen },
] as const

export interface MebelRingContext {
  catalog: readonly CatalogFurniture[]
  uploads: readonly UserFurnitureEntry[]
  /** The room's kind (menuRoomType): its own models come first. */
  roomType?: string
  onPick: (pick: MebelPick) => void
  /** Opens the Mebel panel (the full catalog, and where a model is uploaded). Given on a phone's floor
   *  ring only, which took it over from the corner menu (2026-12-02): it ends the list, and with
   *  nothing to place it is the list. */
  panel?: () => void
  /** Ring items that are the room's own too, before its models: a bathroom's or kitchen's fixtures on the
   *  floor (owner, 2026-12-03, «bir xil qil»), so its «Mebel» opens on them as a bedroom's opens on beds. */
  own?: RadialItem[]
  /** Panel doors that end the list before the Mebel panel (the Jihozlar panel, beside its fixtures). */
  panels?: RadialItem[]
}

/** The children of the ring's «Mebel» for `placement`; empty when there is nothing to place, and the
 *  ring then shows no «Mebel» at all. */
/** Catalog rows as ring buttons, `room` keying them; same-named pieces told apart by a size tag (prod QA #453). */
function catalogItems(pieces: readonly CatalogFurniture[], room: string, onPick: (pick: MebelPick) => void): RadialItem[] {
  const offered = pieces.filter((f) => !f.studio_fixture)
  const tags = distinctTags(offered, (f) => f.name_uz)
  return offered.map((f, i) => ({
    key: `mebel:${room}:${f.id}`,
    label: f.name_uz,
    ...(tags[i] ? { tag: tags[i] } : {}),
    icon: <Store size={20} strokeWidth={1.8} />,
    ...(f.thumbnail_url ? { fill: <img src={f.thumbnail_url} alt="" loading="lazy" draggable={false} className="absolute inset-0 w-full h-full object-contain" /> } : {}),
    closesMenu: true,
    onSelect: () => onPick(catalogPick(f)),
  }))
}

/** A user's own models (uploads, or the pieces made on /mebel) marked for `placement`, as ring buttons. */
function uploadItems(uploads: readonly UserFurnitureEntry[], placement: FurniturePlacement, onPick: (pick: MebelPick) => void): RadialItem[] {
  const offered = uploads.filter((e) => (e.placement ?? 'pol') === placement)
  // Made pieces carry their project's name, and projects are often all called «Oshxona».
  const tags = distinctTags(offered.map((e) => ({ name: e.name, footprint_w: e.sizeM.w * 100, footprint_d: e.sizeM.d * 100 })), (e) => e.name)
  return offered.map((e, i) => ({
      key: `mebel:user:${e.id}`,
      label: e.name,
      ...(isMade(e) && !e.modelPath ? { hint: i18n.t('studio.mebel.made_retry') } : {}),
      ...(isMade(e) && tags[i] ? { tag: tags[i] } : {}),
      icon: <FurnitureSymbol emoji={e.emoji} size={20} strokeWidth={1.8} />,
      ...(e.thumbnailUrl ? { fill: <img src={e.thumbnailUrl} alt="" draggable={false} className="absolute inset-0 w-full h-full object-contain" /> } : {}),
      closesMenu: !isMade(e) || !!e.modelPath,
      onSelect: () => {
        if (!isMade(e) || e.modelPath) return onPick(uploadPick(e))
        void restoreModel(e).then(ok => {
          if (!ok) showToast({ variant: 'error', title: i18n.t('studio.mebel.made_unavailable') })
        })
      },
    }))
}

/**
 * What the ceiling ring's «Chiroq» offers besides the studio's own fixtures: the catalog's ceiling lamps
 * (`category = 'lampa'`, `placement = 'shift'`), then the user's uploads marked «Shift». Picking one hangs
 * it from where the ceiling was tapped (placeAt hangFromCeiling).
 */
export function ceilingLampItems(ctx: Pick<MebelRingContext, 'catalog' | 'uploads' | 'onPick'>): RadialItem[] {
  return [...catalogItems(catalogLamps(ctx.catalog, 'shift'), 'shift', ctx.onPick), ...uploadItems(ctx.uploads, 'shift', ctx.onPick)]
}

/** The catalog's pieces other than lamps that hang from the ceiling (`placement = 'shift'`: an island
 *  hood, 2026-12-06), with a model; those that fit the room when its kind is known (a hood is a
 *  kitchen's). The ceiling ring's «Mebel» offers them; Mebel on the floor and the wall leave them out,
 *  as they leave out each other's. */
export function ceilingMebelPieces<T extends Pick<CatalogFurniture, 'category' | 'placement' | 'glb_url' | 'room_type' | 'name_uz'>>(catalog: readonly T[], roomType?: string): T[] {
  const room = catalogRoomType(roomType)
  return catalog.filter((f) => f.category !== 'lampa' && f.placement === 'shift' && !!f.glb_url
    && (!room || fitsCatalogRoom(f, room)))
}

/** The ceiling ring's «Mebel»: the ceiling pieces, hung over where the ceiling was tapped; none when the
 *  room has no such piece. */
export function ceilingMebelButton(ctx: Pick<MebelRingContext, 'catalog' | 'roomType' | 'onPick'>): RadialItem[] {
  const children = catalogItems(ceilingMebelPieces(ctx.catalog, ctx.roomType), 'shift', ctx.onPick)
  const label = i18n.t('studio.shared.mebel')
  return children.length ? [{ key: 'mebel', label, childLabel: label, icon: <Sofa size={20} strokeWidth={1.8} />, onSelect: () => {}, children }] : []
}

export function mebelRingItems(placement: Exclude<FurniturePlacement, 'shift'>, ctx: MebelRingContext): RadialItem[] {
  const icon = (I: typeof Sofa) => <I size={20} strokeWidth={1.8} />
  // The room's own pieces are listed by what its kind is furnished with (K1); another room's as the catalog has them.
  // A hallway piece is the «Dahliz» group's alone, not every room's its role would fit.
  const pieces = (room: string, kind?: string) => room === 'dahliz'
    ? ctx.catalog.filter((f) => f.category !== 'lampa' && isHallwayPiece(f))
    : mebelForRoom(ctx.catalog, room, kind).filter((f) => !isHallwayPiece(f))
  const models = (room: string, kind?: string): RadialItem[] =>
    catalogItems(pieces(room, kind).filter((f) => (f.placement ?? 'pol') === placement && !!f.glb_url), room, ctx.onPick)
  // A lamp of this surface suits any room, after the room's own pieces: a wall lamp (a bra) on the wall
  // ring, a floor lamp (a torshir) on the floor ring (2026-12-12 audit: no phone menu listed the torshirs).
  const lamps = catalogItems(catalogLamps(ctx.catalog, placement), 'lampa', ctx.onPick)
  const group = (key: string, label: string, I: typeof Sofa, children: RadialItem[]): RadialItem[] =>
    children.length ? [{ key, label, childLabel: label, icon: icon(I), onSelect: () => {}, children }] : []
  const roomGroups = (skip?: string) => ROOMS
    .filter((r) => r.room !== skip)
    .flatMap((r) => group(r.key, i18n.t(r.label), r.Icon, models(r.room)))

  const own3d = (made: boolean) => uploadItems(ctx.uploads.filter((e) => isMade(e) === made), placement, ctx.onPick)
  const uploads = own3d(false)
  const uploadGroup = group('mebel:uploads', i18n.t('studio.radial.uploads'), Upload, uploads)
  const madeGroup = group('mebel:made', i18n.t('studio.radial.made'), Hammer, own3d(true))

  const panel: RadialItem[] = ctx.panel
    ? [{ key: 'mebel:panel', label: i18n.t('studio.radial.panel_mebel'), icon: icon(SlidersHorizontal), closesMenu: true, onSelect: ctx.panel }]
    : []

  const own = catalogRoomType(ctx.roomType)
  const ownModels = [...(ctx.own ?? []), ...(ROOMS.some((r) => r.room === own) ? models(own!, ctx.roomType) : [])]
  // A room of no known kind, or one the catalog has no pieces for (a bathroom, QA #456 6e), gets the
  // rooms themselves: «Boshqa xonalar» would be the only thing to open.
  const items = ownModels.length
    ? [...ownModels, ...lamps, ...group('mebel:others', i18n.t('studio.radial.other_rooms'), Home, roomGroups(own)), ...madeGroup, ...uploadGroup, ...(ctx.panels ?? []), ...panel]
    : [...roomGroups(own), ...lamps, ...madeGroup, ...uploadGroup, ...(ctx.panels ?? []), ...panel]
  // One room's group and nothing beside it opens on what it holds: a tap that only leads to one more
  // tap. «Yuklanganlar» stays a level of its own — it says where the model came from.
  return items.length === 1 && items[0].key.startsWith('room:') && items[0].children?.length ? items[0].children : items
}

/** Whether the ring's «Mebel» has a piece to place (its panel aside): the tour's furniture step needs one. */
export function mebelRingHasPieces(placement: Exclude<FurniturePlacement, 'shift'>, ctx: Omit<MebelRingContext, 'onPick' | 'panel'>): boolean {
  return mebelRingItems(placement, { ...ctx, onPick: () => {} }).length > 0
}

/** The ring's «Mebel» button, or none when it would open nothing. */
export function mebelRingButton(placement: Exclude<FurniturePlacement, 'shift'>, ctx: MebelRingContext): RadialItem[] {
  const children = mebelRingItems(placement, ctx)
  const label = i18n.t('studio.shared.mebel')
  return children.length ? [{ key: 'mebel', label, childLabel: label, icon: <Sofa size={20} strokeWidth={1.8} />, onSelect: () => {}, children }] : []
}
