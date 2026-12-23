import { Source, type DepthTexture } from 'three'

// postprocessing 6.39 clones the depth texture for its stable copy. Three
// r165 shares the clone's Source, which also keys its GPU texture cache.
// Separate the storage before either attachment is first uploaded, keeping
// the same Texture instance that the composer has already sent to N8AO.
export function separateComposerDepth(composer: unknown) {
  const buffers = composer as {
    depthTexture?: DepthTexture
    depthRenderTarget?: { depthTexture?: DepthTexture }
  } | null
  const input = buffers?.depthTexture
  const stable = buffers?.depthRenderTarget?.depthTexture
  if (!input || !stable || stable === input || stable.source !== input.source) return
  stable.source = new Source({ ...input.image })
  stable.needsUpdate = true
}
