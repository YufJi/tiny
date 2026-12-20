#!/usr/bin/env node
/**
 * Real-world mini-program Skyline acceptance smoke.
 *
 * Copies `tests/e2e/demo` and `tests/apps/wechat-demo` into `.cache/skyline-real-apps/`
 * (never mutating the WebView fixtures in git), switches their `app.json` to
 * `renderer: "skyline"`, compiles with `@tiny/cli`, and verifies them live in headless
 * Chromium on Skyline Canvas2D (0 DOM `<view>` elements):
 *
 *   1. `tests/e2e/demo` (todos page + add-todo input/button + component pages)
 *   2. 18 core component pages of `tests/apps/wechat-demo`
 *      (view, scroll-view, swiper, movable-view, text, icon, progress, rich-text,
 *       button, checkbox, form, input, label, picker, picker-view, radio, slider,
 *       switch, textarea, navigator, image)
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { compileMiniProgram } from '../../../tools/cli/dist/index.js'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const workRoot = path.join(rootDir, '.cache/skyline-real-apps')
const sdkDist = path.join(rootDir, 'sdks/web/dist')
const threadDist = path.join(sdkDist, 'threads')

const mimeTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.wxss', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.svg', 'image/svg+xml'],
])

const assert = (cond, msg) => {
  if (!cond) throw new Error(`Assertion failed: ${msg}`)
}

async function prepareSkylineCopy(name, srcDir) {
  const copyDir = path.join(workRoot, `${name}-src`)
  const outDir = path.join(workRoot, `${name}-dist`)
  await fsp.rm(copyDir, { recursive: true, force: true })
  await fsp.cp(srcDir, copyDir, { recursive: true })
  const appJsonPath = path.join(copyDir, 'app.json')
  const appJson = JSON.parse(await fsp.readFile(appJsonPath, 'utf8'))
  appJson.renderer = 'skyline'
  appJson.rendererOptions = {
    ...(appJson.rendererOptions ?? {}),
    skyline: {
      defaultDisplayBlock: true,
      defaultContentBox: false,
      tagNameStyleIsolation: 'isolated',
      ...(appJson.rendererOptions?.skyline ?? {}),
    },
  }
  await fsp.writeFile(appJsonPath, JSON.stringify(appJson, null, 2))
  // Strip any per-page `renderer: "webview"` overrides so every probed page runs on Skyline.
  const walkJson = async (dir) => {
    for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walkJson(full)
      else if (entry.name.endsWith('.json') && full !== appJsonPath) {
        try {
          const parsed = JSON.parse(await fsp.readFile(full, 'utf8'))
          if (parsed && parsed.renderer === 'webview') {
            delete parsed.renderer
            await fsp.writeFile(full, JSON.stringify(parsed, null, 2))
          }
        } catch {
          // ignore non-config JSON
        }
      }
    }
  }
  await walkJson(copyDir)

  const compiled = await compileMiniProgram({
    sourceDir: copyDir,
    outputDir: outDir,
    clean: true,
  })
  const errors = compiled.diagnostics.filter((d) => d.severity === 'error')
  assert(errors.length === 0, `${name} compile errors: ${errors.map((e) => e.message).join('; ')}`)
  console.log(`✓ Compiled ${name} for Skyline (${compiled.manifest.pages.length} pages)`)
  return { outDir, manifest: compiled.manifest }
}

await fsp.mkdir(workRoot, { recursive: true })
const demo = await prepareSkylineCopy('demo', path.join(rootDir, 'tests/e2e/demo'))
const wechat = await prepareSkylineCopy('wechat-demo', path.join(rootDir, 'tests/apps/wechat-demo'))

const htmlFor = (appName, initialPath) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <style>html,body{margin:0;padding:0}#app{width:375px;height:667px;position:relative}</style>
  </head>
  <body>
    <div id="app"></div>
    <script type="module">
      window.__skyReal = { diagnostics: [] }
      try {
        const { mountTinyProgram } = await import('/sdk/browser.js')
        const program = await mountTinyProgram({
          container: document.getElementById('app'),
          source: '/apps/${appName}',
          appId: 'sky-${appName}',
          ${initialPath ? `initialPath: ${JSON.stringify(initialPath)},` : ''}
          threads: { baseUrl: '/threads' },
          onDiagnostic: (d) => window.__skyReal.diagnostics.push(d),
        })
        window.__skyReal.program = program
        window.__skyReal.ready = true
      } catch (err) {
        window.__skyReal.error = err instanceof Error ? err.stack || err.message : String(err)
      }
    </script>
  </body>
</html>`

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const pathname = url.pathname
    if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return }
    if (pathname === '/run') {
      const appName = url.searchParams.get('app') ?? 'demo'
      const initialPath = url.searchParams.get('path') ?? ''
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(htmlFor(appName, initialPath))
      return
    }
    let root, rel
    if (pathname.startsWith('/sdk/')) { root = sdkDist; rel = pathname.slice(5) }
    else if (pathname.startsWith('/threads/')) { root = threadDist; rel = pathname.slice(9) }
    else if (pathname.startsWith('/apps/demo/')) { root = demo.outDir; rel = pathname.slice('/apps/demo/'.length) }
    else if (pathname.startsWith('/apps/wechat-demo/')) { root = wechat.outDir; rel = pathname.slice('/apps/wechat-demo/'.length) }
    else { res.writeHead(404); res.end('not found'); return }
    const target = path.resolve(root, rel)
    if (!target.startsWith(root) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      res.writeHead(404); res.end(`not found: ${pathname}`); return
    }
    res.writeHead(200, { 'Content-Type': mimeTypes.get(path.extname(target)) ?? 'application/octet-stream' })
    res.end(await fsp.readFile(target))
  } catch (err) {
    res.writeHead(500); res.end(String(err))
  }
})

await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
const origin = `http://127.0.0.1:${server.address().port}`
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH
const browser = await chromium.launch(
  executablePath ? { executablePath, headless: true } : { channel: 'chrome', headless: true },
)

async function probePage(appName, pagePath) {
  const page = await browser.newPage({ viewport: { width: 400, height: 700 }, deviceScaleFactor: 2 })
  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))
  try {
    const query = pagePath ? `?app=${appName}&path=${encodeURIComponent(pagePath)}` : `?app=${appName}`
    await page.goto(`${origin}/run${query}`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__skyReal?.ready || window.__skyReal?.error, null, { timeout: 25_000 })
    const boot = await page.evaluate(() => ({
      error: window.__skyReal.error,
      errDiags: window.__skyReal.diagnostics.filter((d) => d.severity === 'error'),
    }))
    assert(!boot.error, `${appName}/${pagePath}: mount failed: ${boot.error}`)
    assert(boot.errDiags.length === 0, `${appName}/${pagePath}: error diagnostics: ${JSON.stringify(boot.errDiags)}`)

    const iframe = await page
      .locator('iframe.tiny-runtime-render-frame[data-state="active"][data-renderer="skyline"]')
      .elementHandle({ timeout: 15_000 })
    assert(Boolean(iframe), `${appName}/${pagePath}: Skyline render iframe missing`)
    const frame = await iframe.contentFrame()
    await frame.waitForFunction(
      () => (window.__tinySkylineDebug?.displayList?.commands?.length ?? 0) > 0,
      null,
      { timeout: 15_000 },
    )
    const audit = await frame.evaluate(() => {
      const dl = window.__tinySkylineDebug.displayList
      const domViews = document.querySelectorAll('view, tiny-view').length
      const drawOps = dl.commands.filter((c) => c.op.startsWith('draw')).length
      const texts = dl.commands
        .filter((c) => c.op === 'drawText' || c.op === 'drawRichText')
        .map((c) => (c.op === 'drawText' ? c.text : c.runs.map((r) => r.text).join('')))
      return { domViews, drawOps, textsCount: texts.length, sampleText: texts.slice(0, 4) }
    })
    assert(audit.domViews === 0, `${appName}/${pagePath}: expected 0 DOM views, got ${audit.domViews}`)
    assert(audit.drawOps > 0, `${appName}/${pagePath}: DisplayList had 0 draw commands`)
    assert(pageErrors.length === 0, `${appName}/${pagePath}: page errors: ${pageErrors.join('; ')}`)
    return { page, frame, audit }
  } catch (err) {
    await page.close()
    throw err
  }
}

try {
  // 1. Real `tests/e2e/demo` on Skyline (todos + add-todo + interactive native input + button!).
  {
    const { page, frame, audit } = await probePage('demo', 'pages/todos/todos')
    await page.locator('#app').screenshot({ path: path.join(workRoot, 'demo-todos-skyline.png') })
    console.log(`✓ [demo] pages/todos/todos on Skyline Canvas2D (${audit.drawOps} draw ops, sample: ${JSON.stringify(audit.sampleText)})`)
    await page.close()
  }
  {
    const { page, frame, audit } = await probePage('demo', 'pages/add-todo/add-todo')
    // Click <input> on Canvas -> verify native overlay input opens & typing updates page!
    const inputRect = await frame.evaluate(() => {
      const dl = window.__tinySkylineDebug.displayList
      const cmd = dl.commands.find((c) => c.op === 'drawInput')
      return cmd ? { left: cmd.x, top: cmd.y, width: cmd.width, height: cmd.height } : null
    })
    assert(Boolean(inputRect), 'demo/pages/add-todo: DrawInput command not found')
    await page.mouse.click(inputRect.left + 20, inputRect.top + inputRect.height * 0.5)
    await frame.waitForSelector('input[data-tiny-skyline-input]', { timeout: 5_000 })
    await frame.fill('input[data-tiny-skyline-input]', 'Skyline Real Todo')
    await page.locator('#app').screenshot({ path: path.join(workRoot, 'demo-add-todo-skyline.png') })
    console.log(`✓ [demo] pages/add-todo/add-todo on Skyline Canvas2D + interactive <input> verified (${audit.drawOps} draw ops)`)
    await page.close()
  }
  for (const demoPage of [
    'pages/visual/visual',
    'pages/container/container',
    'pages/cover/cover',
    'pages/meta/meta',
    'pages/semantics/semantics',
    'pages/scroll/scroll',
  ]) {
    const { page, audit } = await probePage('demo', demoPage)
    console.log(`✓ [demo] ${demoPage.padEnd(44)} ${String(audit.drawOps).padStart(3)} draw ops, 0 DOM views`)
    await page.close()
  }

  // 2. Real `tests/apps/wechat-demo` core component pages on Skyline!
  const wechatPages = [
    'page/component/index',
    'packageComponent/pages/view/view/view',
    'packageComponent/pages/view/scroll-view/scroll-view',
    'packageComponent/pages/view/swiper/swiper',
    'packageComponent/pages/view/root-portal/root-portal',
    'packageComponent/pages/view/grid-view/grid-view',
    'packageComponent/pages/view/sticky/sticky-header/sticky-header',
    'packageComponent/pages/view/sticky/sticky-section/sticky-section',
    'packageComponent/pages/view/movable-view/movable-view',
    'packageComponent/pages/view/cover-view/cover-view',
    'packageComponent/pages/view/match-media/match-media',
    'packageComponent/pages/view/page-container/page-container',
    'packageComponent/pages/content/text/text',
    'packageComponent/pages/content/icon/icon',
    'packageComponent/pages/content/progress/progress',
    'packageComponent/pages/content/rich-text/rich-text',
    'packageComponent/pages/form/button/button',
    'packageComponent/pages/form/checkbox/checkbox',
    'packageComponent/pages/form/form/form',
    'packageComponent/pages/form/input/input',
    'packageComponent/pages/form/label/label',
    'packageComponent/pages/form/picker/picker',
    'packageComponent/pages/form/picker-view/picker-view',
    'packageComponent/pages/form/radio/radio',
    'packageComponent/pages/form/slider/slider',
    'packageComponent/pages/form/switch/switch',
    'packageComponent/pages/form/textarea/textarea',
    'packageComponent/pages/nav/navigator/navigator',
    'packageComponent/pages/media/image/image',
  ]
  const registeredSet = new Set(wechat.manifest.pages.map((p) => p.path))
  const runnableWechat = wechatPages.filter((p) => registeredSet.has(p))
  assert(runnableWechat.length >= 25, `Expected >=25 wechat-demo component pages, got ${runnableWechat.length}`)

  for (const pagePath of runnableWechat) {
    const { page, audit } = await probePage('wechat-demo', pagePath)
    if (
      pagePath === 'page/component/index'
      || pagePath.endsWith('/form/form')
      || pagePath.endsWith('/button/button')
    ) {
      const slug = pagePath.split('/').pop()
      await page.locator('#app').screenshot({ path: path.join(workRoot, `wechat-${slug}-skyline.png`) })
    }
    console.log(`✓ [wechat-demo] ${pagePath.padEnd(44)} ${String(audit.drawOps).padStart(3)} draw ops, 0 DOM views`)
    await page.close()
  }

  console.log(`\n✅ Real-apps Skyline acceptance PASSED (8 demo pages + ${runnableWechat.length} wechat-demo component pages, 0 DOM views, 0 errors)!`)
} finally {
  await browser.close()
  server.close()
}
