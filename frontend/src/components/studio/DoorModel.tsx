import { Component, Suspense, useMemo, type ReactNode } from 'react'
import { useGLTF } from '@react-three/drei'
import { withOriginalFallback } from '@/lib/modelFallback'
import { fitDoorModel } from '@/lib/doorModel'

type Props = { url: string; yaw?: number; w: number; h: number; side: 1 | -1 }

function LoadedLeaf({ url, yaw, w, h, side }: Props) {
  const { scene } = useGLTF(url, '/draco/gltf165/', true, withOriginalFallback)
  const object = useMemo(() => fitDoorModel(scene, yaw, w, h, side), [scene, yaw, w, h, side])
  return <primitive object={object} dispose={null} />
}

class ModelBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

export function DoorModel({ fallback, ...p }: Props & { fallback: ReactNode }) {
  return <ModelBoundary key={p.url} fallback={fallback}>
    <Suspense fallback={fallback}><LoadedLeaf {...p} /></Suspense>
  </ModelBoundary>
}
