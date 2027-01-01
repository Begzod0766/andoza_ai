import { useMemo } from 'react'
import { LinearFilter, SRGBColorSpace } from 'three'
import { useThemeStore, type AppTheme } from '@/store/themeStore'

// The backdrop is in screen space. It cannot intersect a wall or move through
// a doorway when the orbit camera pans, and costs one small texture lookup.
const SIZE = 128
const palettes = {
  night: { edge: [30, 43, 57], centre: [81, 103, 123], fog: '#415569' },
  day: { edge: [157, 154, 153], centre: [219, 216, 213], fog: '#c6c3c0' },
  dim: { edge: [14, 18, 26], centre: [42, 52, 68], fog: '#202937' },
}

export function studioFog(theme: AppTheme, daylight = true) {
  return palettes[daylight ? theme : 'dim'].fog
}

export function backdropPixels(theme: AppTheme, daylight: boolean) {
  const { edge, centre } = palettes[daylight ? theme : 'dim']
  const pixels = new Uint8Array(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; ++y) {
    // DataTexture rows start at the bottom. A broad pool of light below the
    // optical centre reads as a matte floor without a distracting horizon.
    const v = y / (SIZE - 1)
    const floor = Math.exp(-32 * (v - 0.25) ** 2)
    for (let x = 0; x < SIZE; ++x) {
      const u = x / (SIZE - 1) - 0.5
      const glow = Math.max(0, 1 - 2.7 * u * u - 2.4 * (v - 0.43) ** 2)
      const light = 0.74 * glow + 0.26 * floor * (1 - 2.5 * u * u)
      const offset = (y * SIZE + x) * 4
      for (let i = 0; i < 3; i++) pixels[offset + i] = Math.round(edge[i] + light * (centre[i] - edge[i]))
      pixels[offset + 3] = 255
    }
  }
  return pixels
}

export function StudioBackdrop({ daylight = true }: { daylight?: boolean }) {
  const theme = useThemeStore(s => s.theme)
  const pixels = useMemo(() => backdropPixels(theme, daylight), [theme, daylight])
  // Owned by R3F, including disposal when changing theme or leaving the room.
  return <dataTexture attach="background" userData={{ studioBackdrop: true, daylight }} args={[pixels, SIZE, SIZE]}
    minFilter={LinearFilter} magFilter={LinearFilter} colorSpace={SRGBColorSpace} needsUpdate />
}
