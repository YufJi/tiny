import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import type { NativeWorkletHost } from '@tiny/api'
import type { NodeOperation, SkylineNativeBackend } from '@tiny/runtime'
import {
  SHARED_FRAME_HEADER_BYTES,
  decodeSharedFrameHeader,
  encodeSharedFrameHeader,
  type DesktopSkylineFrameNotice,
  type DesktopSkylinePointerPayload,
} from '../shared/protocol.js'
import {
  loadDesktopSkylineAddon,
  type TinyDesktopNativeAddon,
} from '@tiny/desktop-skyline-embedder'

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

function wrapWorkletClosure(
  obj: unknown,
  updates: Record<string, unknown>,
): unknown {
  if (!obj || typeof obj !== 'object') return obj
  const rec = obj as Record<string, unknown>
  if (typeof rec.__tinySharedId === 'number') {
    const sid = rec.__tinySharedId
    let current = rec.value
    const proxy: Record<string, unknown> = { __tinySharedId: sid }
    Object.defineProperty(proxy, 'value', {
      enumerable: true,
      get: () => current,
      set: (next: unknown) => {
        current = next
        updates[String(sid)] = next
      },
    })
    return proxy
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => wrapWorkletClosure(item, updates))
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(rec)) {
    out[k] = wrapWorkletClosure(v, updates)
  }
  return out
}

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
  private readonly compiled = new Map<
    number,
    (jsThis: { _closure: Record<string, unknown> }, evt?: unknown) => unknown
  >()

  evaluate(workletHash: number, asString: string, closureJson: string): string | null {
    let fn = this.compiled.get(workletHash)
    if (!fn) {
      const script = new vm.Script(`(function(jsThis, evt){ return (${asString}).call(jsThis, evt); })`)
      fn = script.runInContext(this.context) as (
        jsThis: { _closure: Record<string, unknown> },
        evt?: unknown,
      ) => unknown
      this.compiled.set(workletHash, fn)
    }
    const parsed = closureJson ? (JSON.parse(closureJson) as Record<string, unknown>) : {}
    const updates: Record<string, unknown> = {}
    if (parsed && typeof parsed === 'object' && 'event' in parsed && 'closure' in parsed) {
      const wrapped = wrapWorkletClosure(parsed.closure, updates) as Record<string, unknown>
      const rawEvt = (parsed.event && typeof parsed.event === 'object' ? parsed.event : {}) as Record<string, unknown>
      const res = fn({ _closure: wrapped }, { detail: rawEvt, ...rawEvt })
      if (Object.keys(updates).length > 0) {
        return JSON.stringify({ sharedUpdates: updates })
      }
      return res && typeof res === 'object' ? JSON.stringify(res) : null
    }
    const wrapped = wrapWorkletClosure(parsed, updates) as Record<string, unknown>
    const res = fn({ _closure: wrapped }, undefined)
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
  readonly hasFlutterEngine: boolean
  readonly workletVm = new DesktopWorkletVmEvaluator()

  private frameId = 0
  private activeSlot = 0
  private width = 375
  private height = 812
  private dpr = 2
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
    const engineLibPath = options.engineLibPath ?? process.env.TINY_FLUTTER_ENGINE_LIB ?? ''
    const flutterAssetsPath = options.flutterAssetsPath ?? process.env.TINY_FLUTTER_ASSETS ?? ''
    const icuDataPath = options.icuDataPath ?? process.env.TINY_FLUTTER_ICU_DATA ?? ''
    this.hasFlutterEngine = Boolean(this.addon && engineLibPath && flutterAssetsPath)
    if (this.addon) {
      this.sessionId = this.addon.createSession(
        this.width,
        this.height,
        this.dpr,
        this.shmPath,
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

  /** Build a zero-Bridge `@tiny/runtime` `SkylineNativeBackend` wired directly to Rust. */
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
        // When a real Flutter Engine is running, `applyOpsJson` already wakes Dart's
        // UI thread via `NativeCallable.listener` `schedule_frame`; never invoke
        // `beginFrame` from Node's thread onto a live Dart isolate.
        if (!this.hasFlutterEngine) {
          addon.beginFrame(winId, Math.round(performance.now() * 1000))
        }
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
      registerEventBinding: (params) => {
        const pid = this.numericPageId(params.pageId)
        addon.workletRegisterEventBinding(
          winId,
          pid,
          params.nodeId,
          params.eventName,
          params.workletHash,
          params.asString,
          params.closureJson,
        )
      },
      unregisterEventBinding: (params) => {
        const pid = this.numericPageId(params.pageId)
        addon.workletUnregisterEventBinding(winId, pid, params.nodeId, params.eventName)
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
    let fd: number
    try {
      fd = fs.openSync(this.shmPath, 'r')
    } catch {
      return null
    }
    try {
      const buf = new Uint8Array(SHARED_FRAME_HEADER_BYTES)
      if (fs.readSync(fd, buf, 0, SHARED_FRAME_HEADER_BYTES, 0) < SHARED_FRAME_HEADER_BYTES) {
        return null
      }
      const header = decodeSharedFrameHeader(buf)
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
    } finally {
      fs.closeSync(fd)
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
        this.ensureRustPage(cmd.pageId, this.width, this.height, this.dpr)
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
    on(event: 'message', listener: (e: { data: SkylineWorkerCommand & { rpcId?: number } }) => void): void
    postMessage(msg: unknown): void
  }
}).parentPort

if (parentPort) {
  const host = new DesktopSkylineWorkerHost((notice) => {
    parentPort.postMessage({ type: 'frameReady', notice })
  })
  const pollTimer = setInterval(() => {
    host.pollSharedFrameNotice()
  }, 16)
  pollTimer.unref?.()

  parentPort.on('message', (event) => {
    const cmd = event.data
    const rpcId = cmd.rpcId
    if (cmd.type === 'inspectPoint') {
      const hit = host.inspectPoint(cmd.pageId, cmd.x, cmd.y)
      parentPort.postMessage({ type: 'rpcReply', rpcId, result: hit })
      return
    }
    if (cmd.type === 'applyScene') {
      const ok = host.applyScene(cmd.pageId, cmd.styles, cmd.opsJson)
      parentPort.postMessage({ type: 'rpcReply', rpcId, result: { ok } })
      return
    }
    if (cmd.type === 'drainEvents') {
      parentPort.postMessage({ type: 'rpcReply', rpcId, result: host.drainEvents() })
      return
    }
    if (cmd.type === 'drainSlivers') {
      parentPort.postMessage({ type: 'rpcReply', rpcId, result: host.drainSliverRequests() })
      return
    }
    if (cmd.type === 'dispose') {
      clearInterval(pollTimer)
    }
    const info = host.handleCommand(cmd)
    if (rpcId !== undefined) {
      parentPort.postMessage({ type: 'rpcReply', rpcId, result: info })
    }
  })
}
