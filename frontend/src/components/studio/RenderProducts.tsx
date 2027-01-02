import { useTranslation } from "react-i18next"
import { useState } from "react"
import { isMade } from "@/lib/userShelf"
import { useShownFurniture } from "@/hooks/useShownFurniture"
import { useRoomStore } from "@/store/roomStore"
import { placedFurnitureBoxes } from "@/features/studio/nextFurnitureSpot"
import { panoramaSeamYaw, PANO_EYE_HEIGHT } from "@/lib/panorama360"
import { cameraSpotWorld } from "@/lib/roomCentre"
import { roomFixturePoints } from "@/lib/plumbingPoints"
import { ShopInquiryDialog } from "./ShopInquiryDialog"
import { chip } from "./RenderTools"
import type { ProductPin } from "./PanoramaViewer"

// Same eye and seam as PanoramaSnap. AI can shift objects and the live room may
// have changed since capture, so these are explicitly labelled as estimates.
export function productPins(): ProductPin[] {
  const state = useRoomStore.getState()
  const boxes = placedFurnitureBoxes(state)
  const eye = cameraSpotWorld(state.geometry, boxes)
  const yaw = panoramaSeamYaw(eye, boxes.filter(b => b.role !== "rug").map(b => ({ ...b, x:b.x/1000, z:b.y/1000 })))
  return boxes.flatMap(b => {
    if (!b.id) return []
    const x = b.x/1000 - eye.x, z = b.y/1000 - eye.z
    return [{ id:b.id, name:b.name || b.role || "3D", position:[
      -x*Math.cos(yaw)-z*Math.sin(yaw), (b.y0 ?? 0)+(b.h ?? .8)/2-PANO_EYE_HEIGHT,
      x*Math.sin(yaw)-z*Math.cos(yaw)
    ] as [number,number,number] }]
  })
}

export function RenderProducts({ pins, selected, pick, roomId, edited }: {
  pins: ProductPin[]; selected: string; pick(id:string):void; roomId?:string; edited():void
}) {
  const { t } = useTranslation()
  const [contact, setContact] = useState(false)
  const [choice, setChoice] = useState("")
  const furniture = useShownFurniture()
  const catalog = useRoomStore(s => s.catalogFurniture)
  const item = furniture.find(f => f.id === selected)
  const row = catalog.find(c => c.id === item?.furniture_id)
  const state = useRoomStore.getState()
  const box = placedFurnitureBoxes(state).find(b => b.id === selected)
  const made = useRoomStore(s => s.userFurniture.find(e => e.id === item?.furniture_id && isMade(e)))
  const price = made ? made.priceUzs : row?.price_uzs ?? item?.unitPriceUzs
  const alternatives = row && item && !item.owned && !item.lengthCm && !box?.hung && row.placement === "pol" && box
    ? catalog.filter(c => c.category === row.category && c.id !== row.id && c.placement === "pol" &&
      c.glb_url && c.footprint_w && c.footprint_d && c.height_cm &&
      c.footprint_w <= box.w * 100 && c.footprint_d <= box.d * 100 && c.height_cm <= (box.h ?? 0)*100)
    : []
  const replacement = alternatives.find(c => c.id === choice)
  function replace() {
    if (!item || !replacement) return
    const next = state.furniture.map(f => f.id === item.id ? {
      id:f.id, x:item.x, y:item.y, rotation:item.rotation, furniture_id:replacement.id,
      name:replacement.name_uz, unitPriceUzs:replacement.price_uzs ?? undefined
    } : f)
    useRoomStore.setState({ furniture:next, isDirty:true, plumbing:roomFixturePoints(state,next) })
    edited()
  }
  return <div className="space-y-2 rounded-xl bg-gray-50 p-3 text-xs text-gray-800">
    <p>{t("renderExperience.itemsNote")}</p>
    <div className="flex gap-1 overflow-x-auto">
      {pins.map((p,i) => <button key={p.id} className={chip + " shrink-0"} aria-pressed={p.id === selected} onClick={() => pick(p.id)}>{i+1}. {p.name}</button>)}
    </div>
    {box && <p><b>{made?.name ?? row?.name_uz ?? box.name}</b> · {[box.w,box.d,box.h].filter(Boolean).map(m => Math.round(m!*100)).join(" × ")} {t("renderExperience.cm")} {price != null && " · " + price.toLocaleString() + " " + t("renderExperience.uzs")}{made?.priceIncomplete && <span className="block">{t(price == null ? "studio.mebel.made_no_price" : "studio.mebel.made_price_partial")}</span>}</p>}
    {row?.store_id && <>
      <button className={chip} onClick={() => setContact(true)}>{t("renderExperience.contact")}</button>
      {contact && <ShopInquiryDialog open onOpenChange={setContact} storeId={row.store_id} storeName={row.store_name} furnitureId={row.id} roomId={roomId} />}
    </>}
    {alternatives.length > 0 && <label className="block">
      {t("renderExperience.fits")}
      <select className="block min-h-11 w-full" value={choice} onChange={e => setChoice(e.target.value)}>
        <option value="">—</option>
        {alternatives.map(c => <option key={c.id} value={c.id}>{c.name_uz} {c.price_uzs != null && c.price_uzs + " " + t("renderExperience.uzs")}</option>)}
      </select>
    </label>}
    {replacement && <button className={chip} onClick={replace}>{t("renderExperience.replace")}</button>}
  </div>
}
