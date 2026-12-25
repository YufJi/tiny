import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DESKTOP_IPC, type DesktopSkylineFrameNotice } from '../shared/protocol'
import { DesktopCompilerService } from './compiler-service'
import { DesktopWebViewManager, type ContentViewHostLike, type WebContentsViewLike } from './webview-manager'
import { DesktopSkylineWorkerHost } from '../utility/skyline-worker'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/**
 * Electron Main process bootstrap for Tiny Desktop DevTools (ADR-0036 Phase 4).
 *
 * Orchestrates:
 * - Main `BrowserWindow` hosting the React DevTools shell & `@tiny/devtool-simulator`
 * - `DesktopWebViewManager` (`WebContentsView` per WebView mini-program page)
 * - Isolated `utilityProcess` (or in-process `DesktopSkylineWorkerHost` fallback in tests)
 *   running the Headless Flutter Skyline Embedder + `@tiny/runtime` Service thread
 * - In-process `DesktopCompilerService` powered by `@tiny/cli`
 */
export async function launchDesktopDevtools(): Promise<void> {
  const electron = await (Function('return import("electron")')() as Promise<{
    app: { whenReady(): Promise<void>; quit(): void; on(event: string, cb: () => void): void }
    BrowserWindow: new (opts: Record<string, unknown>) => {
      contentView: ContentViewHostLike
      webContents: { send(ch: string, payload: unknown): void }
      loadURL(url: string): Promise<void>
      loadFile(file: string): Promise<void>
      on(event: string, cb: () => void): void
    }
    WebContentsView: new (opts: Record<string, unknown>) => WebContentsViewLike
    ipcMain: {
      handle(ch: string, fn: (_e: unknown, payload: any) => unknown): void
      on(ch: string, fn: (_e: unknown, payload: any) => void): void
    }
  }>)

  await electron.app.whenReady()

  const mainWindow = new electron.BrowserWindow({
    width: 1320,
    height: 920,
    title: 'Tiny Desktop DevTools (WebView + Skyline)',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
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

  const skylineHost = new DesktopSkylineWorkerHost((notice: DesktopSkylineFrameNotice) => {
    mainWindow.webContents.send(DESKTOP_IPC.skylineFrameReady, notice)
  })

  const compiler = new DesktopCompilerService()

  electron.ipcMain.handle(DESKTOP_IPC.webviewEnsure, (_e, p) => webviews.ensurePage(p.pageId, p.url))
  electron.ipcMain.handle(DESKTOP_IPC.webviewLayout, (_e, layout) => webviews.updateLayout(layout))
  electron.ipcMain.handle(DESKTOP_IPC.webviewFocus, (_e, p) => webviews.focusPage(p.pageId))
  electron.ipcMain.handle(DESKTOP_IPC.webviewHideAll, () => webviews.hideAll())
  electron.ipcMain.handle(DESKTOP_IPC.webviewDestroy, (_e, p) => webviews.destroyPage(p.pageId))

  electron.ipcMain.handle(DESKTOP_IPC.skylineEnsure, (_e, p) =>
    skylineHost.handleCommand({ type: 'ensurePage', ...p }),
  )
  electron.ipcMain.handle(DESKTOP_IPC.skylineResize, (_e, p) => {
    skylineHost.handleCommand({ type: 'resize', ...p })
  })
  electron.ipcMain.handle(DESKTOP_IPC.skylineFocus, (_e, p) => {
    webviews.hideAll()
    skylineHost.handleCommand({ type: 'focusPage', pageId: p.pageId })
  })
  electron.ipcMain.handle(DESKTOP_IPC.skylineDestroy, (_e, p) => {
    skylineHost.handleCommand({ type: 'destroyPage', pageId: p.pageId })
  })
  electron.ipcMain.on(DESKTOP_IPC.skylinePointer, (_e, payload) => {
    skylineHost.handleCommand({ type: 'pointer', payload })
  })
  electron.ipcMain.on(DESKTOP_IPC.skylineTextInput, (_e, jsonPayload) => {
    skylineHost.handleCommand({ type: 'textInput', jsonPayload })
  })
  electron.ipcMain.on(DESKTOP_IPC.skylineHighlight, (_e, p) => {
    skylineHost.handleCommand({ type: 'setHighlight', ...p })
  })
  electron.ipcMain.handle(DESKTOP_IPC.skylineInspectPoint, (_e, p) =>
    skylineHost.inspectPoint(p.pageId, p.x, p.y),
  )
  electron.ipcMain.handle(DESKTOP_IPC.compilerBuild, (_e, p) =>
    compiler.buildOnce(p.projectDir, p.outDir),
  )

  const devUrl = process.env.TINY_DEVTOOL_URL
  if (devUrl) {
    await mainWindow.loadURL(devUrl)
  } else {
    await mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    compiler.stop()
    webviews.dispose()
    skylineHost.dispose()
  })
}

if (typeof process !== 'undefined' && (process.versions as Record<string, string>).electron) {
  void launchDesktopDevtools()
}
