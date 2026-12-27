import type { NativeWorkletHost } from '@tiny-devkit/manifest'
import type { NodeOperation, SkylineNativeBackend } from '@tiny-devkit/runtime'
import {
  loadDesktopSkylineAddon,
  type TinyDesktopNativeAddon,
} from '@tiny-devkit/desktop-skyline-embedder'
import type {
  DesktopSkylineFrameNotice,
  DesktopSkylinePointerPayload,
} from '../shared/protocol.js'
import { SharedFrameStore } from './shm-frame-store.js'
import { DesktopWorkletVmEvaluator } from './worklet-vm.js'

export type SkylineSceneStyleInput = {
  path: string
  content?: string
  bincodeBase64?: string
  scopeId?: number
}

export type SkylineWorkerCommand =
  | { type: 'ensurePage'; pageId: string; width: number; height: number; dpr: number }
  | { type: 'resize'; width: number; height: number; dpr: number }
  | { type: 'focusPage'; pageId: string }
  | { type: 'destroyPage'; pageId: string }
  | { type: 'pointer'; payload: DesktopSkylinePointerPayload }
  | { type: 'textInput'; jsonPayload: string }
  | { type: 'inspectPoint'; pageId: string; x: number; y: number }
  | { type: 'setHighlight'; pageId: string; nodeId: number; visible: boolean }
  | { type: 'applyScene'; pageId: string; styles: SkylineSceneStyleInput[]; opsJson: string }
  | { type: 'drainEvents' }
  | { type: 'drainSlivers' }
  | { type: 'dispose' }

/**
 * Manages the desktop Skyline offscreen session inside Electron's `utilityProcess`:
 * - loads `@tiny-devkit/desktop-skyline-embedder`'s Rust N-API addon when available;
 * - owns the double-buffered `"TSFM"` `SharedFrameStore`;
 * - exposes `SkylineNativeBackend` and `NativeWorkletHost` directly over Rust;
 * - emits `frameReady` notices whenever Flutter publishes a new frame.
 */
export class DesktopSkylineWorkerHost {
  readonly frameStore: SharedFrameStore
  readonly addon: TinyDesktopNativeAddon | null
  readonly sessionId: number
  readonly windowId: number
  readonly hasFlutterEngine: boolean
  readonly workletVm = new DesktopWorkletVmEvaluator()

  private frameId = 0
  private activeSlot = 0
  private width = 375
  private height = 812
  private dpr = 2
  private activePageId: string | null = null
  private nextNumericPageId = 1
  private readonly pageIds = new Map<string, number>()
  private readonly createdPages = new Set<number>()

  constructor(
    private readonly emitNotice: (notice: DesktopSkylineFrameNotice) => void,
    options: {
      shmDir?: string
      maxWidth?: number
      maxHeight?: number
      addon?: TinyDesktopNativeAddon | null
      engineLibPath?: string
      flutterAssetsPath?: string
      icuDataPath?: string
    } = {},
  ) {
    this.frameStore = new SharedFrameStore({
      shmDir: options.shmDir,
      maxWidth: options.maxWidth,
      maxHeight: options.maxHeight,
    })

    this.addon = options.addon === undefined ? loadDesktopSkylineAddon() : options.addon
    const engineLibPath = options.engineLibPath ?? process.env.TINY_FLUTTER_ENGINE_LIB ?? ''
    const flutterAssetsPath = options.flutterAssetsPath ?? process.env.TINY_FLUTTER_ASSETS ?? ''
    const icuDataPath = options.icuDataPath ?? process.env.TINY_FLUTTER_ICU_DATA ?? ''
    this.hasFlutterEngine = Boolean(this.addon && engineLibPath && flutterAssetsPath)
    if (this.addon) {
      this.sessionId = this.addon.createSession(
        this.width,
        this.height,
        this.dpr,
        this.frameStore.shmPath,
        engineLibPath,
        flutterAssetsPath,
        icuDataPath,
      )
      this.windowId = this.sessionId > 0 ? this.addon.windowIdOf(this.sessionId) : 0
    } else {
      this.sessionId = 0
      this.windowId = 0
    }
  }

  get shmPath(): string {
    return this.frameStore.shmPath
  }

  get slotCapacityBytes(): number {
    return this.frameStore.slotCapacityBytes
  }

  getActivePageId(): string | null {
    return this.activePageId
  }

  numericPageId(pageId: string): number {
    let id = this.pageIds.get(pageId)
    if (!id) {
      id = this.nextNumericPageId++
      this.pageIds.set(pageId, id)
    }
    return id
  }

  private ensureRustPage(pageId: string, width = this.width, height = this.height, dpr = this.dpr): number {
    const pid = this.numericPageId(pageId)
    if (this.addon && this.windowId > 0 && !this.createdPages.has(pid)) {
      this.addon.createPage(this.windowId, pid, width, height, dpr)
      this.createdPages.add(pid)
    }
    return pid
  }

  /** Build a zero-Bridge `@tiny-devkit/runtime` `SkylineNativeBackend` wired directly to Rust. */
  createNativeBackend(): SkylineNativeBackend | null {
    const addon = this.addon
    if (!addon || this.windowId === 0) return null
    const winId = this.windowId
    return {
      ensurePage: (pageId, width, height, dpr) => {
        this.ensureRustPage(pageId, width, height, dpr)
      },
      destroyPage: (pageId) => {
        const pid = this.pageIds.get(pageId)
        if (pid) {
          addon.destroyPage(winId, pid)
          this.pageIds.delete(pageId)
          this.createdPages.delete(pid)
        }
      },
      clearStyleSheets: (pageId) => {
        addon.clearStyleSheets(winId, this.numericPageId(pageId))
      },
      appendSourceStylesheet: (pageId, stylePath, content, scopeId = 0) => {
        addon.appendSourceStylesheet(winId, this.numericPageId(pageId), stylePath, content, scopeId)
      },
      appendBincodeStylesheet: (pageId, stylePath, bincode, scopeId = 0) => {
        addon.appendBincodeStylesheet(winId, this.numericPageId(pageId), stylePath, bincode, scopeId)
      },
      applyOperations: (pageId, ops: readonly NodeOperation[]) => {
        addon.applyOpsJson(winId, this.numericPageId(pageId), JSON.stringify(ops))
      },
      flush: () => {
        if (!this.hasFlutterEngine) {
          addon.beginFrame(winId, Math.round(performance.now() * 1000))
        }
      },
    }
  }

  /** Build a `@tiny-devkit/api` `NativeWorkletHost` executing Worklets on Rust VSync. */
  createNativeWorkletHost(): NativeWorkletHost | null {
    const addon = this.addon
    if (!addon || this.windowId === 0) return null
    const winId = this.windowId
    return {
      createShared: (initialValue) => addon.workletCreateShared(winId, JSON.stringify(initialValue ?? 0)),
      getShared: (sharedId) => {
        try {
          return JSON.parse(addon.workletGetSharedJson(winId, sharedId))
        } catch {
          return 0
        }
      },
      setShared: (sharedId, value) => {
        addon.workletSetSharedJson(winId, sharedId, JSON.stringify(value ?? null))
      },
      startAnimation: (sharedId, spec) => {
        addon.workletStartAnimationJson(winId, sharedId, JSON.stringify(spec))
      },
      cancelAnimation: (sharedId) => {
        addon.workletCancelAnimation(winId, sharedId)
      },
      registerStyleMapper: (params) => addon.workletRegisterMapper(
        winId,
        this.numericPageId(params.pageId),
        params.nodeId,
        params.deps,
        params.workletHash,
        params.asString,
        params.closureJson,
      ),
      unregisterStyleMapper: (mapperId) => {
        addon.workletUnregisterMapper(winId, mapperId)
      },
      registerEventBinding: (params) => {
        addon.workletRegisterEventBinding(
          winId,
          this.numericPageId(params.pageId),
          params.nodeId,
          params.eventName,
          params.workletHash,
          params.asString,
          params.closureJson,
        )
      },
      unregisterEventBinding: (params) => {
        addon.workletUnregisterEventBinding(
          winId,
          this.numericPageId(params.pageId),
          params.nodeId,
          params.eventName,
        )
      },
    }
  }

  setTextureId(pageId: string, nodeStrId: string, textureId: number): boolean {
    if (!this.addon || this.windowId === 0) return false
    const pid = this.pageIds.get(pageId)
    if (!pid) return false
    return this.addon.setTextureId(this.windowId, pid, nodeStrId, textureId) > 0
  }

  drainEvents(): unknown[] {
    if (!this.addon || this.windowId === 0) return []
    try {
      const parsed = JSON.parse(this.addon.drainEventsJson(this.windowId))
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  drainSliverRequests(): unknown[] {
    if (!this.addon || this.windowId === 0) return []
    try {
      const parsed = JSON.parse(this.addon.drainSliverRequestsJson(this.windowId))
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  applyScene(pageId: string, styles: SkylineSceneStyleInput[], opsJson: string): boolean {
    if (!this.addon || this.windowId === 0) return false
    const pid = this.ensureRustPage(pageId, this.width, this.height, this.dpr)
    this.addon.clearStyleSheets(this.windowId, pid)
    for (const sheet of styles) {
      const scope = sheet.scopeId ?? 0
      if (sheet.bincodeBase64) {
        const bytes = Buffer.from(sheet.bincodeBase64, 'base64')
        this.addon.appendBincodeStylesheet(this.windowId, pid, sheet.path, bytes, scope)
      } else if (sheet.content !== undefined) {
        this.addon.appendSourceStylesheet(this.windowId, pid, sheet.path, sheet.content, scope)
      }
    }
    this.addon.applyOpsJson(this.windowId, pid, opsJson)
    if (!this.hasFlutterEngine) {
      this.addon.beginFrame(this.windowId, Math.round(performance.now() * 1000))
    }
    return true
  }

  /** Poll the shared-memory `"TSFM"` header written by Flutter Engine and emit `frameReady` if advanced. */
  pollSharedFrameNotice(): DesktopSkylineFrameNotice | null {
    const header = this.frameStore.readHeader()
    if (!header || header.frameId === 0 || header.frameId <= this.frameId) {
      return null
    }
    this.frameId = header.frameId
    this.activeSlot = header.activeSlot
    const notice: DesktopSkylineFrameNotice = {
      sessionId: this.sessionId || 1,
      shmPath: this.shmPath,
      slotCapacityBytes: this.slotCapacityBytes,
      frameId: header.frameId,
      width: header.width,
      height: header.height,
    }
    this.emitNotice(notice)
    return notice
  }

  inspectPoint(
    pageId: string,
    x: number,
    y: number,
  ): { nodeId: string; rect?: { left: number; top: number; width: number; height: number } } | null {
    if (!this.addon || this.windowId === 0) return null
    const pid = this.pageIds.get(pageId)
    if (!pid) return null
    try {
      const hit = JSON.parse(this.addon.hitTestJson(this.windowId, pid, x, y)) as {
        targetId?: string
        rect?: { left: number; top: number; width: number; height: number }
      } | null
      if (!hit || !hit.targetId) return null
      return { nodeId: hit.targetId, ...(hit.rect ? { rect: hit.rect } : {}) }
    } catch {
      return null
    }
  }

  handleCommand(cmd: SkylineWorkerCommand): { shmPath: string; slotCapacityBytes: number } {
    switch (cmd.type) {
      case 'ensurePage':
        this.width = Math.max(1, Math.round(cmd.width))
        this.height = Math.max(1, Math.round(cmd.height))
        this.dpr = cmd.dpr > 0 ? cmd.dpr : 2
        this.ensureRustPage(cmd.pageId, this.width, this.height, this.dpr)
        this.activePageId = cmd.pageId
        break
      case 'focusPage':
        this.ensureRustPage(cmd.pageId, this.width, this.height, this.dpr)
        this.activePageId = cmd.pageId
        break
      case 'resize':
        this.width = Math.max(1, Math.round(cmd.width))
        this.height = Math.max(1, Math.round(cmd.height))
        this.dpr = cmd.dpr > 0 ? cmd.dpr : this.dpr
        if (this.addon && this.sessionId > 0) {
          this.addon.resizeSession(this.sessionId, this.width, this.height, this.dpr)
        }
        break
      case 'pointer':
        if (this.addon && this.sessionId > 0) {
          const p = cmd.payload
          this.addon.sendPointer(
            this.sessionId,
            p.phase,
            p.x,
            p.y,
            p.scrollDx,
            p.scrollDy,
            p.signalKind,
            p.timestampUs,
          )
        }
        break
      case 'textInput':
        if (this.addon && this.sessionId > 0) {
          this.addon.sendTextInput(this.sessionId, cmd.jsonPayload)
        }
        break
      case 'setHighlight': {
        const pid = this.pageIds.get(cmd.pageId)
        if (pid && this.addon && this.windowId > 0) {
          // Encode a 1-op TSRO v1 SetInspectorHighlight (0x50) frame when needed.
          const buf = new Uint8Array(12 + 6)
          buf.set([0x54, 0x53, 0x52, 0x4f], 0)
          const view = new DataView(buf.buffer)
          view.setUint16(4, 1, true)
          view.setUint16(6, 0, true)
          view.setUint32(8, 1, true)
          buf[12] = 0x50
          view.setUint32(13, cmd.nodeId >>> 0, true)
          buf[17] = cmd.visible ? 1 : 0
          const ext = this.addon as unknown as {
            enqueueRenderOps?: (w: number, p: number, bytes: Uint8Array) => void
          }
          ext.enqueueRenderOps?.(this.windowId, pid, buf)
        }
        break
      }
      case 'destroyPage': {
        const pid = this.pageIds.get(cmd.pageId)
        this.pageIds.delete(cmd.pageId)
        if (this.activePageId === cmd.pageId) this.activePageId = null
        if (pid) {
          this.createdPages.delete(pid)
          if (this.addon && this.windowId > 0) {
            this.addon.destroyPage(this.windowId, pid)
          }
        }
        break
      }
      case 'applyScene':
        this.applyScene(cmd.pageId, cmd.styles, cmd.opsJson)
        break
      case 'dispose':
        this.dispose()
        break
      default:
        break
    }
    return { shmPath: this.shmPath, slotCapacityBytes: this.slotCapacityBytes }
  }

  /** Publish an RGBA8888 frame into the ping-pong shared memory file and notify Renderer. */
  publishFrame(rgba: Uint8Array, width: number, height: number): number {
    const writeSlot = 1 - this.activeSlot
    const nextFrameId = this.frameId + 1
    if (!this.frameStore.writeFrame(rgba, width, height, writeSlot, nextFrameId)) {
      return this.frameId
    }
    this.activeSlot = writeSlot
    this.frameId = nextFrameId
    this.emitNotice({
      sessionId: this.sessionId || 1,
      shmPath: this.shmPath,
      slotCapacityBytes: this.slotCapacityBytes,
      frameId: nextFrameId,
      width,
      height,
    })
    return nextFrameId
  }

  getDimensions(): { width: number; height: number; dpr: number } {
    return { width: this.width, height: this.height, dpr: this.dpr }
  }

  dispose(): void {
    if (this.addon && this.sessionId > 0) {
      this.addon.destroySession(this.sessionId)
    }
    this.pageIds.clear()
    this.createdPages.clear()
    this.frameStore.dispose()
  }
}
