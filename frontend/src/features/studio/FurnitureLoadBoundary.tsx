import { Suspense, useCallback, useEffect, useState, type ReactNode } from 'react'
import { useGLTF } from '@react-three/drei'
import { ModelErrorBoundary } from './ModelErrorBoundary'
import { trackModel } from './modelLoads'

function StandIn({ children, retry }: { children: ReactNode; retry?: () => void }) {
  useEffect(() => trackModel(retry), [retry])
  return <>{children}</>
}

export function FurnitureLoadBoundary({ children, url, fallback }: {
  children: ReactNode; url: string; fallback: ReactNode
}) {
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    // Suspend-react memoises a rejected request just like a loaded GLB.
    // Clear only this URL and keep the camera, editor and other models alive.
    useGLTF.clear(url)
    setAttempt(i => i + 1)
  }, [url])
  return <ModelErrorBoundary key={attempt} resetKey={url} fallback={<StandIn retry={retry}>{fallback}</StandIn>}>
    <Suspense fallback={<StandIn>{fallback}</StandIn>}>{children}</Suspense>
  </ModelErrorBoundary>
}
