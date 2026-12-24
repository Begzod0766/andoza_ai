import { expect, it } from "vitest"
import { Box3, BoxGeometry, Mesh } from "three"
import { extractSceneInfo } from "../modelConverter"

it("measures the actual depth of a TV panel with a rotated mesh", () => {
  const mesh = new Mesh(new BoxGeometry(3.5, 2.7, 0.43).rotateY(Math.PI / 4))
  mesh.rotation.y = -Math.PI / 4
  const bounds = new Box3().setFromObject(mesh, true)
  expect(extractSceneInfo(mesh).sizeM).toEqual({ w: 3.5, h: 2.7, d: 0.43 })
  expect(extractSceneInfo(mesh, bounds)).toEqual(extractSceneInfo(mesh))
})

it("recognises a 725 mm table and keeps sub-centimetre dimensions", () => {
  const mesh = new Mesh(new BoxGeometry(725, 683.5, 600))
  expect(extractSceneInfo(mesh).sizeM).toEqual({ w: .725, h: .6835, d: .6 })
})
