/** A cabinet facing inward along the local +Z axis. Room and item coordinates
 * are in millimetres, the eye and measured model half-depth in metres. */
export function blocksRoomView(
  eye: { x: number; y: number; z: number },
  room: { W: number; D: number },
  item: { x: number; y: number; rotation: number },
  halfDepth: number,
  hidden: boolean,
): boolean {
  const horizontal = Math.hypot(eye.x, eye.z)
  if (horizontal < 0.1 || eye.y > horizontal * 1.8) return false
  const nx = -Math.sin(item.rotation)
  const nz = -Math.cos(item.rotation)
  // Only cut away a back parallel to the outside wall. Interior dividers,
  // walk-through cameras and pieces seen side-on keep their models.
  const xWall = Math.abs(nx) > 0.99
  if (!xWall && Math.abs(nz) <= 0.99) return false
  const side = Math.sign(xWall ? nx : nz)
  const edge = (xWall ? room.W : room.D) / 2000
  const gap = edge - side * (xWall ? item.x : item.y) / 1000 - halfDepth
  const distance = side * (xWall ? eye.x : eye.z)
  return Math.abs(gap) < 0.26 && distance > edge && distance / horizontal > (hidden ? 0.22 : 0.30)
}
