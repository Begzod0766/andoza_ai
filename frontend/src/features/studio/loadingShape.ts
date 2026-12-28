import { BoxGeometry, CylinderGeometry, type BufferGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { inferRole } from '@/lib/furnitureRole'
import type { PlaceholderSize } from './FurniturePlaceholder'

/** Low-cost silhouettes in the saved footprint. One draw per item. Reserve
 * the blue selection outline for objects the user has actually selected. */
export function loadingShape(name: string, { w, h, d }: PlaceholderSize) {
  const parts: BufferGeometry[] = []
  function box(x: number, y: number, z: number, width: number, height: number, depth: number) {
    parts.push(new BoxGeometry(width * w, height * h, depth * d).translate(x * w, (y + height / 2) * h, z * d))
  }
  function round(y: number, width: number, height: number, top = 1) {
    parts.push(new CylinderGeometry(top * width / 2, width / 2, height, 16)
      .scale(w, h, d).translate(0, (y + height / 2) * h, 0))
  }
  function legs(spanX: number, spanZ: number, height: number, radius: number) {
    for (const x of [-spanX, spanX]) for (const z of [-spanZ, spanZ]) {
      box(x, 0, z, radius, height, radius)
    }
  }
  const role = inferRole(null, name)
  if (/boconcept_hauge_table/i.test(name)) {
    box(0, 0.82, 0, 1, 0.08, 0.52)
    legs(0.4, 0.19, 0.82, 0.034)
    for (const x of [-0.22, 0.22]) for (const side of [-1, 1]) {
      box(x, 0.45, side * 0.36, 0.26, 0.1, 0.24)
      box(x, 0.55, side * 0.48, 0.26, 0.45, 0.04)
      for (const offset of [-0.09, 0.09]) box(x + offset, 0, side * 0.40, 0.027, 0.45, 0.035)
    }
  } else if (role === 'rug' || /gilam|rug|carpet/i.test(name)) {
    if (/oval|dumaloq|round|круг/i.test(name)) round(0, 1, 1)
    else box(0, 0, 0, 1, 1, 1)
  } else if (role === 'sofa' || role === 'armchair') {
    box(0, 0.08, 0.06, 0.8, 0.42, 0.88)
    box(0, 0.08, -0.39, 1, 0.92, 0.22)
    for (const side of [-1, 1]) box(0.44 * side, 0.08, 0.11, 0.12, 0.61, 0.78)
    legs(0.41, 0.38, 0.08, 0.06)
  } else if (role === 'bed') {
    box(0, 0, 0.04, 1, 0.47, 0.92)
    box(0, 0, -0.46, 1, 1, 0.08)
    box(0, 0.47, -0.28, 0.78, 0.13, 0.22)
  } else if (role === 'dining_chair' || role === 'desk_chair') {
    box(0, 0.43, 0, 1, 0.1, 1)
    box(0, 0.53, -0.44, 1, 0.47, 0.12)
    legs(0.4, 0.4, 0.43, 0.08)
  } else if (role === 'dining_table' || role === 'coffee_table' || role === 'desk') {
    if (/oval|dumaloq|round|круг/i.test(name)) {
      round(0.9, 1, 0.1)
      round(0, 0.36, 0.9, 0.45)
    } else {
      box(0, 0.9, 0, 1, 0.1, 1)
      legs(0.41, 0.4, 0.9, 0.06)
    }
  } else if (/lamp|torsh|торшер|ламп/i.test(name)) {
    round(0, 0.65, 0.05)
    round(0.05, 0.08, 0.7)
    round(0.75, 1, 0.25, 0.65)
  } else if (role === 'wardrobe' || role === 'shelf' || /sovutgich/i.test(name)) {
    box(0, 0, -0.06, 1, 1, 0.88)
    for (const x of [-0.25, 0.25]) box(x, 0, 0.44, 0.48, 1, 0.12)
  } else box(0, 0, 0, 1, 1, 1)
  if (parts.length === 1) return parts[0]
  const merged = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return merged
}
