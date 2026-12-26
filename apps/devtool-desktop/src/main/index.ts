import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DESKTOP_IPC, type DesktopSkylineFrameNotice } from '../shared/protocol.js'
import { DesktopCompilerService } from './compiler-service.js'
import { DesktopWebViewManager, type ContentViewHostLike, type WebContentsViewLike } from './webview-manager.js'
import { DesktopSkylineWorkerHost, type SkylineWorkerCommand } from '../utility/skyline-worker.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

interface SkylineWorkerClient {
  call<T = unknown>(cmd: SkylineWorkerCommand): Promise<T>
  send(cmd: SkylineWorkerCommand): void
  dispose(): void
}

function createUtilityProcessWorkerClient(
  utilityProcessApi: {
    fork(
      modulePath: string,
      args?: string[],
      options?: { serviceName?: string; env?: NodeJS.ProcessEnv },
    ): {
      postMessage(msg: unknown): void
      on(event: 'message', listener: (msg: any) => void): void
      kill(): boolean
    }
  },
  workerEntryPath: string,
  onFrameReady: (notice: DesktopSkylineFrameNotice) => void,
): SkylineWorkerClient {
  const child = utilityProcessApi.fork(workerEntryPath, [], {
    serviceName: 'tiny-skyline-worker',
    env: process.env,
  })
  let nextRpcId = 1
  const pending = new Map<number, (result: unknown) => void>()

  child.on('message', (msg: { type?: string; rpcId?: number; result?: unknown; notice?: DesktopSkylineFrameNotice }) => {
    if (msg?.type === 'frameReady' && msg.notice) {
      onFrameReady(msg.notice)
      return
    }
    if (msg?.type === 'rpcReply' && typeof msg.rpcId === 'number') {
      const resolve = pending.get(msg.rpcId)
      if (resolve) {
        pending.delete(msg.rpcId)
        resolve(msg.result)
      }
    }
  })

  return {
    call<T = unknown>(cmd: SkylineWorkerCommand): Promise<T> {
      const rpcId = nextRpcId++
      return new Promise<T>((resolve) => {
        pending.set(rpcId, resolve as (result: unknown) => void)
        child.postMessage({ ...cmd, rpcId })
      })
    },
    send(cmd: SkylineWorkerCommand): void {
      child.postMessage(cmd)
    },
    dispose(): void {
      child.postMessage({ type: 'dispose' })
      child.kill()
      pending.clear()
    },
  }
}

/**
 * Electron Main process bootstrap for Tiny Desktop DevTools (ADR-0036 Phase 4).
 *
 * Orchestrates:
 * - Main `BrowserWindow` hosting the DevTools shell & `@tiny/devtool-simulator`
 * - `DesktopWebViewManager` (`WebContentsView` per WebView mini-program page)
 * - Isolated Electron `utilityProcess` (`dist/utility/skyline-worker.js`) running
 *   the Headless Flutter Skyline Embedder (`flutter_embedder.h` -> `"TSFM"` shm)
 * - In-process `DesktopCompilerService` powered by `@tiny/cli`
 */
export async function launchDesktopDevtools(): Promise<void> {
  const electron = await (Function('return import("electron")')() as Promise<{
    app: { whenReady(): Promise<void>; quit(): void; on(event: string, cb: () => void): void }
    BrowserWindow: new (opts: Record<string, unknown>) => {
      contentView: ContentViewHostLike
      webContents: {
        send(ch: string, payload: unknown): void
        executeJavaScript(code: string): Promise<unknown>
      }
      loadURL(url: string): Promise<void>
      loadFile(file: string): Promise<void>
      on(event: string, cb: () => void): void
    }
    WebContentsView: new (opts: Record<string, unknown>) => WebContentsViewLike
    utilityProcess?: {
      fork(
        modulePath: string,
        args?: string[],
        options?: { serviceName?: string; env?: NodeJS.ProcessEnv },
      ): {
        postMessage(msg: unknown): void
        on(event: 'message', listener: (msg: any) => void): void
        kill(): boolean
      }
    }
    ipcMain: {
      handle(ch: string, fn: (_e: unknown, payload: any) => unknown): void
      on(ch: string, fn: (_e: unknown, payload: any) => void): void
    }
  }>)

  await electron.app.whenReady()

  const headless = process.env.TINY_DESKTOP_HEADLESS === '1'
  const mainWindow = new electron.BrowserWindow({
    width: headless ? 420 : 1320,
    height: headless ? 860 : 920,
    show: !headless,
    title: 'Tiny Desktop DevTools (WebView + Skyline)',
    webPreferences: {
      preload: path.resolve(__dirname, '../../preload.cjs'),
      contextIsolation: true,
      sandbox: false,
      nodeIntegration: false,
    },
  })

  const webviews = new DesktopWebViewManager(
    mainWindow.contentView,
    () => new electron.WebContentsView({
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
      },
    }),
  )

  const sendFrameNotice = (notice: DesktopSkylineFrameNotice): void => {
    mainWindow.webContents.send(DESKTOP_IPC.skylineFrameReady, notice)
  }

  const workerEntry = path.resolve(__dirname, '../utility/skyline-worker.js')
  const skylineWorker: SkylineWorkerClient = electron.utilityProcess
    ? createUtilityProcessWorkerClient(electron.utilityProcess, workerEntry, sendFrameNotice)
    : (() => {
        const host = new DesktopSkylineWorkerHost(sendFrameNotice)
        return {
          async call<T = unknown>(cmd: SkylineWorkerCommand): Promise<T> {
            if (cmd.type === 'inspectPoint') {
              return host.inspectPoint(cmd.pageId, cmd.x, cmd.y) as T
            }
            if (cmd.type === 'applyScene') {
              return { ok: host.applyScene(cmd.pageId, cmd.styles, cmd.opsJson) } as T
            }
            if (cmd.type === 'drainEvents') return host.drainEvents() as T
            if (cmd.type === 'drainSlivers') return host.drainSliverRequests() as T
            return host.handleCommand(cmd) as T
          },
          send(cmd: SkylineWorkerCommand): void {
            host.handleCommand(cmd)
          },
          dispose(): void {
            host.dispose()
          },
        }
      })()

  const compiler = new DesktopCompilerService()

  electron.ipcMain.handle(DESKTOP_IPC.webviewEnsure, (_e, p) => webviews.ensurePage(p.pageId, p.url))
  electron.ipcMain.handle(DESKTOP_IPC.webviewLayout, (_e, layout) => webviews.updateLayout(layout))
  electron.ipcMain.handle(DESKTOP_IPC.webviewFocus, (_e, p) => webviews.focusPage(p.pageId))
  electron.ipcMain.handle(DESKTOP_IPC.webviewHideAll, () => webviews.hideAll())
  electron.ipcMain.handle(DESKTOP_IPC.webviewDestroy, (_e, p) => webviews.destroyPage(p.pageId))

  electron.ipcMain.handle(DESKTOP_IPC.skylineEnsure, (_e, p) =>
    skylineWorker.call({ type: 'ensurePage', ...p }),
  )
  electron.ipcMain.handle(DESKTOP_IPC.skylineResize, (_e, p) =>
    skylineWorker.call({ type: 'resize', ...p }),
  )
  electron.ipcMain.handle(DESKTOP_IPC.skylineFocus, (_e, p) => {
    webviews.hideAll()
    return skylineWorker.call({ type: 'focusPage', pageId: p.pageId })
  })
  electron.ipcMain.handle(DESKTOP_IPC.skylineDestroy, (_e, p) =>
    skylineWorker.call({ type: 'destroyPage', pageId: p.pageId }),
  )
  electron.ipcMain.on(DESKTOP_IPC.skylinePointer, (_e, payload) => {
    skylineWorker.send({ type: 'pointer', payload })
  })
  electron.ipcMain.on(DESKTOP_IPC.skylineTextInput, (_e, jsonPayload) => {
    skylineWorker.send({ type: 'textInput', jsonPayload })
  })
  electron.ipcMain.on(DESKTOP_IPC.skylineHighlight, (_e, p) => {
    skylineWorker.send({ type: 'setHighlight', ...p })
  })
  electron.ipcMain.handle(DESKTOP_IPC.skylineInspectPoint, (_e, p) =>
    skylineWorker.call({ type: 'inspectPoint', ...p }),
  )
  electron.ipcMain.handle(DESKTOP_IPC.skylineApplyScene, (_e, p) =>
    skylineWorker.call({ type: 'applyScene', ...p }),
  )
  electron.ipcMain.handle(DESKTOP_IPC.skylineDrainEvents, () =>
    skylineWorker.call({ type: 'drainEvents' }),
  )
  electron.ipcMain.handle(DESKTOP_IPC.skylineDrainSlivers, () =>
    skylineWorker.call({ type: 'drainSlivers' }),
  )
  electron.ipcMain.handle(DESKTOP_IPC.compilerBuild, (_e, p) =>
    compiler.buildOnce(p.projectDir, p.outDir),
  )

  const devUrl = process.env.TINY_DEVTOOL_URL
  if (devUrl) {
    await mainWindow.loadURL(devUrl)
  } else {
    await mainWindow.loadFile(path.resolve(__dirname, '../../src/renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    compiler.stop()
    webviews.dispose()
    skylineWorker.dispose()
  })
}

if (typeof process !== 'undefined' && (process.versions as Record<string, string>).electron) {
  void launchDesktopDevtools()
}
