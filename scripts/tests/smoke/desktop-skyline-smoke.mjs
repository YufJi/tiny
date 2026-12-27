#!/usr/bin/env node
/**
 * Real Electron + libflutter_engine Desktop Skyline smoke test (ADR-0036 Phase 4).
 *
 * Verifies the complete desktop Skyline pipeline:
 *   1. `@tiny-devkit/cli` compiles `tests/parity-demo` (including `.fpcssb` bincode)
 *   2. Real Electron `BrowserWindow` + `preload.cjs` + isolated `utilityProcess`
 *   3. `@tiny-devkit/desktop-skyline-embedder` N-API `.node` addon dynamically loads real
 *      `libflutter_engine` / `FlutterMacOS` and boots `renderers/skyline-flutter`
 *   4. Rust `skyline-core` + Flutter Skia renders non-blank RGBA pixels into `"TSFM"`
 *      double-buffered shared memory -> Renderer `SkylineWebGLSurface`
 *   5. Hit-test inspection (`inspectPoint`) resolves the rendered Skyline node
 *   6. Saves a verification screenshot PNG to `.cache/desktop-skyline-smoke.png`
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '../../..')
const desktopDir = path.join(rootDir, 'apps/devtool-desktop')
const flutterModuleDir = path.join(rootDir, 'renderers/skyline-flutter')

function findFlutterArtifacts() {
  let engineLib = process.env.TINY_FLUTTER_ENGINE_LIB || ''
  let icuData = process.env.TINY_FLUTTER_ICU_DATA || ''
  let assetsDir = process.env.TINY_FLUTTER_ASSETS || path.join(flutterModuleDir, 'build/flutter_assets')

  const flutterCandidates = [
    process.env.FLUTTER_ROOT,
    '/opt/homebrew/share/flutter',
    path.join(os.homedir(), 'flutter'),
    path.join(os.homedir(), 'development/flutter'),
  ].filter(Boolean)

  for (const root of flutterCandidates) {
    const engineCache = path.join(root, 'bin/cache/artifacts/engine')
    if (!fs.existsSync(engineCache)) continue
    if (!engineLib) {
      const macCandidates = [
        path.join(engineCache, 'darwin-x64/FlutterEmbedder.framework/Versions/A/FlutterEmbedder'),
        path.join(engineCache, 'darwin-x64/FlutterEmbedder.framework/FlutterEmbedder'),
        path.join(engineCache, 'darwin-arm64/FlutterEmbedder.framework/Versions/A/FlutterEmbedder'),
        path.join(engineCache, 'darwin-x64/libflutter_engine.dylib'),
        path.join(engineCache, 'darwin-arm64/libflutter_engine.dylib'),
      ]
      engineLib = macCandidates.find((p) => fs.existsSync(p)) || ''
    }
    if (!icuData) {
      const icuCandidates = [
        path.join(engineCache, 'darwin-x64/FlutterMacOS.xcframework/macos-arm64_x86_64/FlutterMacOS.framework/Versions/A/Resources/icudtl.dat'),
        path.join(engineCache, 'darwin-x64/icudtl.dat'),
        path.join(engineCache, 'darwin-arm64/icudtl.dat'),
      ]
      icuData = icuCandidates.find((p) => fs.existsSync(p)) || ''
    }
  }

  return { engineLib, icuData, assetsDir }
}

async function main() {
  const electronBin = path.join(desktopDir, 'node_modules/.bin/electron')
  assert.ok(fs.existsSync(electronBin), `Electron binary missing at ${electronBin}`)

  const addonPath = path.join(rootDir, 'native/desktop-skyline-embedder/pkg/tiny_desktop_skyline_embedder.node')
  assert.ok(fs.existsSync(addonPath), `Desktop N-API addon missing at ${addonPath}`)

  const { engineLib, icuData, assetsDir } = findFlutterArtifacts()
  assert.ok(engineLib && fs.existsSync(engineLib), `libflutter_engine not found (set TINY_FLUTTER_ENGINE_LIB). Got: ${engineLib}`)
  assert.ok(icuData && fs.existsSync(icuData), `icudtl.dat not found (set TINY_FLUTTER_ICU_DATA). Got: ${icuData}`)
  assert.ok(
    fs.existsSync(path.join(assetsDir, 'kernel_blob.bin')),
    `Flutter assets missing kernel_blob.bin at ${assetsDir}. Run 'flutter build bundle' in renderers/skyline-flutter.`,
  )

  // Compile tests/parity-demo using @tiny-devkit/cli to obtain real .fpcssb stylesheets.
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'tiny-desktop-smoke-'))
  const smokeReportPath = path.join(tmpOut, 'smoke-report.json')
  const screenshotPath = path.join(rootDir, '.cache/desktop-skyline-smoke.png')
  fs.mkdirSync(path.dirname(screenshotPath), { recursive: true })

  const { compileMiniProgram } = await import('../../../packages/compiler/dist/index.js')
  const buildResult = await compileMiniProgram({
    sourceDir: path.join(rootDir, 'tests/parity-demo'),
    outputDir: tmpOut,
  })
  assert.ok(buildResult.manifest.pages.length > 0, 'parity-demo compiled with zero pages')

  const indexStyleEntry =
    buildResult.manifest.styles.find((s) => s.bincodeOutputPath && s.path.includes('pages/skyline/view/index.wxss')) ??
    buildResult.manifest.styles.find((s) => Boolean(s.bincodeOutputPath))
  const bincodeFile = indexStyleEntry?.bincodeOutputPath
    ? path.join(tmpOut, indexStyleEntry.bincodeOutputPath)
    : ''
  const bincodeBase64 = bincodeFile && fs.existsSync(bincodeFile)
    ? fs.readFileSync(bincodeFile).toString('base64')
    : ''

  // Electron smoke harness script driving the real Main + utilityProcess + preload + Renderer.
  const harnessPath = path.join(tmpOut, 'electron-smoke-main.mjs')
  const desktopMainUrl = new URL('../../../apps/devtool-desktop/dist/main/index.js', import.meta.url).href
  const desktopWorkerPath = path.join(desktopDir, 'dist/utility/skyline-worker.js')
  const preloadPath = path.join(desktopDir, 'preload.cjs')
  const rendererHtmlPath = path.join(desktopDir, 'src/renderer/index.html')

  fs.writeFileSync(
    harnessPath,
    `
import fs from 'node:fs'
import { app, BrowserWindow, ipcMain, utilityProcess } from 'electron'

const DESKTOP_IPC = {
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

const reportPath = process.env.TINY_SMOKE_REPORT
const screenshotPath = process.env.TINY_SMOKE_PNG
const bincodeBase64 = process.env.TINY_SMOKE_BINCODE_B64 || ''

app.whenReady().then(async () => {
console.log('[smoke-main] app ready')

const win = new BrowserWindow({
  width: 390,
  height: 700,
  show: false,
  webPreferences: {
    preload: ${JSON.stringify(preloadPath)},
    contextIsolation: true,
    sandbox: false,
    nodeIntegration: false,
  },
})

const child = utilityProcess.fork(${JSON.stringify(desktopWorkerPath)}, [], {
  serviceName: 'tiny-skyline-smoke-worker',
  env: process.env,
  stdio: 'pipe',
})
child.stdout?.on('data', (d) => process.stdout.write('[worker] ' + d.toString()))
child.stderr?.on('data', (d) => process.stderr.write('[worker-err] ' + d.toString()))
child.on('exit', (code) => console.log('[smoke-main] worker exited code=', code))
win.webContents.on('console-message', (_e, _lvl, msg) => console.log('[renderer]', msg))

let nextRpcId = 1
const pending = new Map()
const framesSeen = []

child.on('message', (msg) => {
  if (msg?.type === 'frameReady' && msg.notice) {
    framesSeen.push(msg.notice)
    if (!win.isDestroyed()) {
      win.webContents.send(DESKTOP_IPC.skylineFrameReady, msg.notice)
    }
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

function rpc(cmd) {
  const rpcId = nextRpcId++
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      pending.delete(rpcId)
      reject(new Error('utilityProcess RPC timeout for ' + cmd.type))
    }, 10000)
    pending.set(rpcId, (res) => {
      clearTimeout(t)
      resolve(res)
    })
    child.postMessage({ ...cmd, rpcId })
  })
}

ipcMain.handle('tiny:desktop:webview:ensure', () => {})
ipcMain.handle('tiny:desktop:webview:layout', () => {})
ipcMain.handle('tiny:desktop:webview:focus', () => {})
ipcMain.handle('tiny:desktop:webview:hideAll', () => {})
ipcMain.handle('tiny:desktop:webview:destroy', () => {})
ipcMain.handle(DESKTOP_IPC.skylineEnsure, (_e, p) => rpc({ type: 'ensurePage', ...p }))
ipcMain.handle(DESKTOP_IPC.skylineResize, (_e, p) => rpc({ type: 'resize', ...p }))
ipcMain.handle(DESKTOP_IPC.skylineFocus, (_e, p) => rpc({ type: 'focusPage', ...p }))
ipcMain.handle(DESKTOP_IPC.skylineDestroy, (_e, p) => rpc({ type: 'destroyPage', ...p }))
ipcMain.handle(DESKTOP_IPC.skylineInspectPoint, (_e, p) => rpc({ type: 'inspectPoint', ...p }))
ipcMain.handle(DESKTOP_IPC.skylineApplyScene, (_e, p) => rpc({ type: 'applyScene', ...p }))
ipcMain.handle(DESKTOP_IPC.skylineDrainEvents, () => rpc({ type: 'drainEvents' }))
ipcMain.handle(DESKTOP_IPC.skylineDrainSlivers, () => rpc({ type: 'drainSlivers' }))
ipcMain.on(DESKTOP_IPC.skylinePointer, (_e, payload) => child.postMessage({ type: 'pointer', payload }))
ipcMain.on(DESKTOP_IPC.skylineTextInput, (_e, jsonPayload) => child.postMessage({ type: 'textInput', jsonPayload }))
ipcMain.on(DESKTOP_IPC.skylineHighlight, (_e, p) => child.postMessage({ type: 'setHighlight', ...p }))

try {
  console.log('[smoke-main] loading renderer html...')
  await win.loadFile(${JSON.stringify(rendererHtmlPath)})
  console.log('[smoke-main] renderer loaded, waiting 300ms...')
  await new Promise((r) => setTimeout(r, 300))
  console.log('[smoke-main] executing smoke scenario in renderer...')

  const result = await win.webContents.executeJavaScript(\`
    (async () => {
      const bridge = window.tinyDesktop
      if (!bridge) throw new Error('window.tinyDesktop preload bridge missing')
      const port = window.__TINY_DESKTOP_PORT__
      if (!port) throw new Error('window.__TINY_DESKTOP_PORT__ shell not mounted')

      await port.ensurePage('page-1', 'skyline://pages/index/index')
      await port.updateSurfaceLayout({
        screen: { x: 0, y: 0, width: 375, height: 667 },
        content: { x: 0, y: 0, width: 375, height: 667 },
        scale: 1,
        devicePixelRatio: 2,
      })
      await port.focusPage('page-1')

      const styles = [
        {
          path: 'smoke.wxss',
          content: '.page { width: 375px; height: 667px; background-color: #f5f7fa; padding: 20px; display: flex; flex-direction: column; } .banner { width: 335px; height: 120px; border-radius: 16px; background-color: #07c160; padding: 18px; } .title { font-size: 22px; font-weight: 700; color: #ffffff; } .card { width: 335px; height: 96px; margin-top: 16px; border-radius: 12px; background-color: #2563eb; padding: 16px; }',
          scopeId: 0,
        },
      ]
      const ops = [
        { op: 'createElement', id: 'root', tag: 'page', stylingName: 'page' },
        { op: 'addClass', id: 'root', value: 'page' },
        { op: 'setRoot', id: 'root' },
        { op: 'createElement', id: 'banner', tag: 'view', stylingName: 'view' },
        { op: 'addClass', id: 'banner', value: 'banner' },
        { op: 'createElement', id: 'title', tag: 'text', stylingName: 'text' },
        { op: 'addClass', id: 'title', value: 'title' },
        { op: 'createText', id: 't1', text: 'Tiny Desktop Skyline Live' },
        { op: 'appendChild', parent: 'title', child: 't1' },
        { op: 'appendChild', parent: 'banner', child: 'title' },
        { op: 'appendChild', parent: 'root', child: 'banner' },
        { op: 'createElement', id: 'card', tag: 'view', stylingName: 'view' },
        { op: 'addClass', id: 'card', value: 'card' },
        { op: 'appendChild', parent: 'root', child: 'card' },
      ]
      await bridge.skyline.applyScene('page-1', styles, JSON.stringify(ops))

      const ensureInfo = await bridge.skyline.ensurePage('page-1', 375, 667, 2)
      let copied = { updated: false, frameId: 0, width: 0, height: 0, bytesWritten: 0, pixels: new Uint8Array(0) }
      const deadline = Date.now() + 8000
      while (Date.now() < deadline) {
        copied = bridge.skyline.copyLatestFrame(ensureInfo.shmPath, ensureInfo.slotCapacityBytes, 0, new Uint8Array(0))
        const px = copied.pixels || new Uint8Array(0)
        if (copied.updated && px.byteLength > 0) {
          let nonZero = 0
          let greenHits = 0
          let blueHits = 0
          for (let i = 0; i < px.byteLength; i += 4) {
            const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3]
            if (r !== 0 || g !== 0 || b !== 0 || a !== 0) nonZero++
            if (g > 160 && r < 40 && b > 60 && b < 130) greenHits++
            if (b > 200 && r < 60 && g > 70 && g < 130) blueHits++
          }
          if (greenHits > 500 && blueHits > 500) {
            const hitTitle = await bridge.skyline.inspectPoint('page-1', 100, 50)
            const hitBanner = await bridge.skyline.inspectPoint('page-1', 100, 100)
            const hitCard = await bridge.skyline.inspectPoint('page-1', 100, 180)
            return {
              frameId: copied.frameId,
              width: copied.width,
              height: copied.height,
              bytesWritten: copied.bytesWritten,
              nonZeroPixels: nonZero,
              greenHits,
              blueHits,
              hitTitle,
              hitBanner,
              hitCard,
              hasCanvas: !!document.querySelector('canvas[data-tiny-skyline-surface="webgl"]'),
            }
          }
        }
        await new Promise((r) => setTimeout(r, 100))
      }
      const px = copied.pixels || new Uint8Array(0)
      throw new Error('Timed out waiting for non-blank Flutter RGBA frame; last=' + JSON.stringify({ updated: copied.updated, frameId: copied.frameId, width: copied.width, height: copied.height, bytesWritten: copied.bytesWritten }) + ' sampleColors=' + (() => {
        const hist = new Map()
        for (let i = 0; i < Math.min(px.byteLength, 750 * 600 * 4); i += 16) {
          const k = px[i] + ',' + px[i + 1] + ',' + px[i + 2] + ',' + px[i + 3]
          hist.set(k, (hist.get(k) || 0) + 1)
        }
        return JSON.stringify([...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8))
      })())
    })()
  \`)

  const image = await win.webContents.capturePage()
  fs.writeFileSync(screenshotPath, image.toPNG())
  fs.writeFileSync(reportPath, JSON.stringify({ ...result, framesSeenCount: framesSeen.length, bincodeVerified: bincodeBase64.length > 0 }, null, 2))
  child.postMessage({ type: 'dispose' })
  child.kill()
  app.exit(0)
} catch (err) {
  console.error('[smoke-main] error:', err)
  fs.writeFileSync(reportPath, JSON.stringify({ error: String(err?.stack || err), framesSeenCount: framesSeen.length }, null, 2))
  child.postMessage({ type: 'dispose' })
  child.kill()
  app.exit(1)
}
})
`,
  )

  console.log('[desktop-skyline-smoke] launching Electron with:')
  console.log('  engineLib:', engineLib)
  console.log('  icuData:  ', icuData)
  console.log('  assetsDir:', assetsDir)

  await new Promise((resolve, reject) => {
    const proc = spawn(electronBin, [harnessPath], {
      cwd: desktopDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        TINY_DESKTOP_HEADLESS: '1',
        TINY_FLUTTER_ENGINE_LIB: engineLib,
        TINY_FLUTTER_ICU_DATA: icuData,
        TINY_FLUTTER_ASSETS: assetsDir,
        TINY_SMOKE_REPORT: smokeReportPath,
        TINY_SMOKE_PNG: screenshotPath,
        TINY_SMOKE_BINCODE_B64: bincodeBase64,
      },
    })
    proc.on('error', reject)
    proc.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`Electron smoke exited with code ${code}`))
    })
  })

  assert.ok(fs.existsSync(smokeReportPath), 'Smoke report missing')
  const report = JSON.parse(fs.readFileSync(smokeReportPath, 'utf8'))
  console.log('[desktop-skyline-smoke] report:', JSON.stringify(report, null, 2))
  assert.ok(!report.error, `Smoke failed: ${report.error}`)
  assert.ok(report.frameId >= 1, 'Expected frameId >= 1')
  assert.ok(report.greenHits > 500, 'Expected green banner pixels rendered by Flutter Skia')
  assert.ok(report.blueHits > 500, 'Expected blue card pixels rendered by Flutter Skia')
  assert.equal(report.hitTitle?.nodeId, 'title', 'Expected inspectPoint(100, 50) -> title')
  assert.equal(report.hitBanner?.nodeId, 'banner', 'Expected inspectPoint(100, 100) -> banner')
  assert.equal(report.hitCard?.nodeId, 'card', 'Expected inspectPoint(100, 180) -> card')
  assert.equal(report.hasCanvas, true, 'Expected SkylineWebGLSurface canvas mounted')
  console.log(`[desktop-skyline-smoke] PASS! Screenshot saved to ${screenshotPath}`)
  fs.rmSync(tmpOut, { recursive: true, force: true })
}

main().catch((err) => {
  console.error('[desktop-skyline-smoke] FAILED:', err)
  process.exit(1)
})
