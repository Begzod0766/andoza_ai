import * as T from 'three'

// Only the built-in Hauge model uses these untextured exporter swatches.
// Uploaded GLBs, even ones with identical slot names, keep their own finish.
const oakGeometry = new WeakMap<T.BufferGeometry, T.BufferGeometry>()
let oak: T.Texture | undefined
const tintedOak = new WeakSet<T.Material>()
const originalTint = new WeakMap<T.MeshStandardMaterial, T.Color>()

function boardTexture() {
  if (oak) return oak
  oak = new T.TextureLoader().load('/floor/parquet/oak-07.jpg', undefined, undefined, () => {
    // A missing grain image still leaves a usable warm finish.
    if (!oak) return
    const chip = document.createElement('canvas')
    chip.width = chip.height = 1
    const ctx = chip.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#cba67f'
      ctx.fillRect(0, 0, 1, 1)
      oak.image = chip
      oak.needsUpdate = true
    }
  })
  oak.colorSpace = T.SRGBColorSpace
  oak.wrapS = oak.wrapT = T.MirroredRepeatWrapping
  oak.anisotropy = 4
  return oak
}

// The two leaves have mirrored UVs. Project one continuous pattern along
// their common long axis, retaining the original UVs on edge faces.
export function tabletopGeometry(source: T.BufferGeometry) {
  const cached = oakGeometry.get(source)
  if (cached) return cached
  const copy = source.clone()
  const { position, normal, uv } = copy.attributes
  if (uv && normal && position) {
    for (let i = 0; i < uv.count; i++) {
      if (Math.abs(normal.getY(i)) > 0.75) {
        uv.setXY(i, (position.getZ(i) + 480) / 360, (position.getX(i) + 940) / 1910)
      }
    }
  }
  oakGeometry.set(source, copy)
  return copy
}

export function finishDiningSet(mesh: T.Mesh) {
  const mat = mesh.material
  if (!(mat instanceof T.MeshStandardMaterial) || mat.map) return
  switch (mat.name) {
    case 'wire_115115115':
      mat.color.setHex(0x936b48)
      if (mesh.name !== 'Object010' && mesh.name !== 'Object236') return
      mesh.geometry = tabletopGeometry(mesh.geometry)
      mat.map = boardTexture()
      mat.color.setHex(0xebc9a8)
      mat.roughness = 0.52
      tintedOak.add(mat)
      break
    case 'wire_088144225':
      mat.color.setHex(0x444345)
      break
    case 'wire_086086086':
      mat.color.setHex(0x897363)
      break
  }
}

/** Remember the initial tint per instance so deleting a colour override
 * works without having to reconstruct the model or change quality. */
export function applyColorOverrides(root: T.Object3D, overrides: Record<string, string> = {}) {
  root.traverse(child => {
    if (!(child instanceof T.Mesh)) return
    for (const m of Array.isArray(child.material) ? child.material : [child.material]) {
      if (!(m instanceof T.MeshStandardMaterial)) continue
      const named = overrides[m.name]
      const tint = named || ((!m.map || tintedOak.has(m)) && overrides['*'])
      if (tint) {
        if (!originalTint.has(m)) originalTint.set(m, m.color.clone())
        m.color.set(tint)
      } else {
        const previous = originalTint.get(m)
        if (previous) m.color.copy(previous)
      }
    }
  })
}
