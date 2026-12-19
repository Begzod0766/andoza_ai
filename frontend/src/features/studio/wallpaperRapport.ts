import { useRoomStore } from '@/store/roomStore'
import { loadImageAspect, wallpaperRepeatX, wallpaperRepeatY } from '@/lib/shopSurfaceTexture'

/**
 * A paper is put on at once with its roll width across and the photo's own aspect (repeatY 1).
 * When the seller gave its rapport (pattern repeat, cm), the photo's shape is read and the walls
 * still showing this paper as it was put on are set to repeat at that height (2026-12-13). A wall
 * the user re-papered or stretched meanwhile is left alone.
 */
export async function applyWallpaperRapport(url: string, widthCm: number | null | undefined, rapportCm: number | null | undefined): Promise<void> {
  if (!rapportCm) return
  const aspect = await loadImageAspect(url)
  const repeatY = wallpaperRepeatY(widthCm, rapportCm, aspect)
  if (repeatY === 1) return
  const repeatX = wallpaperRepeatX(widthCm)
  const s = useRoomStore.getState()
  for (const [key, c] of Object.entries(s.designState.wallCoverings)) {
    if (c && c.kind === 'texture' && c.url === url && c.finish !== 'tile' && c.repeatY === 1 && c.repeatX === repeatX) {
      s.tweakWallCovering(key, { ...c, repeatY })
    }
  }
}
