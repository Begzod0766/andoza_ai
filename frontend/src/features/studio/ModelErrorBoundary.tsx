import * as React from 'react'

/**
 * One placed piece whose model will not load (a 404: the file was never copied, was deleted,
 * or the storage hiccupped) used to throw past its Suspense and take the whole 3D scene down
 * to «3D ochilmadi» (lib/modelFallback): placing a torshir whose GLB was missing did exactly
 * that (2026-12-13). Now that piece alone draws `fallback` (its temporary shape), and the rest of
 * the room stays. `resetKey` (the model's URL) lets a fixed model be tried again.
 */
export class ModelErrorBoundary extends React.Component<
  { children: React.ReactNode; fallback: React.ReactNode; resetKey?: string | null; onError?: (err: Error) => void },
  { failedFor: string | null | undefined; failed: boolean }
> {
  state = { failed: false, failedFor: undefined as string | null | undefined }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  static getDerivedStateFromProps(
    props: { resetKey?: string | null },
    state: { failed: boolean; failedFor: string | null | undefined },
  ) {
    // Another model for this piece: try it.
    if (state.failed && state.failedFor !== undefined && props.resetKey !== state.failedFor) {
      return { failed: false, failedFor: undefined }
    }
    return null
  }

  componentDidCatch(err: Error) {
    this.setState({ failedFor: this.props.resetKey ?? null })
    console.warn('[studio] model failed to load; using its temporary shape', this.props.resetKey, err)
    this.props.onError?.(err)
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
