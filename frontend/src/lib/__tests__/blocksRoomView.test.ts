import { expect, it } from "vitest"
import { blocksRoomView } from "../blocksRoomView"

it("cuts away a near TV back in the outside view, never from the room or above", () => {
  const tv = { x: -2245, y: 0, rotation: Math.PI / 2 }
  const seen = (x: number, y: number, z: number) =>
    blocksRoomView({x, y, z}, {W:5000, D:4000}, tv, 0.215, false)
  expect(seen(-5, 3, 4)).toBe(true)
  expect(seen(5, 3, 4)).toBe(false)
  expect(seen(-2, 1.6, 0)).toBe(false)
  expect(seen(-3, 8, 0)).toBe(false)
  expect(seen(-1, 2, 6)).toBe(false)
})
it("keeps freestanding cupboards and cuts a wall unit only from behind", () => {
  const fromDoor = (y: number) => blocksRoomView({x:0,y:2,z:-6}, {W:4000,D:3000}, {x:0,y,rotation:0}, 0.27, false)
  expect(fromDoor(0)).toBe(false)
  expect(fromDoor(-1230)).toBe(true)
})
