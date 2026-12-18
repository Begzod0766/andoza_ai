import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { clonePlasterMapsFor } from '../plasterMaterial'

describe('the plaster data maps', () => {
  it('stay linear when react-three-fiber stamps the output colour space on them', () => {
    const maps = clonePlasterMapsFor(3, 2.7, 0, 0)
    for (const tex of [maps.normalMap, maps.roughnessMap, maps.aoMap]) {
      // What R3F 8's applyProps does to every RGBA8 texture prop.
      tex.colorSpace = THREE.SRGBColorSpace
      expect(tex.colorSpace).toBe(THREE.NoColorSpace)
      // ...and a clone of a clone keeps it.
      expect(tex.clone().colorSpace).toBe(THREE.NoColorSpace)
    }
  })
})
