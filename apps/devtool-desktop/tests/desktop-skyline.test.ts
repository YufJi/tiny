import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import {
  decodeSharedFrameHeader,
  encodeSharedFrameHeader,
  type DesktopSkylineFrameNotice,
  type TinyDesktopBridge,
} from '../src/shared/protocol'
import { DesktopImeController } from '../src/shared/ime-bridge'
import { DesktopWebViewManager, type WebContentsViewLike } from '../src/main/webview-manager'
import { DesktopSkylineWorkerHost } from '../src/utility/skyline-worker'
import { copyLatestFrameFromShmFile } from '../src/preload/index'
import { mapClientPointToLogical } from '../src/renderer/skyline-webgl-surface'
import {
  DesktopHybridRuntimePort,
  type SkylineSurfaceController,
} from '../src/renderer/desktop-runtime-port'

describe('@tiny/devtool-desktop (ADR-0036 Phase 4)', () => {
  test('double-buffered TSFM shared memory publishes RGBA frames and copies safely across processes', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiny-desktop-shm-'))
    const notices: DesktopSkylineFrameNotice[] = []
    const worker = new DesktopSkylineWorkerHost((n) => notices.push(n), {
      shmDir: tmpDir,
      maxWidth: 16,
      maxHeight: 16,
    })

    try {
      // Frame 1: 4x2 WeChat green #07c160ff
      const frame1 = new Uint8Array(4 * 2 * 4)
      for (let i = 0; i < frame1.length; i += 4) {
        frame1[i] = 7
        frame1[i + 1] = 193
        frame1[i + 2] = 96
        frame1[i + 3] = 255
      }
      const fid1 = worker.publishFrame(frame1, 4, 2)
      expect(fid1).toBe(1)
      expect(notices).toHaveLength(1)
      expect(notices[0]).toMatchObject({ frameId: 1, width: 4, height: 2 })

      const staging = new Uint8Array(worker.slotCapacityBytes)
      const copied1 = copyLatestFrameFromShmFile(worker.shmPath, worker.slotCapacityBytes, 0, staging)
      expect(copied1).toMatchObject({ updated: true, frameId: 1, width: 4, height: 2, bytesWritten: 32 })
      expect([...(copied1.pixels ?? staging).subarray(0, 4)]).toEqual([7, 193, 96, 255])
      expect([...staging.subarray(0, 4)]).toEqual([7, 193, 96, 255])

      // Reading with same frameId skips redundant copy.
      const skipped = copyLatestFrameFromShmFile(worker.shmPath, worker.slotCapacityBytes, 1, staging)
      expect(skipped.updated).toBe(false)

      // Frame 2 swaps to the alternate ping-pong slot with blue #1a73e8ff.
      const frame2 = new Uint8Array(4 * 2 * 4)
      for (let i = 0; i < frame2.length; i += 4) {
        frame2[i] = 26
        frame2[i + 1] = 115
        frame2[i + 2] = 232
        frame2[i + 3] = 255
      }
      const fid2 = worker.publishFrame(frame2, 4, 2)
      expect(fid2).toBe(2)
      const copied2 = copyLatestFrameFromShmFile(worker.shmPath, worker.slotCapacityBytes, 1, staging)
      expect(copied2.updated).toBe(true)
      expect([...staging.subarray(0, 4)]).toEqual([26, 115, 232, 255])
    } finally {
      worker.dispose()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  test('TSFM header round-trips and DesktopWorkletVmEvaluator executes compiled worklets', () => {
    const hdr = encodeSharedFrameHeader({
      version: 1,
      frameId: 42,
      activeSlot: 1,
      width: 750,
      height: 1624,
    })
    expect(decodeSharedFrameHeader(hdr)).toEqual({
      version: 1,
      frameId: 42,
      activeSlot: 1,
      width: 750,
      height: 1624,
    })

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiny-desktop-vm-'))
    const worker = new DesktopSkylineWorkerHost(() => {}, { shmDir: tmpDir, maxWidth: 4, maxHeight: 4 })
    try {
      const result = worker.workletVm.evaluate(
        1001,
        'function _f(){ const { x } = this._closure; return { opacity: x.value * 0.5, transform: "translateX(" + (x.value * 100) + "px)" }; }',
        JSON.stringify({ x: { value: 0.8 } }),
      )
      expect(JSON.parse(result!)).toEqual({
        opacity: 0.4,
        transform: 'translateX(80px)',
      })
    } finally {
      worker.dispose()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  test('DesktopImeController encodes CJK composition and Enter actions for flutter/textinput', () => {
    const messages: string[] = []
    const ime = new DesktopImeController((msg) => messages.push(msg))
    ime.setClientId(7)

    ime.onCompositionStart(0)
    ime.onCompositionUpdate('nihao', 'nihao', 5)
    // Raw input during active composition is suppressed until compositionend.
    ime.onInput('nihao', 5, 5)
    ime.onCompositionEnd('你好', 2)
    ime.onEnterKey(false)

    expect(messages).toHaveLength(3)
    expect(JSON.parse(messages[0])).toMatchObject({
      method: 'TextInputClient.updateEditingState',
      args: [7, { text: 'nihao', composingBase: 0, composingExtent: 5 }],
    })
    expect(JSON.parse(messages[1])).toMatchObject({
      method: 'TextInputClient.updateEditingState',
      args: [7, { text: '你好', composingBase: -1, composingExtent: -1 }],
    })
    expect(JSON.parse(messages[2])).toEqual({
      method: 'TextInputClient.performAction',
      args: [7, 'TextInputAction.done'],
    })
  })

  test('DesktopHybridRuntimePort switches cleanly between WebContentsView and Skyline WebGL surface', async () => {
    const added: WebContentsViewLike[] = []
    const visibilityLog: Array<{ page: string; visible: boolean }> = []
    let viewCounter = 0

    const webviewManager = new DesktopWebViewManager(
      {
        addChildView: (v) => added.push(v),
        removeChildView: (v) => {
          const idx = added.indexOf(v)
          if (idx >= 0) added.splice(idx, 1)
        },
      },
      () => {
        const tag = `wv-${++viewCounter}`
        return {
          webContents: { loadURL: vi.fn() },
          setBounds: vi.fn(),
          setVisible: (visible: boolean) => visibilityLog.push({ page: tag, visible }),
        }
      },
    )

    const skylineVisibleHistory: boolean[] = []
    const skylineSurface: SkylineSurfaceController = {
      setSharedMemoryTarget: vi.fn(),
      setActivePage: vi.fn(),
      setScale: vi.fn(),
      setVisible: (v) => skylineVisibleHistory.push(v),
      dispose: vi.fn(),
    }

    const highlightCalls: Array<{ pageId: string; nodeId: number; visible: boolean }> = []
    const bridge: TinyDesktopBridge = {
      webview: {
        ensurePage: (id, url) => webviewManager.ensurePage(id, url),
        updateLayout: async (l) => webviewManager.updateLayout(l),
        focusPage: async (id) => webviewManager.focusPage(id),
        hideAll: async () => webviewManager.hideAll(),
        destroyPage: async (id) => webviewManager.destroyPage(id),
      },
      skyline: {
        ensurePage: async () => ({ shmPath: '/tmp/fake.bin', slotCapacityBytes: 1024 }),
        resize: vi.fn(async () => {}),
        focusPage: vi.fn(async () => {}),
        destroyPage: vi.fn(async () => {}),
        sendPointer: vi.fn(),
        sendTextInput: vi.fn(),
        inspectPoint: vi.fn(async () => null),
        setHighlight: (pageId, nodeId, visible) => highlightCalls.push({ pageId, nodeId, visible }),
        copyLatestFrame: vi.fn(() => ({ updated: false, frameId: 0, width: 0, height: 0, bytesWritten: 0 })),
        onFrameReady: () => () => {},
      },
    }

    const port = new DesktopHybridRuntimePort(
      bridge,
      skylineSurface,
      (pageId) => (pageId.includes('sky') ? 'skyline' : 'webview'),
    )

    await port.ensurePage('page-web-1', 'http://localhost/render.html?p=1')
    await port.focusPage('page-web-1')
    expect(port.getActiveRenderer()).toBe('webview')
    expect(webviewManager.getActivePageId()).toBe('page-web-1')
    expect(skylineVisibleHistory.at(-1)).toBe(false)

    // Navigate to Skyline page -> hides all WebContentsViews and reveals Skyline WebGL canvas!
    await port.ensurePage('page-sky-2', 'skyline://pages/detail/index')
    await port.focusPage('page-sky-2')
    expect(port.getActiveRenderer()).toBe('skyline')
    expect(webviewManager.getActivePageId()).toBeNull()
    expect(skylineVisibleHistory.at(-1)).toBe(true)

    // Inspector highlight forwards to Skyline DomHighLighter.
    port.highlightInspectorNode('page-sky-2', 42, true)
    expect(highlightCalls).toEqual([{ pageId: 'page-sky-2', nodeId: 42, visible: true }])

    // Scale coordinate mapping accounts for simulator CSS scale.
    expect(
      mapClientPointToLogical(180, 260, { left: 100, top: 100, width: 300, height: 640 }, 0.8),
    ).toEqual({ x: 100, y: 200 })

    await port.dispose()
    expect(added).toHaveLength(0)
    expect(skylineSurface.dispose).toHaveBeenCalledTimes(1)
  })

  test('live Rust Node-API addon runs .fpcssb, layout, hitTest, inspectTree, and Worklet physics end-to-end', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiny-desktop-live-'))
    const worker = new DesktopSkylineWorkerHost(() => {}, { shmDir: tmpDir, maxWidth: 16, maxHeight: 16 })
    try {
      if (!worker.addon) {
        // Skip only if native addon was not built in this environment.
        return
      }
      const backend = worker.createNativeBackend()
      const worklet = worker.createNativeWorkletHost()
      expect(backend).not.toBeNull()
      expect(worklet).not.toBeNull()

      const bincode = worker.addon.compileCssBincode(
        'pages/home/index.wxss',
        '.card { width: 150px; height: 60px; background: #07c160; }',
        true,
      )
      expect(bincode.byteLength).toBeGreaterThan(20)

      backend!.ensurePage('page-1', 375, 667, 2)
      backend!.appendBincodeStylesheet!('page-1', 'pages/home/index.wxss', bincode, 0)
      backend!.applyOperations('page-1', [
        { op: 'createElement', id: 'root', tag: 'page', stylingName: 'page' },
        { op: 'setRoot', id: 'root' } as never,
        { op: 'createElement', id: 'card-1', tag: 'view', stylingName: 'view' },
        { op: 'addClass', id: 'card-1', value: 'card' },
        { op: 'appendChild', parent: 'root', child: 'card-1' },
      ])

      const pid = worker.numericPageId('page-1')
      const measured = JSON.parse(worker.addon.measureJson(worker.windowId, pid, JSON.stringify(['card-1'])))
      expect(measured['card-1']).toMatchObject({ width: 150, height: 60 })

      const hit = worker.inspectPoint('page-1', 75, 30)
      expect(hit?.nodeId).toBe('card-1')
      expect(hit?.rect).toMatchObject({ width: 150, height: 60 })

      // Drive real Rust UI-thread Worklet timing animation.
      const sv = worklet!.createShared(0)
      worklet!.startAnimation(sv, { type: 'timing', toValue: 200, duration: 100, bezier: [0, 0, 1, 1] })
      worker.addon.beginFrame(worker.windowId, 0)
      worker.addon.beginFrame(worker.windowId, 50_000)
      expect(worklet!.getShared(sv)).toBeCloseTo(100, 1)

      // Phase 2/3 closure: setTextureId, worklet event binding, reactive VM proxy & event drain.
      expect(worker.setTextureId('page-1', 'card-1', 99)).toBe(true)
      worklet!.registerEventBinding?.({
        pageId: 'page-1',
        nodeId: 'card-1',
        eventName: 'onscrollupdate',
        workletHash: 777,
        asString: 'function(evt) { this._closure.sv.value = evt.detail.scrollTop; }',
        closureJson: JSON.stringify({ sv: { __tinySharedId: sv } }),
      })
      const vmResp = worker.workletVm.evaluate(
        777,
        'function(evt) { this._closure.sv.value = evt.detail.scrollTop * 2; }',
        JSON.stringify({ closure: { sv: { __tinySharedId: sv, value: 0 } }, event: { scrollTop: 42 } }),
      )
      expect(JSON.parse(vmResp ?? '{}')).toEqual({ sharedUpdates: { [String(sv)]: 84 } })
      expect(Array.isArray(worker.drainEvents())).toBe(true)
      expect(Array.isArray(worker.drainSliverRequests())).toBe(true)
    } finally {
      worker.dispose()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
