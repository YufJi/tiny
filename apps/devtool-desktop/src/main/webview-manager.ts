import type { SimulatorSurfaceLayout } from '@tiny-devkit/devtool-simulator'

export type ElectronRect = {
  x: number
  y: number
  width: number
  height: number
}

export interface WebContentsViewLike {
  webContents: {
    loadURL(url: string): Promise<void> | void
    close?(): void
  }
  setBounds(bounds: ElectronRect): void
  setVisible(visible: boolean): void
}

export interface ContentViewHostLike {
  addChildView(view: WebContentsViewLike): void
  removeChildView(view: WebContentsViewLike): void
}

/**
 * Manages per-page Electron `WebContentsView` surfaces for WebView-rendered
 * mini-program pages inside the desktop simulator shell.
 *
 * When a Skyline page takes foreground, `hideAll()` hides every WebContentsView
 * so the renderer window's Skyline WebGL `<canvas>` sits cleanly on top with
 * full React DevTools overlay compositing.
 */
export class DesktopWebViewManager {
  private readonly pages = new Map<string, WebContentsViewLike>()
  private activePageId: string | null = null
  private lastLayout: SimulatorSurfaceLayout | null = null

  constructor(
    private readonly host: ContentViewHostLike,
    private readonly createView: () => WebContentsViewLike,
  ) {}

  async ensurePage(pageId: string, url: string): Promise<void> {
    const existing = this.pages.get(pageId)
    if (existing) {
      return
    }
    const view = this.createView()
    this.pages.set(pageId, view)
    this.host.addChildView(view)
    view.setVisible(false)
    if (this.lastLayout) {
      view.setBounds(toContentBounds(this.lastLayout))
    }
    await view.webContents.loadURL(url)
  }

  updateLayout(layout: SimulatorSurfaceLayout): void {
    this.lastLayout = layout
    const bounds = toContentBounds(layout)
    for (const view of this.pages.values()) {
      view.setBounds(bounds)
    }
  }

  focusPage(pageId: string): void {
    this.activePageId = pageId
    for (const [id, view] of this.pages.entries()) {
      view.setVisible(id === pageId)
    }
  }

  hideAll(): void {
    this.activePageId = null
    for (const view of this.pages.values()) {
      view.setVisible(false)
    }
  }

  destroyPage(pageId: string): void {
    const view = this.pages.get(pageId)
    if (!view) return
    this.pages.delete(pageId)
    if (this.activePageId === pageId) this.activePageId = null
    view.setVisible(false)
    this.host.removeChildView(view)
    view.webContents.close?.()
  }

  dispose(): void {
    for (const id of [...this.pages.keys()]) {
      this.destroyPage(id)
    }
  }

  getActivePageId(): string | null {
    return this.activePageId
  }

  getPageIds(): string[] {
    return [...this.pages.keys()]
  }
}

function toContentBounds(layout: SimulatorSurfaceLayout): ElectronRect {
  return {
    x: Math.round(layout.content.x),
    y: Math.round(layout.content.y),
    width: Math.max(1, Math.round(layout.content.width)),
    height: Math.max(1, Math.round(layout.content.height)),
  }
}
