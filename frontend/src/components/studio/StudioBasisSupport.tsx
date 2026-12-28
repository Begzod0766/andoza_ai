import { useThree } from '@react-three/fiber'
import { setupStudioBasis } from '@/lib/studioBasis'

// Place first in a canvas. Suspense may start loading before onCreated runs.
export function StudioBasisSupport() {
  setupStudioBasis(useThree(state => state.gl))
  return null
}
