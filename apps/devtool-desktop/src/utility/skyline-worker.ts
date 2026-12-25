import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import type { NativeWorkletHost } from '@tiny/api'
import type { NodeOperation, SkylineNativeBackend } from '@tiny/runtime'
import {
  SHARED_FRAME_HEADER_BYTES,
  encodeSharedFrameHeader,
  type DesktopSkylineFrameNotice,
  type DesktopSkylinePointerPayload,
} from '../shared/protocol'
import {
  loadDesktopSkylineAddon,
  type TinyDesktopNativeAddon,
} from '@tiny/desktop-skyline-embedder'

export type SkylineWorkerCommand =
  | { type: 'ensurePage'; pageId: string; width: number; height: number; dpr: number }
  | { type: 'resize'; width: number; height: number; dpr: number }
  | { type: 'focusPage'; pageId: string }
  | { type: 'destroyPage'; pageId: string }
  | { type: 'pointer'; payload: DesktopSkylinePointerPayload }
  | { type: 'textInput'; jsonPayload: string }
  | { type: 'inspectPoint'; pageId: string; x: number; y: number }
  | { type: 'setHighlight'; pageId: string; nodeId: number; visible: boolean }
  | { type: 'dispose' }

/**
 * Isolated Worklet JS evaluator running inside the Electron `utilityProcess`
 * via `node:vm` (desktop counterpart to iOS `SkylineWorkletJSCoreEngine`).
 */
export class DesktopWorkletVmEvaluator {
  private readonly context = vm.createContext({
    _WORKLET: true,
    Math,
    Number,
    String,
    Boolean,
    Object,
    Array,
    JSON,
    Date,
  })
  private readonly compiled = new Map<number, (jsThis: { _closure: Record<string, unknown> }) => unknown>()

  evaluate(workletHash: number, asString: string, closureJson: string): string | null {
    let fn = this.compiled.get(workletHash)
    if (!fn) {
      const script = new vm.Script(`(function(jsThis){ return (${asString}).call(jsThis); })`)
      fn = script.runInContext(this.context) as (jsThis: { _closure: Record<string, unknown> }) => unknown
      this.compiled.set(workletHash, fn)
    }
    const closure = closureJson ? (JSON.parse(closureJson) as Record<string, unknown>) : {}
    const res = fn({ _closure: closure })
    return res && typeof res === 'object' ? JSON.stringify(res) : null
  }
}

/**
 * Manages the desktop Skyline offscreen session inside Electron's `utilityProcess`:
 * - loads the real Rust `tiny_desktop_skyline_embedder.node` addon when built;
 * - allocates a double-buffered `"TSFM"` shared frame file;
 * - creates a `SkylineNativeBackend` and `NativeWorkletHost` directly over the
 *   Rust session so `@tiny/runtime`'s Service thread drives Skyline with zero JSON Bridge;
 * - notifies the Renderer whenever a new frame is published.
 */
export class DesktopSkylineWorkerHost {
  readonly shmPath: string
  readonly slotCapacityBytes: number
  readonly addon: TinyDesktopNativeAddon | null
  readonly sessionId: number
  readonly windowId: number
  readonly workletVm = new DesktopWorkletVmEvaluator()

  private frameId = 0
  private activeSlot = 0
  private width = 375
  private height = 812
  private dpr = 2
  private nextNumericPageId = 1
  private readonly pageIds = new Map<string, number>()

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
    const dir = options.shmDir ?? path.join(os.tmpdir(), 'tiny-devtool-desktop')
    fs.mkdirSync(dir, { recursive: true })
    const maxW = options.maxWidth ?? 1200
    const maxH = options.maxHeight ?? 2400
    this.slotCapacityBytes = maxW * maxH * 4
    this.shmPath = path.join(dir, `skyline-shm-${process.pid}-${Date.now()}.bin`)

    const fd = fs.openSync(this.shmPath, 'w+')
    try {
      const header = encodeSharedFrameHeader({
        version: 1,
        frameId: 0,
        activeSlot: 0,
        width: 0,
        height: 0,
      })
      fs.writeSync(fd, header, 0, header.byteLength, 0)
      fs.ftruncateSync(fd, SHARED_FRAME_HEADER_BYTES + this.slotCapacityBytes * 2)
    } finally {
      fs.closeSync(fd)
    }

    this.addon = options.addon === undefined ? loadDesktopSkylineAddon() : options.addon
    if (this.addon) {
      this.sessionId = this.addon.createSession(
        this.width,
        this.height,
        this.dpr,
        this.shmPath,
        options.engineLibPath ?? process.env.TINY_FLUTTER_ENGINE_LIB ?? '',
        options.flutterAssetsPath ?? process.env.TINY_FLUTTER_ASSETS ?? '',
        options.icuDataPath ?? process.env.TINY_FLUTTER_ICU_DATA ?? '',
      )
      this.windowId = this.sessionId > 0 ? this.addon.windowIdOf(this.sessionId) : 0
    } else {
      this.sessionId = 0
      this.windowId = 0
    }
  }

  numericPageId(pageId: string): number {
    let id = this.pageIds.get(pageId)
    if (!id) {
      id = this.nextNumericPageId++
      this.pageIds.set(pageId, id)
    }
    return id
  }

  /** Build a zero-Bridge `@tiny/runtime` `SkylineNativeBackend` wired directly to Rust. */
  createNativeBackend(): SkylineNativeBackend | null {
    const addon = this.addon
    if (!addon || this.windowId === 0) return null
    const winId = this.windowId
    return {
      ensurePage: (pageId, width, height, dpr) => {
        const pid = this.numericPageId(pageId)
        addon.createPage(winId, pid, width, height, dpr)
      },
      destroyPage: (pageId) => {
        const pid = this.pageIds.get(pageId)
        if (pid) {
          addon.destroyPage(winId, pid)
          this.pageIds.delete(pageId)
        }
      },
      clearStyleSheets: (pageId) => {
        const pid = this.numericPageId(pageId)
        addon.clearStyleSheets(winId, pid)
      },
      appendSourceStylesheet: (pageId, stylePath, content, scopeId = 0) => {
        const pid = this.numericPageId(pageId)
        addon.appendSourceStylesheet(winId, pid, stylePath, content, scopeId)
      },
      appendBincodeStylesheet: (pageId, stylePath, bincode, scopeId = 0) => {
        const pid = this.numericPageId(pageId)
        addon.appendBincodeStylesheet(winId, pid, stylePath, bincode, scopeId)
      },
      applyOperations: (pageId, ops: readonly NodeOperation[]) => {
        const pid = this.numericPageId(pageId)
        addon.applyOpsJson(winId, pid, JSON.stringify(ops))
      },
      flush: () => {
        addon.beginFrame(winId, Math.round(performance.now() * 1000))
      },
    }
  }

  /** Build a `@tiny/api` `NativeWorkletHost` executing Worklets on Rust VSync. */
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
      registerStyleMapper: (params) => {
        const pid = this.numericPageId(params.pageId)
        return addon.workletRegisterMapper(
          winId,
          pid,
          params.nodeId,
          params.deps,
          params.workletHash,
          params.asString,
          params.closureJson,
        )
      },
      unregisterStyleMapper: (mapperId) => {
        addon.workletUnregisterMapper(winId, mapperId)
      },
    }
  }

  inspectPoint(pageId: string, x: number, y: number): { nodeId: string; rect?: { left: number; top: number; width: number; height: number } } | null {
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
      case 'ensurePage': {
        this.width = Math.max(1, Math.round(cmd.width))
        this.height = Math.max(1, Math.round(cmd.height))
        this.dpr = cmd.dpr > 0 ? cmd.dpr : 2
        const pid = this.numericPageId(cmd.pageId)
        if (this.addon && this.windowId > 0) {
          this.addon.createPage(this.windowId, pid, this.width, this.height, this.dpr)
        }
        break
      }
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
      case 'destroyPage': {
        const pid = this.pageIds.get(cmd.pageId)
        this.pageIds.delete(cmd.pageId)
        if (pid && this.addon && this.windowId > 0) {
          this.addon.destroyPage(this.windowId, pid)
        }
        break
      }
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
    const expected = width * height * 4
    if (expected <= 0 || rgba.byteLength < expected || expected > this.slotCapacityBytes) {
      return this.frameId
    }
    const writeSlot = 1 - this.activeSlot
    const pixelOffset = SHARED_FRAME_HEADER_BYTES + writeSlot * this.slotCapacityBytes
    const nextFrameId = this.frameId + 1
    const header = encodeSharedFrameHeader({
      version: 1,
      frameId: nextFrameId,
      activeSlot: writeSlot,
      width,
      height,
    })

    const fd = fs.openSync(this.shmPath, 'r+')
    try {
      fs.writeSync(fd, rgba, 0, expected, pixelOffset)
      fs.writeSync(fd, header, 0, header.byteLength, 0)
    } finally {
      fs.closeSync(fd)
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
    try {
      if (fs.existsSync(this.shmPath)) fs.unlinkSync(this.shmPath)
    } catch {
      // Ignore cleanup race.
    }
  }
}

const parentPort = (process as unknown as {
  parentPort?: {
    on(event: 'message', listener: (e: { data: SkylineWorkerCommand }) => void): void
    postMessage(msg: unknown): void
  }
}).parentPort

if (parentPort) {
  const host = new DesktopSkylineWorkerHost((notice) => {
    parentPort.postMessage({ type: 'frameReady', notice })
  })
  parentPort.on('message', (event) => {
    if (event.data.type === 'inspectPoint') {
      const hit = host.inspectPoint(event.data.pageId, event.data.x, event.data.y)
      parentPort.postMessage({ type: 'inspectResult', hit })
      return
    }
    const info = host.handleCommand(event.data)
    parentPort.postMessage({ type: 'ack', info })
  })
}
