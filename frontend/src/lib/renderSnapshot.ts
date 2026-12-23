import { useRoomStore } from "@/store/roomStore"

// Freeze the editable room before the asynchronous JPEG and provider requests.
// No account, history, UI state or temporary file contents belong in this copy.
export function renderSnapshot(preserveScene: boolean, roomType?: string | null) {
  const s = useRoomStore.getState()
  const scene = {
    version: 1, preserveScene, roomType: roomType ?? s.roomType,
    geometry: s.geometry, ceilingHeight: s.ceilingHeight, designState: s.designState,
    lights: s.lights, furniture: s.furniture, electricals: s.electricals,
    plumbing: s.plumbing, towelRails: s.towelRails, washers: s.washers, plumbingRiser: s.plumbingRiser,
  }
  const json = JSON.stringify(scene, (_, v) =>
    typeof v === "string" && /^(data|blob):/.test(v) ? "[embedded in capture]" : v)
  if (new Blob([json]).size <= 512 * 1024) return json
  return JSON.stringify({ version: 1, preserveScene, captureOnly: true })
}
