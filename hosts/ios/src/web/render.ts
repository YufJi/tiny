import type { Transport, TransportFrame } from '@tiny-devkit/bridge'
import { bootTreeThread, resolveAssetReference } from '@tiny-devkit/runtime'
import { connectHostBridge, installHostBridge } from '@tiny-devkit/bridge'
import type { TreeRenderer } from '@tiny-devkit/runtime'
import {
  createGlassRenderEntry,
  createRenderHostEventBus,
  installPageLifecycleBridge,
} from '@tiny-devkit/host-web'
import { installRemoteCanvas } from './canvas'

type NativeRenderWindow = Window & {
  __tinyRenderReceive?: (raw: string) => void
  __tinyRenderHostEvent?: (event: { name?: string; payload?: unknown }) => void
  webkit?: {
    messageHandlers?: {
      tinyRender?: { postMessage(message: unknown): void }
    }
  }
}

function bootNativeRenderEntry(options: {
  pageId?: string
  renderer: TreeRenderer
}): void {
  const nativeWindow = window as NativeRenderWindow
  const handler = nativeWindow.webkit?.messageHandlers?.tinyRender
  if (!handler) throw new Error('tinyRender script message handler is missing')
  window.addEventListener('error', (event) => {
    handler.postMessage({ type: 'error', message: String(event.message) })
  })
  window.addEventListener('unhandledrejection', (event) => {
    handler.postMessage({ type: 'error', message: String(event.reason) })
  })

  let listener: ((frame: TransportFrame) => void) | undefined
  const pending: string[] = []
  let disposed = false

  nativeWindow.__tinyRenderReceive = (raw: string) => {
    if (disposed) return
    if (!listener) {
      pending.push(raw)
      return
    }
    try {
      listener(JSON.parse(raw) as TransportFrame)
    } catch (error) {
      console.error('[tiny native render] invalid frame', error)
    }
  }

  const transport: Transport = {
    send(frame) {
      if (disposed) return
      handler.postMessage({ type: 'frame', frame: JSON.stringify(frame) })
    },
    close() {
      disposed = true
      listener = undefined
      pending.length = 0
    },
    onFrame(next) {
      listener = next
      while (pending.length > 0) {
        const raw = pending.shift()!
        try {
          next(JSON.parse(raw) as TransportFrame)
        } catch (error) {
          console.error('[tiny native render] invalid queued frame', error)
        }
      }
      return () => {
        if (listener === next) listener = undefined
      }
    },
    sendSync() {
      throw new Error('The native render transport has no synchronous path')
    },
  }

  try {
    installHostBridge(transport)
    const connection = connectHostBridge({
      localRole: 'render',
      peerRole: 'host',
      capabilities: { role: 'render', mode: 'tree' },
    })
    const runtime = bootTreeThread({
      connection,
      renderer: options.renderer,
      ...(options.pageId ? { initialPageId: options.pageId } : {}),
    })
    installPageLifecycleBridge(runtime.connection)
    handler.postMessage({ type: 'ready', pageId: options.pageId ?? null })
  } catch (error) {
    handler.postMessage({ type: 'error', message: String(error) })
  }
}

const params = new URLSearchParams(window.location.search)
const appId = params.get('app') ?? ''
const assetsBase = new URL(
  `../apps/${encodeURIComponent(appId)}/assets/`,
  window.location.href,
).href

installRemoteCanvas()

const hostEvents = createRenderHostEventBus()
// The iOS render WebView uses the native input proxy rather than WKWebView's
// DOM keyboard. Seed the capability before the tree mounts so components do
// not race the asynchronous host-event channel during attachment.
hostEvents.emit('keyboardMode', { native: true })
;(window as NativeRenderWindow).__tinyRenderHostEvent = (event) => {
  if (typeof event?.name !== 'string' || event.name.length === 0) return
  hostEvents.emit(event.name, event.payload)
}

const entry = createGlassRenderEntry({
  hostEvents: hostEvents.source,
  textInputHost: 'native',
  container: document.getElementById('app') ?? document.body,
  resolveAssetUrl: (src, sourcePath) => {
    const reference = resolveAssetReference(sourcePath || '', src)
    if (!reference) return undefined
    return assetsBase
      + reference.path.split('/').map(encodeURIComponent).join('/')
      + reference.suffix
  },
})

entry.prepare?.()
const renderer = entry.createRenderer()
bootNativeRenderEntry({
  pageId: params.get('pageId') ?? undefined,
  renderer,
})
