import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import {
  SHARED_FRAME_HEADER_BYTES,
  encodeSharedFrameHeader,
  type DesktopSkylineFrameNotice,
  type DesktopSkylinePointerPayload,
} from '../shared/protocol'

export type SkylineWorkerCommand =
  | { type: 'ensurePage'; pageId: string; width: number; height: number; dpr: number }
  | { type: 'resize'; width: number; height: number; dpr: number }
  | { type: 'focusPage'; pageId: string }
  | { type: 'destroyPage'; pageId: string }
  | { type: 'pointer'; payload: DesktopSkylinePointerPayload }
  | { type: 'textInput'; jsonPayload: string }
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
 * - allocates a double-buffered `"TSFM"` shared frame file;
 * - coordinates `native/desktop-skyline-embedder` (`libflutter_engine` + `skyline-core`);
 * - hosts `DesktopWorkletVmEvaluator` for UI-thread Worklet closures;
 * - notifies the Renderer whenever a new frame is published.
 */
export class DesktopSkylineWorkerHost {
  readonly shmPath: string
  readonly slotCapacityBytes: number
  private frameId = 0
  private activeSlot = 0
  private width = 375
  private height = 812
  private dpr = 2
  private readonly pages = new Set<string>()
  readonly workletVm = new DesktopWorkletVmEvaluator()

  constructor(
    private readonly emitNotice: (notice: DesktopSkylineFrameNotice) => void,
    options: { shmDir?: string; maxWidth?: number; maxHeight?: number } = {},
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
  }

  handleCommand(cmd: SkylineWorkerCommand): { shmPath: string; slotCapacityBytes: number } {
    switch (cmd.type) {
      case 'ensurePage':
        this.pages.add(cmd.pageId)
        this.width = Math.max(1, Math.round(cmd.width))
        this.height = Math.max(1, Math.round(cmd.height))
        this.dpr = cmd.dpr > 0 ? cmd.dpr : 2
        break
      case 'resize':
        this.width = Math.max(1, Math.round(cmd.width))
        this.height = Math.max(1, Math.round(cmd.height))
        this.dpr = cmd.dpr > 0 ? cmd.dpr : this.dpr
        break
      case 'destroyPage':
        this.pages.delete(cmd.pageId)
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
      sessionId: 1,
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
    this.pages.clear()
    try {
      if (fs.existsSync(this.shmPath)) fs.unlinkSync(this.shmPath)
    } catch {
      // Ignore cleanup race.
    }
  }
}

// Entrypoint when forked via Electron `utilityProcess.fork(...)`.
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
    const info = host.handleCommand(event.data)
    parentPort.postMessage({ type: 'ack', info })
  })
}
