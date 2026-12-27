import type { SimulatorSurfaceLayout } from '@tiny-devkit/devtool-simulator'

export type DesktopRendererKind = 'webview' | 'skyline'

/** 24-byte header matching `native/desktop-skyline-embedder/src/shared_frame.rs`. */
export const SHARED_FRAME_MAGIC = 'TSFM'
export const SHARED_FRAME_VERSION = 1
export const SHARED_FRAME_HEADER_BYTES = 24

export type SharedFrameHeader = {
  version: number
  frameId: number
  activeSlot: number
  width: number
  height: number
}

export function encodeSharedFrameHeader(header: SharedFrameHeader): Uint8Array {
  const out = new Uint8Array(SHARED_FRAME_HEADER_BYTES)
  out[0] = 0x54 // 'T'
  out[1] = 0x53 // 'S'
  out[2] = 0x46 // 'F'
  out[3] = 0x4d // 'M'
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  view.setUint32(4, header.version, true)
  view.setUint32(8, header.frameId, true)
  view.setUint32(12, header.activeSlot, true)
  view.setUint32(16, header.width, true)
  view.setUint32(20, header.height, true)
  return out
}

export function decodeSharedFrameHeader(bytes: Uint8Array): SharedFrameHeader | null {
  if (bytes.byteLength < SHARED_FRAME_HEADER_BYTES) return null
  if (
    bytes[0] !== 0x54
    || bytes[1] !== 0x53
    || bytes[2] !== 0x46
    || bytes[3] !== 0x4d
  ) {
    return null
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const version = view.getUint32(4, true)
  if (version !== SHARED_FRAME_VERSION) return null
  return {
    version,
    frameId: view.getUint32(8, true),
    activeSlot: view.getUint32(12, true) & 1,
    width: view.getUint32(16, true),
    height: view.getUint32(20, true),
  }
}

export const DESKTOP_IPC = {
  webviewEnsure: 'tiny:desktop:webview:ensure',
  webviewLayout: 'tiny:desktop:webview:layout',
  webviewFocus: 'tiny:desktop:webview:focus',
  webviewHideAll: 'tiny:desktop:webview:hideAll',
  webviewDestroy: 'tiny:desktop:webview:destroy',
  skylineEnsure: 'tiny:desktop:skyline:ensure',
  skylineResize: 'tiny:desktop:skyline:resize',
  skylineFocus: 'tiny:desktop:skyline:focus',
  skylineDestroy: 'tiny:desktop:skyline:destroy',
  skylinePointer: 'tiny:desktop:skyline:pointer',
  skylineTextInput: 'tiny:desktop:skyline:textInput',
  skylineInspectPoint: 'tiny:desktop:skyline:inspectPoint',
  skylineHighlight: 'tiny:desktop:skyline:highlight',
  skylineFrameReady: 'tiny:desktop:skyline:frameReady',
  skylineApplyScene: 'tiny:desktop:skyline:applyScene',
  skylineDrainEvents: 'tiny:desktop:skyline:drainEvents',
  skylineDrainSlivers: 'tiny:desktop:skyline:drainSlivers',
  compilerBuild: 'tiny:desktop:compiler:build',
  compilerEvent: 'tiny:desktop:compiler:event',
} as const

export const FLUTTER_POINTER_PHASE = {
  cancel: 0,
  up: 1,
  down: 2,
  move: 3,
  add: 4,
  remove: 5,
  hover: 6,
} as const

export const FLUTTER_POINTER_SIGNAL = {
  none: 0,
  scroll: 1,
  scrollInertiaCancel: 2,
  scale: 3,
} as const

export type DesktopSkylinePointerPayload = {
  pageId: string
  phase: number
  x: number
  y: number
  scrollDx: number
  scrollDy: number
  signalKind: number
  timestampUs: number
}

export type DesktopSkylineFrameNotice = {
  sessionId: number
  shmPath: string
  slotCapacityBytes: number
  frameId: number
  width: number
  height: number
}

export type DesktopCopiedFrame = {
  updated: boolean
  frameId: number
  width: number
  height: number
  bytesWritten: number
  pixels?: Uint8Array
}

/** Preload API exposed to the sandboxed Electron Renderer via `contextBridge`. */
export interface TinyDesktopBridge {
  webview: {
    ensurePage(pageId: string, url: string): Promise<void>
    updateLayout(layout: SimulatorSurfaceLayout): Promise<void>
    focusPage(pageId: string): Promise<void>
    hideAll(): Promise<void>
    destroyPage(pageId: string): Promise<void>
  }
  skyline: {
    ensurePage(pageId: string, width: number, height: number, dpr: number): Promise<{ shmPath: string; slotCapacityBytes: number }>
    resize(width: number, height: number, dpr: number): Promise<void>
    focusPage(pageId: string): Promise<void>
    destroyPage(pageId: string): Promise<void>
    sendPointer(payload: DesktopSkylinePointerPayload): void
    sendTextInput(jsonPayload: string): void
    inspectPoint(pageId: string, x: number, y: number): Promise<{ nodeId: string; rect?: { left: number; top: number; width: number; height: number } } | null>
    setHighlight(pageId: string, nodeId: number, visible: boolean): void
    applyScene?(
      pageId: string,
      styles: Array<{ path: string; content?: string; bincodeBase64?: string; scopeId?: number }>,
      opsJson: string,
    ): Promise<{ ok: boolean }>
    drainEvents?(): Promise<unknown[]>
    drainSliverRequests?(): Promise<unknown[]>
    copyLatestFrame(shmPath: string, slotCapacityBytes: number, lastFrameId: number, target: Uint8Array): DesktopCopiedFrame
    onFrameReady(listener: (notice: DesktopSkylineFrameNotice) => void): () => void
  }
}
