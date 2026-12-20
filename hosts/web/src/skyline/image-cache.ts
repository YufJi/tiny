export type ImageLoadCallback = (
  nodeId: string,
  src: string,
  naturalWidth: number,
  naturalHeight: number,
) => void

export type ImageErrorCallback = (
  nodeId: string,
  src: string,
  errMsg: string,
) => void

type CacheEntry = {
  src: string
  status: 'loading' | 'loaded' | 'error'
  image?: HTMLImageElement
  naturalWidth: number
  naturalHeight: number
  errorMessage?: string
  waiters: Set<string>
  notifiedNodes: Set<string>
}

/**
 * Decoded image cache for Web Skyline `<image>` elements.
 *
 * Fetches images lazily on first DisplayList encounter, caches decoded
 * `HTMLImageElement`s across repaints, and notifies `WasmSkylinePage` +
 * service `<image bindload / binderror>` exactly once per `(nodeId, src)`.
 */
export class SkylineImageCache {
  private readonly entries = new Map<string, CacheEntry>()
  private disposed = false

  constructor(
    private readonly onLoad: ImageLoadCallback,
    private readonly onError: ImageErrorCallback,
  ) {}

  /** Return a ready image if already decoded; otherwise kick off loading for `nodeId`. */
  request(nodeId: string, src: string): HTMLImageElement | null {
    if (this.disposed || !src) return null
    let entry = this.entries.get(src)
    if (entry) {
      if (entry.status === 'loaded' && entry.image) {
        if (!entry.notifiedNodes.has(nodeId)) {
          entry.notifiedNodes.add(nodeId)
          queueMicrotask(() => {
            if (!this.disposed) {
              this.onLoad(nodeId, src, entry!.naturalWidth, entry!.naturalHeight)
            }
          })
        }
        return entry.image
      }
      if (entry.status === 'error') {
        if (!entry.notifiedNodes.has(nodeId)) {
          entry.notifiedNodes.add(nodeId)
          queueMicrotask(() => {
            if (!this.disposed) {
              this.onError(nodeId, src, entry!.errorMessage ?? 'image load failed')
            }
          })
        }
        return null
      }
      entry.waiters.add(nodeId)
      return null
    }

    entry = {
      src,
      status: 'loading',
      naturalWidth: 0,
      naturalHeight: 0,
      waiters: new Set([nodeId]),
      notifiedNodes: new Set(),
    }
    this.entries.set(src, entry)

    if (typeof Image === 'undefined') return null
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (this.disposed) return
      entry!.status = 'loaded'
      entry!.image = img
      entry!.naturalWidth = img.naturalWidth || img.width || 0
      entry!.naturalHeight = img.naturalHeight || img.height || 0
      const pending = [...entry!.waiters]
      entry!.waiters.clear()
      for (const id of pending) {
        if (entry!.notifiedNodes.has(id)) continue
        entry!.notifiedNodes.add(id)
        this.onLoad(id, src, entry!.naturalWidth, entry!.naturalHeight)
      }
    }
    img.onerror = () => {
      if (this.disposed) return
      entry!.status = 'error'
      entry!.errorMessage = `failed to load image: ${src}`
      const pending = [...entry!.waiters]
      entry!.waiters.clear()
      for (const id of pending) {
        if (entry!.notifiedNodes.has(id)) continue
        entry!.notifiedNodes.add(id)
        this.onError(id, src, entry!.errorMessage)
      }
    }
    img.src = src
    return null
  }

  dispose(): void {
    this.disposed = true
    this.entries.clear()
  }
}
