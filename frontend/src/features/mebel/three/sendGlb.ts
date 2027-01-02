import * as THREE from "three"
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { cabinetPicture } from "./picture"
import { COLORS, type MeshSpec } from "./scene"
import type { StudioPieces } from "./studioPieces"

const layers = [["korpus", COLORS.board], ["orqa devor", COLORS.back], ["fasad", COLORS.facade]] as const

/** Studio stores visibility by node path and paint by material name. Reserve
 * the same three slots even for open shelving or a cabinet without a back. */
export async function cabinetGlb(boxes: MeshSpec[]) {
  const scene = new THREE.Scene()
  try {
    for (const [name, color] of layers) {
      const boards = boxes.filter(s => s.color === color).map(s =>
        new THREE.BoxGeometry(...s.size).translate(...s.position))
      const geometry = boards.length ? mergeGeometries(boards, false) : null
      for (const board of boards) board.dispose()
      if (!geometry && boards.length) throw new Error("Cannot combine cabinet parts")
      const node = geometry ? new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name, color, roughness: 0.72 })) : new THREE.Group()
      node.name = name
      scene.add(node)
    }
    const data = await new GLTFExporter().parseAsync(scene, { binary: true })
    if (!(data instanceof ArrayBuffer) || data.byteLength > 5 * 1024 * 1024) throw new Error("Invalid cabinet glb")
    return new Blob([data], { type: "model/gltf-binary" })
  } finally {
    for (const node of scene.children) {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose()
        node.material.dispose()
      }
    }
  }
}

export async function studioForm(model: StudioPieces, version: string): Promise<FormData> {
  const body = new FormData()
  body.set("expected_updated_at", version)
  body.set("state_key", model.key)
  body.set("pieces", JSON.stringify(model.rows.map(r => r.meta)))
  for (const { specs, meta: { part } } of model.rows) {
    body.set(part + "_glb", await cabinetGlb(specs), part + ".glb")
    const image = cabinetPicture(specs, true)
    if (image?.startsWith("data:image/jpeg;base64,")) {
      const bytes = Uint8Array.from(atob(image.split(",")[1]), c => c.charCodeAt(0))
      body.set(part + "_thumb", new Blob([bytes], { type: "image/jpeg" }), part + ".jpg")
    }
  }
  return body
}
