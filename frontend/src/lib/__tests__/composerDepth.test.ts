import { describe, expect, it } from 'vitest'
import { DepthTexture, FloatType } from 'three'
import { separateComposerDepth } from '../composerDepth'

describe('Studio depth attachments', () => {
  it('keeps the pass texture but isolates its GPU storage and dimensions', () => {
    const input = new DepthTexture(390, 844, FloatType)
    const stable = input.clone()
    const composer = { depthTexture: input, depthRenderTarget: { depthTexture: stable } }
    separateComposerDepth(composer)
    expect(stable.source).not.toBe(input.source)
    expect(stable.image).toEqual(input.image)
    expect(stable.type).toBe(FloatType)
    stable.image.width = 844
    expect(input.image.width).toBe(390)
    const source = stable.source
    separateComposerDepth(composer)
    expect(stable.source).toBe(source)
  })

  it('ignores inactive composers and independent targets', () => {
    separateComposerDepth(null)
    separateComposerDepth({ depthRenderTarget: null })
    const stable = new DepthTexture(10, 10)
    const source = stable.source
    separateComposerDepth({ depthTexture: new DepthTexture(10, 10), depthRenderTarget: { depthTexture: stable } })
    expect(stable.source).toBe(source)
  })
})
