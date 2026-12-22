import { useState } from "react"
import { useRoomStore } from "@/store/roomStore"
import { placedFurnitureBoxes } from "@/features/studio/nextFurnitureSpot"
import { panoramaSeamYaw, PANO_EYE_HEIGHT } from "@/lib/panorama360"
import { cameraSpotWorld } from "@/lib/roomCentre"
import { withFixturePoints } from "@/lib/plumbingPoints"
import { ShopInquiryDialog } from "./ShopInquiryDialog"
import { chip, useWords } from "./RenderTools"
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
  const w = useWords()
  const [contact, setContact] = useState(false)
  const [choice, setChoice] = useState("")
  const furniture = useRoomStore(s => s.furniture)
  const catalog = useRoomStore(s => s.catalogFurniture)
  const item = furniture.find(f => f.id === selected)
  const row = catalog.find(c => c.id === item?.furniture_id)
  const state = useRoomStore.getState()
  const box = placedFurnitureBoxes(state).find(b => b.id === selected)
  const price = row?.price_uzs ?? item?.unitPriceUzs
  const alternatives = row && item && !item.owned && !item.lengthCm && !box?.hung && row.placement === "pol" && box
    ? catalog.filter(c => c.category === row.category && c.id !== row.id && c.placement === "pol" &&
      c.glb_url && c.footprint_w && c.footprint_d && c.height_cm &&
      c.footprint_w <= box.w * 100 && c.footprint_d <= box.d * 100 && c.height_cm <= (box.h ?? 0)*100)
    : []
  const replacement = alternatives.find(c => c.id === choice)
  function replace() {
    if (!item || !replacement) return
    const next = furniture.map(f => f === item ? {
      id:f.id, x:f.x, y:f.y, rotation:f.rotation, furniture_id:replacement.id,
      name:replacement.name_uz, unitPriceUzs:replacement.price_uzs ?? undefined
    } : f)
    useRoomStore.setState({ furniture:next, isDirty:true, plumbing:withFixturePoints(state.plumbing,next,catalog,state.geometry) })
    edited()
  }
  return <div className="space-y-2 rounded-xl bg-gray-50 p-3 text-xs text-gray-800">
    <p>{w("Joriy 3D xonadagi buyumlar. Renderdagi belgilar taxminiy.","Предметы текущей комнаты. Метки на рендере приблизительные.","Current room items. Render markers are approximate.")}</p>
    <div className="flex gap-1 overflow-x-auto">
      {pins.map((p,i) => <button key={p.id} className={chip + " shrink-0"} aria-pressed={p.id === selected} onClick={() => pick(p.id)}>{i+1}. {p.name}</button>)}
    </div>
    {box && <p><b>{row?.name_uz || box.name}</b> · {[box.w,box.d,box.h].filter(Boolean).map(m => Math.round(m!*100)).join(" × ")} cm {price != null && " · " + price.toLocaleString() + " UZS"}</p>}
    {row?.store_id && <>
      <button className={chip} onClick={() => setContact(true)}>{w("Sotuvchiga yozish","Написать продавцу","Contact seller")}</button>
      {contact && <ShopInquiryDialog open onOpenChange={setContact} storeId={row.store_id} storeName={row.store_name} furnitureId={row.id} roomId={roomId} />}
    </>}
    {alternatives.length > 0 && <label className="block">
      {w("Shu joyga sig‘adigan modellar","Модели подходящего размера","Models that fit")}
      <select className="block min-h-11 w-full" value={choice} onChange={e => setChoice(e.target.value)}>
        <option value="">—</option>
        {alternatives.map(c => <option key={c.id} value={c.id}>{c.name_uz} {c.price_uzs != null && c.price_uzs + " UZS"}</option>)}
      </select>
    </label>}
    {replacement && <button className={chip} onClick={replace}>{w("3D xonada almashtirish","Заменить в 3D","Replace in 3D")}</button>}
  </div>
}
