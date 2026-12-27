import type { DesktopRendererKind, TinyDesktopBridge } from '../shared/protocol.js'
import { SkylineWebGLSurface } from './skyline-webgl-surface.js'
import { DesktopHybridRuntimePort } from './desktop-runtime-port.js'

declare global {
  interface Window {
    tinyDesktop?: TinyDesktopBridge
    __TINY_DESKTOP_PORT__?: DesktopHybridRuntimePort
  }
}

export interface DesktopRendererShellOptions {
  mountElement: HTMLElement
  devtoolUrl?: string
  resolveRenderer?: (pageId: string, url: string) => DesktopRendererKind
}

/**
 * Mounts the desktop DevTools shell inside the Electron Renderer window:
 * - hosts the shared `apps/devtool` React workbench UI (via embedded iframe/module)
 * - mounts the `SkylineWebGLSurface` inside the simulator viewport
 * - registers `window.__TINY_DESKTOP_PORT__` (`DesktopHybridRuntimePort`) so
 *   `@tiny-devkit/devtool-simulator` drives both WebView (`WebContentsView`) and
 *   Skyline (`SkylineWebGLSurface`) pages seamlessly.
 */
export function mountDesktopDevtoolsShell(
  options: DesktopRendererShellOptions,
): DesktopHybridRuntimePort | null {
  const bridge = window.tinyDesktop
  if (!bridge) return null

  const root = options.mountElement
  const surfaceHost = root.ownerDocument.createElement('div')
  surfaceHost.dataset.tinyDesktopSkylineHost = 'true'
  surfaceHost.style.position = 'relative'
  surfaceHost.style.width = '100%'
  surfaceHost.style.height = '100%'
  root.appendChild(surfaceHost)

  const skylineSurface = new SkylineWebGLSurface(surfaceHost, bridge.skyline)
  const port = new DesktopHybridRuntimePort(
    bridge,
    skylineSurface,
    options.resolveRenderer ?? ((_id, url) => (url.startsWith('skyline://') ? 'skyline' : 'webview')),
  )
  window.__TINY_DESKTOP_PORT__ = port

  if (options.devtoolUrl) {
    const frame = root.ownerDocument.createElement('iframe')
    frame.src = options.devtoolUrl
    frame.style.position = 'absolute'
    frame.style.inset = '0'
    frame.style.width = '100%'
    frame.style.height = '100%'
    frame.style.border = '0'
    root.insertBefore(frame, surfaceHost)
  }

  return port
}
