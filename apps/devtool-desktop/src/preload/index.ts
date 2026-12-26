import fs from 'node:fs'
import {
  DESKTOP_IPC,
  SHARED_FRAME_HEADER_BYTES,
  decodeSharedFrameHeader,
  type DesktopCopiedFrame,
  type DesktopSkylineFrameNotice,
  type DesktopSkylinePointerPayload,
  type TinyDesktopBridge,
} from '../shared/protocol.js'
import type { SimulatorSurfaceLayout } from '@tiny/devtool-simulator'

/**
 * Copy the newest RGBA8888 frame from the double-buffered `"TSFM"` shared memory
 * file into a V8-sandbox-safe `Uint8Array` (never exposes raw external ArrayBuffers).
 */
export function copyLatestFrameFromShmFile(
  shmPath: string,
  slotCapacityBytes: number,
  lastFrameId: number,
  target: Uint8Array,
): DesktopCopiedFrame {
  let fd: number
  try {
    fd = fs.openSync(shmPath, 'r')
  } catch {
    return { updated: false, frameId: lastFrameId, width: 0, height: 0, bytesWritten: 0 }
  }
  try {
    const hdrBuf = new Uint8Array(SHARED_FRAME_HEADER_BYTES)
    const hdrRead = fs.readSync(fd, hdrBuf, 0, SHARED_FRAME_HEADER_BYTES, 0)
    if (hdrRead < SHARED_FRAME_HEADER_BYTES) {
      return { updated: false, frameId: lastFrameId, width: 0, height: 0, bytesWritten: 0 }
    }
    const header = decodeSharedFrameHeader(hdrBuf)
    if (!header || header.frameId === 0 || header.frameId === lastFrameId) {
      return {
        updated: false,
        frameId: header?.frameId ?? lastFrameId,
        width: header?.width ?? 0,
        height: header?.height ?? 0,
        bytesWritten: 0,
      }
    }
    const needed = header.width * header.height * 4
    const toRead = target.byteLength > 0 ? Math.min(needed, target.byteLength) : needed
    const pixelOffset = SHARED_FRAME_HEADER_BYTES + header.activeSlot * slotCapacityBytes
    const pixels = new Uint8Array(toRead)
    const bytesWritten = toRead > 0 ? fs.readSync(fd, pixels, 0, toRead, pixelOffset) : 0
    if (target.byteLength >= bytesWritten && bytesWritten > 0) {
      target.set(pixels.subarray(0, bytesWritten), 0)
    }
    return {
      updated: true,
      frameId: header.frameId,
      width: header.width,
      height: header.height,
      bytesWritten,
      pixels: pixels.subarray(0, bytesWritten),
    }
  } finally {
    fs.closeSync(fd)
  }
}

export async function installDesktopPreloadBridge(): Promise<void> {
  // Dynamically load Electron only inside an actual Electron preload process.
  const electron = await (Function('return import("electron")')() as Promise<{
    contextBridge: { exposeInMainWorld(key: string, api: unknown): void }
    ipcRenderer: {
      invoke(channel: string, ...args: unknown[]): Promise<unknown>
      send(channel: string, ...args: unknown[]): void
      on(channel: string, listener: (_e: unknown, payload: unknown) => void): void
      removeListener(channel: string, listener: (_e: unknown, payload: unknown) => void): void
    }
  }>)

  const bridge: TinyDesktopBridge = {
    webview: {
      ensurePage: (pageId, url) =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.webviewEnsure, { pageId, url }) as Promise<void>,
      updateLayout: (layout: SimulatorSurfaceLayout) =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.webviewLayout, layout) as Promise<void>,
      focusPage: (pageId) =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.webviewFocus, { pageId }) as Promise<void>,
      hideAll: () =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.webviewHideAll) as Promise<void>,
      destroyPage: (pageId) =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.webviewDestroy, { pageId }) as Promise<void>,
    },
    skyline: {
      ensurePage: (pageId, width, height, dpr) =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.skylineEnsure, { pageId, width, height, dpr }) as Promise<{
          shmPath: string
          slotCapacityBytes: number
        }>,
      resize: (width, height, dpr) =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.skylineResize, { width, height, dpr }) as Promise<void>,
      focusPage: (pageId) =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.skylineFocus, { pageId }) as Promise<void>,
      destroyPage: (pageId) =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.skylineDestroy, { pageId }) as Promise<void>,
      sendPointer: (payload: DesktopSkylinePointerPayload) =>
        electron.ipcRenderer.send(DESKTOP_IPC.skylinePointer, payload),
      sendTextInput: (jsonPayload: string) =>
        electron.ipcRenderer.send(DESKTOP_IPC.skylineTextInput, jsonPayload),
      inspectPoint: (pageId, x, y) =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.skylineInspectPoint, { pageId, x, y }) as Promise<{
          nodeId: string
          rect?: { left: number; top: number; width: number; height: number }
        } | null>,
      setHighlight: (pageId, nodeId, visible) =>
        electron.ipcRenderer.send(DESKTOP_IPC.skylineHighlight, { pageId, nodeId, visible }),
      applyScene: (pageId, styles, opsJson) =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.skylineApplyScene, { pageId, styles, opsJson }) as Promise<{ ok: boolean }>,
      drainEvents: () =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.skylineDrainEvents) as Promise<unknown[]>,
      drainSliverRequests: () =>
        electron.ipcRenderer.invoke(DESKTOP_IPC.skylineDrainSlivers) as Promise<unknown[]>,
      copyLatestFrame: copyLatestFrameFromShmFile,
      onFrameReady(listener: (notice: DesktopSkylineFrameNotice) => void): () => void {
        const handler = (_e: unknown, payload: unknown): void => {
          listener(payload as DesktopSkylineFrameNotice)
        }
        electron.ipcRenderer.on(DESKTOP_IPC.skylineFrameReady, handler)
        return () => electron.ipcRenderer.removeListener(DESKTOP_IPC.skylineFrameReady, handler)
      },
    },
  }

  electron.contextBridge.exposeInMainWorld('tinyDesktop', bridge)
}

if (typeof process !== 'undefined' && (process.versions as Record<string, string>).electron) {
  void installDesktopPreloadBridge()
}
