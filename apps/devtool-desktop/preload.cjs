'use strict'

const fs = require('node:fs')
const { contextBridge, ipcRenderer } = require('electron')

const SHARED_FRAME_HEADER_BYTES = 24
const SHARED_FRAME_VERSION = 1

const DESKTOP_IPC = {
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
}

function decodeSharedFrameHeader(bytes) {
  if (bytes.byteLength < SHARED_FRAME_HEADER_BYTES) return null
  if (bytes[0] !== 0x54 || bytes[1] !== 0x53 || bytes[2] !== 0x46 || bytes[3] !== 0x4d) {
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

function copyLatestFrameFromShmFile(shmPath, slotCapacityBytes, lastFrameId, target) {
  let fd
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
        frameId: header ? header.frameId : lastFrameId,
        width: header ? header.width : 0,
        height: header ? header.height : 0,
        bytesWritten: 0,
      }
    }
    const needed = header.width * header.height * 4
    const toRead = target && target.byteLength > 0 ? Math.min(needed, target.byteLength) : needed
    const pixelOffset = SHARED_FRAME_HEADER_BYTES + header.activeSlot * slotCapacityBytes
    const out = target && target.byteLength >= toRead ? target : new Uint8Array(toRead)
    const bytesWritten = toRead > 0 ? fs.readSync(fd, out, 0, toRead, pixelOffset) : 0
    return {
      updated: true,
      frameId: header.frameId,
      width: header.width,
      height: header.height,
      bytesWritten,
      pixels: bytesWritten === out.byteLength ? out : out.subarray(0, bytesWritten),
    }
  } finally {
    fs.closeSync(fd)
  }
}

contextBridge.exposeInMainWorld('tinyDesktop', {
  webview: {
    ensurePage: (pageId, url) => ipcRenderer.invoke(DESKTOP_IPC.webviewEnsure, { pageId, url }),
    updateLayout: (layout) => ipcRenderer.invoke(DESKTOP_IPC.webviewLayout, layout),
    focusPage: (pageId) => ipcRenderer.invoke(DESKTOP_IPC.webviewFocus, { pageId }),
    hideAll: () => ipcRenderer.invoke(DESKTOP_IPC.webviewHideAll),
    destroyPage: (pageId) => ipcRenderer.invoke(DESKTOP_IPC.webviewDestroy, { pageId }),
  },
  skyline: {
    ensurePage: (pageId, width, height, dpr) =>
      ipcRenderer.invoke(DESKTOP_IPC.skylineEnsure, { pageId, width, height, dpr }),
    resize: (width, height, dpr) =>
      ipcRenderer.invoke(DESKTOP_IPC.skylineResize, { width, height, dpr }),
    focusPage: (pageId) => ipcRenderer.invoke(DESKTOP_IPC.skylineFocus, { pageId }),
    destroyPage: (pageId) => ipcRenderer.invoke(DESKTOP_IPC.skylineDestroy, { pageId }),
    sendPointer: (payload) => ipcRenderer.send(DESKTOP_IPC.skylinePointer, payload),
    sendTextInput: (jsonPayload) => ipcRenderer.send(DESKTOP_IPC.skylineTextInput, jsonPayload),
    inspectPoint: (pageId, x, y) =>
      ipcRenderer.invoke(DESKTOP_IPC.skylineInspectPoint, { pageId, x, y }),
    setHighlight: (pageId, nodeId, visible) =>
      ipcRenderer.send(DESKTOP_IPC.skylineHighlight, { pageId, nodeId, visible }),
    applyScene: (pageId, styles, opsJson) =>
      ipcRenderer.invoke(DESKTOP_IPC.skylineApplyScene, { pageId, styles, opsJson }),
    drainEvents: () => ipcRenderer.invoke(DESKTOP_IPC.skylineDrainEvents),
    drainSliverRequests: () => ipcRenderer.invoke(DESKTOP_IPC.skylineDrainSlivers),
    copyLatestFrame: copyLatestFrameFromShmFile,
    onFrameReady(listener) {
      const handler = (_e, payload) => listener(payload)
      ipcRenderer.on(DESKTOP_IPC.skylineFrameReady, handler)
      return () => ipcRenderer.removeListener(DESKTOP_IPC.skylineFrameReady, handler)
    },
  },
})
