import type { SimulatorRuntimePort, SimulatorSurfaceLayout } from '@tiny-devkit/devtool-simulator'
import type { DesktopRendererKind, TinyDesktopBridge } from '../shared/protocol.js'

export interface SkylineSurfaceController {
  setSharedMemoryTarget(shmPath: string, slotCapacityBytes: number): void
  setActivePage(pageId: string): void
  setScale(scale: number): void
  setVisible(visible: boolean): void
  dispose(): void
}

/**
 * Unified desktop `SimulatorRuntimePort` seamlessly routing each mini-program
 * page to either:
 * - Electron `WebContentsView` (`renderer === 'webview'`), or
 * - Headless Flutter Embedder + WebGL `<canvas>` (`renderer === 'skyline'`).
 *
 * Ensures mixed WebView <-> Skyline navigation stacks share the exact same
 * `@tiny-devkit/devtool-simulator` device chrome, safe-area scaling, tabBar, and
 * WXML Elements inspection surface.
 */
export class DesktopHybridRuntimePort implements SimulatorRuntimePort {
  private readonly pageRenderers = new Map<string, DesktopRendererKind>()
  private activePageId: string | null = null
  private lastLayout: SimulatorSurfaceLayout = {
    screen: { x: 0, y: 0, width: 375, height: 812 },
    content: { x: 0, y: 88, width: 375, height: 724 },
    scale: 1,
    devicePixelRatio: 2,
  }

  constructor(
    private readonly bridge: TinyDesktopBridge,
    private readonly skylineSurface: SkylineSurfaceController,
    private readonly resolveRenderer: (pageId: string, url: string) => DesktopRendererKind,
    private readonly onHostEvent?: (name: string, payload?: unknown, pageId?: string) => boolean,
    private readonly onGlobalEvent?: (name: string, payload?: unknown) => void,
  ) {}

  async ensurePage(pageId: string, url: string): Promise<void> {
    const kind = this.resolveRenderer(pageId, url)
    this.pageRenderers.set(pageId, kind)
    if (kind === 'skyline') {
      const info = await this.bridge.skyline.ensurePage(
        pageId,
        this.lastLayout.content.width,
        this.lastLayout.content.height,
        this.lastLayout.devicePixelRatio,
      )
      this.skylineSurface.setSharedMemoryTarget(info.shmPath, info.slotCapacityBytes)
    } else {
      await this.bridge.webview.ensurePage(pageId, url)
    }
  }

  async updateSurfaceLayout(layout: SimulatorSurfaceLayout): Promise<void> {
    this.lastLayout = layout
    this.skylineSurface.setScale(layout.scale)
    await Promise.all([
      this.bridge.webview.updateLayout(layout),
      this.bridge.skyline.resize(
        layout.content.width,
        layout.content.height,
        layout.devicePixelRatio,
      ),
    ])
  }

  async focusPage(pageId: string): Promise<void> {
    this.activePageId = pageId
    const kind = this.pageRenderers.get(pageId) ?? 'webview'
    if (kind === 'skyline') {
      await this.bridge.webview.hideAll()
      await this.bridge.skyline.focusPage(pageId)
      this.skylineSurface.setActivePage(pageId)
      this.skylineSurface.setVisible(true)
    } else {
      this.skylineSurface.setVisible(false)
      await this.bridge.webview.focusPage(pageId)
    }
  }

  sendHostEvent(name: string, payload?: unknown, pageId?: string): boolean {
    return this.onHostEvent?.(name, payload, pageId ?? this.activePageId ?? undefined) ?? false
  }

  emitGlobalEvent(name: string, payload?: unknown): void {
    this.onGlobalEvent?.(name, payload)
  }

  async destroyPage(pageId: string): Promise<void> {
    const kind = this.pageRenderers.get(pageId)
    this.pageRenderers.delete(pageId)
    if (this.activePageId === pageId) {
      this.activePageId = null
      this.skylineSurface.setVisible(false)
    }
    if (kind === 'skyline') {
      await this.bridge.skyline.destroyPage(pageId)
    } else if (kind === 'webview') {
      await this.bridge.webview.destroyPage(pageId)
    }
  }

  highlightInspectorNode(pageId: string, nodeId: number, visible: boolean): void {
    if (this.pageRenderers.get(pageId) === 'skyline') {
      this.bridge.skyline.setHighlight(pageId, nodeId, visible)
    }
  }

  getActiveRenderer(): DesktopRendererKind | null {
    return this.activePageId ? (this.pageRenderers.get(this.activePageId) ?? null) : null
  }

  async dispose(): Promise<void> {
    for (const pageId of [...this.pageRenderers.keys()]) {
      await this.destroyPage(pageId)
    }
    this.skylineSurface.dispose()
  }
}
