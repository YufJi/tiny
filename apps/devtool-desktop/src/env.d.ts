declare module '@tiny-devkit/devtool-simulator' {
  export type SimulatorRect = {
    x: number
    y: number
    width: number
    height: number
  }

  export type SimulatorSurfaceLayout = {
    screen: SimulatorRect
    content: SimulatorRect
    scale: number
    devicePixelRatio: number
  }

  export interface SimulatorRuntimePort {
    ensurePage(pageId: string, url: string): Promise<void>
    updateSurfaceLayout(layout: SimulatorSurfaceLayout): void | Promise<void>
    focusPage(pageId: string): void | Promise<void>
    sendHostEvent(name: string, payload?: unknown, pageId?: string): boolean
    emitGlobalEvent(name: string, payload?: unknown): void
    destroyPage(pageId: string): void | Promise<void>
    dispose(): void | Promise<void>
  }
}
