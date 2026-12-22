import type { PanoView } from './panoramaView'

export type PhotoView = PanoView & {
  position?: import('three').Vector3
  mesh?: import('three').SphereGeometry
}

export interface Lens {
  view(): PanoView
  point(view: PanoView): void
  paint(canvas: HTMLCanvasElement, view: PhotoView): void
}

export function frame(lens: Lens, view: PhotoView, width = 1600, height = 900) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  lens.paint(canvas, view)
  return canvas
}

export function tourView(start: PanoView, progress: number): PanoView {
  const turn = progress * Math.PI * 2
  return { yaw: start.yaw - turn, pitch: -0.09, fov: 72 + 4 * Math.sin(turn) }
}

export function recordTour(lens: Lens, vertical: boolean, signal: AbortSignal, progress: (n: number) => void, preview: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    const start = lens.view()
    const canvas = preview
    canvas.width = vertical ? 720 : 1280
    canvas.height = vertical ? 1280 : 720
    lens.paint(canvas, tourView(start, 0))
    const mimeType = ['video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t))
    if (!mimeType) throw Error()
    const stream = canvas.captureStream(24)
    let timer = 0
    let recorder: MediaRecorder | undefined
    const chunks: Blob[] = []
    function stop() {
      clearInterval(timer)
      signal.removeEventListener('abort', cancel)
      if (recorder?.state === 'recording') recorder.stop()
      stream.getTracks().forEach(track => track.stop())
    }
    function cancel() { reject(new Error()); stop() }
    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4500000 })
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      recorder.onerror = cancel
      recorder.onstop = () => {
        stop()
        if (chunks.length) resolve(new Blob(chunks, { type: mimeType.split(';')[0] }))
        else reject(new Error())
      }
      signal.addEventListener('abort', cancel)
      recorder.start()
      const then = performance.now()
      timer = window.setInterval(() => {
        try {
          const p = Math.min(1, (performance.now() - then) / 15000)
          lens.paint(canvas, tourView(start, p))
          progress(Math.floor(p * 100))
          if (p === 1) stop()
        } catch { cancel() }
      }, 1000 / 24)
    } catch { cancel() }
  })
}
