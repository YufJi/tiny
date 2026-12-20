#!/usr/bin/env node
/**
 * End-to-end browser verification for Tiny's Skyline `<view>` core pipeline:
 *
 *   WXML + raw WXSS + 'worklet' JS
 *     -> @tiny/cli
 *     -> glass-easel BackendMode.Composed (service thread)
 *     -> Rust tiny-skyline-core WASM (float-pigment-css + float-pigment-forest)
 *     -> Canvas2D DisplayList + HitTest + hover-class + SelectorQuery + Worklet
 *     -> Hybrid Skyline <-> WebView multi-page navigation
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { compileMiniProgram } from '../../../tools/cli/dist/index.js'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const smokeDir = path.join(rootDir, '.cache/skyline-smoke')
const fixtureOutput = path.join(smokeDir, 'miniprogram')
const screenshotPath = path.join(smokeDir, 'skyline-view-demo.png')
const animatedScreenshotPath = path.join(smokeDir, 'skyline-view-demo-animated.png')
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
])

const assert = (cond, msg) => {
  if (!cond) throw new Error(`Assertion failed: ${msg}`)
}

const compiled = await compileMiniProgram({
  sourceDir: path.join(rootDir, 'tests/skyline/view-demo'),
  outputDir: fixtureOutput,
  clean: true,
})
const compileErrors = compiled.diagnostics.filter((d) => d.severity === 'error')
assert(
  compileErrors.length === 0,
  `Skyline fixture compile errors: ${compileErrors.map((d) => d.message).join('; ')}`,
)
const unsupported = compiled.diagnostics.filter((d) => d.code === 'PAGE_RENDERER_UNSUPPORTED')
assert(unsupported.length === 0, `Unexpected PAGE_RENDERER_UNSUPPORTED: ${JSON.stringify(unsupported)}`)
console.log('✓ Compiled tests/skyline/view-demo with 0 errors')

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Tiny Skyline Smoke</title>
    <style>html,body{margin:0;padding:0;background:#111}#app{width:375px;height:667px;position:relative}</style>
  </head>
  <body>
    <div id="app"></div>
    <script type="module">
      window.__skylineSmoke = { diagnostics: [] }
      try {
        const { mountTinyProgram } = await import('/sdk/browser.js')
        const program = await mountTinyProgram({
          container: document.getElementById('app'),
          source: '/miniprogram',
          appId: 'skyline-view-demo',
          threads: { baseUrl: '/threads' },
          onDiagnostic: (d) => window.__skylineSmoke.diagnostics.push(d),
        })
        window.__skylineSmoke.program = program
        window.__skylineSmoke.ready = true
      } catch (err) {
        window.__skylineSmoke.error = err instanceof Error ? err.stack || err.message : String(err)
      }
    </script>
  </body>
</html>`

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    if (pathname === '/' || pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(html)
      return
    }
    if (pathname === '/favicon.ico') {
      res.writeHead(204)
      res.end()
      return
    }
    let root
    let rel
    if (pathname.startsWith('/sdk/')) {
      root = sdkDist
      rel = pathname.slice('/sdk/'.length)
    } else if (pathname.startsWith('/threads/')) {
      root = threadDist
      rel = pathname.slice('/threads/'.length)
    } else if (pathname.startsWith('/miniprogram/')) {
      root = fixtureOutput
      rel = pathname.slice('/miniprogram/'.length)
    } else {
      res.writeHead(404)
      res.end('not found')
      return
    }
    const target = path.resolve(root, rel)
    if (!target.startsWith(root) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      res.writeHead(404)
      res.end(`not found: ${pathname}`)
      return
    }
    const ext = path.extname(target)
    res.writeHead(200, { 'Content-Type': mimeTypes.get(ext) ?? 'application/octet-stream' })
    res.end(await fsp.readFile(target))
  } catch (err) {
    res.writeHead(500)
    res.end(String(err))
  }
})

await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})
const origin = `http://127.0.0.1:${server.address().port}`

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH
const browser = await chromium.launch(
  executablePath ? { executablePath, headless: true } : { channel: 'chrome', headless: true },
)

try {
  const page = await browser.newPage({ viewport: { width: 420, height: 720 }, deviceScaleFactor: 2 })
  const consoleErrors = []
  const pageErrors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => pageErrors.push(err.message))

  await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(
    () => window.__skylineSmoke?.ready || window.__skylineSmoke?.error,
    null,
    { timeout: 30_000 },
  )

  const bootState = await page.evaluate(() => ({
    error: window.__skylineSmoke.error,
    diagnostics: window.__skylineSmoke.diagnostics,
    activePage: window.__skylineSmoke.program?.activePage,
  }))
  assert(!bootState.error, `Mount failed: ${bootState.error}`)
  assert(Boolean(bootState.activePage), 'No active page after mount')

  // 1. Verify Skyline render frame uses Canvas2D and ZERO DOM <view>/<tiny-view> elements.
  const skyIframeHandle = await page
    .locator('iframe.tiny-runtime-render-frame[data-state="active"][data-renderer="skyline"]')
    .elementHandle({ timeout: 15_000 })
  assert(Boolean(skyIframeHandle), 'Active Skyline render iframe not found')
  const skyFrame = await skyIframeHandle.contentFrame()
  assert(Boolean(skyFrame), 'Skyline render iframe contentFrame unavailable')

  await skyFrame.waitForFunction(
    () => Boolean(window.__tinySkylineDebug?.displayList?.commands?.length > 0),
    null,
    { timeout: 15_000 },
  )
  // Wait for onReady SelectorQuery -> setData({ rectSummary }) to finish painting.
  await skyFrame.waitForFunction(
    () => {
      const dl = window.__tinySkylineDebug?.displayList
      const hasRect = dl?.commands?.some((c) => c.op === 'drawText' && c.text.includes('Rect: 170x'))
      const hasImg = dl?.commands?.some((c) => c.op === 'drawRichText' && c.runs?.some((r) => r.text.includes('64x64')))
      return Boolean(hasRect && hasImg)
    },
    null,
    { timeout: 15_000 },
  )

  const initialAudit = await skyFrame.evaluate(() => {
    const domViews = document.querySelectorAll('view, tiny-view').length
    const canvas = document.querySelector('canvas[data-tiny-skyline-canvas="1"]')
    const tree = window.__tinySkylineDebug.inspectTree()
    const dl = window.__tinySkylineDebug.displayList

    const findById = (node, domId) => {
      if (!node) return null
      if (node.domId === domId) return node
      for (const child of node.children ?? []) {
        const hit = findById(child, domId)
        if (hit) return hit
      }
      return null
    }

    const pageCard = findById(tree, 'page-card')
    const badgeBox = findById(tree, 'badge-box')
    const tapBtn = findById(tree, 'tap-btn')
    const animBtn = findById(tree, 'anim-btn')
    const navBtn = findById(tree, 'nav-webview')
    const animBox = findById(tree, 'anim-box')
    const rectInfo = findById(tree, 'rect-info')
    const demoImg = findById(tree, 'demo-img')
    const demoScroll = findById(tree, 'demo-scroll')
    const panBox = findById(tree, 'pan-box')

    const ctx = canvas.getContext('2d')
    const dpr = window.devicePixelRatio || 2
    const samplePixel = (rect) => {
      const px = Math.round((rect.left + rect.width * 0.5) * dpr)
      const py = Math.round((rect.top + Math.min(8, rect.height * 0.25)) * dpr)
      return [...ctx.getImageData(px, py, 1, 1).data]
    }
    const sampleCornerPixel = (rect) => {
      const px = Math.round((rect.left + 8) * dpr)
      const py = Math.round((rect.top + 8) * dpr)
      return [...ctx.getImageData(px, py, 1, 1).data]
    }

    const texts = dl.commands.filter((c) => c.op === 'drawText').map((c) => c.text)
    const richCmd = dl.commands.find((c) => c.op === 'drawRichText')
    const imgCmd = dl.commands.find((c) => c.op === 'drawImage')
    return {
      domViews,
      canvasSize: { w: canvas.width, h: canvas.height },
      pageCardRect: pageCard?.rect,
      badgeRect: badgeBox?.rect,
      tapBtnRect: tapBtn?.rect,
      animBtnRect: animBtn?.rect,
      navBtnRect: navBtn?.rect,
      animBoxId: animBox?.id,
      animBoxRect: animBox?.rect,
      demoImgRect: demoImg?.rect,
      demoScrollRect: demoScroll?.rect,
      panBoxRect: panBox?.rect,
      rectInfoText: rectInfo?.children?.[0]?.text,
      pageCardPixel: pageCard ? samplePixel(pageCard.rect) : null,
      badgePixel: badgeBox ? samplePixel(badgeBox.rect) : null,
      imgEdgePixel: demoImg ? sampleCornerPixel(demoImg.rect) : null,
      richRuns: richCmd?.runs ?? [],
      imgCmd,
      texts,
    }
  })

  assert(initialAudit.domViews === 0, `Expected 0 DOM views, got ${initialAudit.domViews}`)
  assert(initialAudit.canvasSize.w === 750 && initialAudit.canvasSize.h === 1334, `Unexpected DPR canvas size: ${JSON.stringify(initialAudit.canvasSize)}`)
  // 340rpx on 375px viewport = 170px; isolated component badge .card is 260rpx = 130px!
  assert(Math.abs(initialAudit.pageCardRect.width - 170) < 1, `pageCard width=${initialAudit.pageCardRect.width}`)
  assert(Math.abs(initialAudit.badgeRect.width - 130) < 1, `badge width=${initialAudit.badgeRect.width}`)
  // Row layout: badge sits to the right of pageCard (12 + 170 + 10 = 192px).
  assert(Math.abs(initialAudit.badgeRect.left - 192) < 1, `badge left=${initialAudit.badgeRect.left}`)
  // Real pixel check: pageCard is #07c160 (7, 193, 96); isolated badge is #1677ff (22, 119, 255)!
  assert(
    initialAudit.pageCardPixel[0] < 30 && initialAudit.pageCardPixel[1] > 170 && initialAudit.pageCardPixel[2] < 120,
    `Expected green #07c160 pixel on pageCard, got ${JSON.stringify(initialAudit.pageCardPixel)}`,
  )
  assert(
    initialAudit.badgePixel[0] < 45 && initialAudit.badgePixel[1] > 95 && initialAudit.badgePixel[2] > 230,
    `Expected blue #1677ff pixel on isolated badge, got ${JSON.stringify(initialAudit.badgePixel)}`,
  )
  assert(initialAudit.texts.some((t) => t.includes('(skyline)')), `Expected renderer=skyline in text: ${JSON.stringify(initialAudit.texts)}`)
  assert(initialAudit.texts.some((t) => t.includes('Slot OK')), 'Expected composed <slot /> text in badge')
  // Verify <text> + <span> rich inline runs + decode + max-lines.
  assert(
    initialAudit.richRuns.some((r) => r.text === 'Skyline' && r.color[0] === 235 && r.color[1] === 47 && r.color[2] === 150 && r.fontWeight === '700'),
    `Expected pink bold Skyline span run, got ${JSON.stringify(initialAudit.richRuns)}`,
  )
  // Verify <image> decoded 64x64 PNG & painted real orange #fa541c pixels on canvas.
  assert(initialAudit.imgCmd?.naturalWidth === 64 && initialAudit.imgCmd?.naturalHeight === 64, `Image metrics missing: ${JSON.stringify(initialAudit.imgCmd)}`)
  assert(
    initialAudit.imgEdgePixel[0] > 230 && initialAudit.imgEdgePixel[1] > 60 && initialAudit.imgEdgePixel[1] < 110 && initialAudit.imgEdgePixel[2] < 50,
    `Expected orange #fa541c pixel from badge.png, got ${JSON.stringify(initialAudit.imgEdgePixel)}`,
  )
  console.log('✓ Skyline Canvas2D render, DPR pixels, rpx layout, styleScope isolation, <slot />, <text>/<span> & <image> verified')

  // Capture initial rendered Skyline screenshot for visual inspection.
  await page.locator('#app').screenshot({ path: screenshotPath })

  // 2. Tap #tap-btn directly on Canvas -> Rust hit_test -> bindtap -> setData({ count: 1 }).
  const clickAt = async (rect) => {
    const x = rect.left + rect.width * 0.5
    const y = rect.top + rect.height * 0.5
    await page.mouse.click(x, y)
  }
  await clickAt(initialAudit.tapBtnRect)
  await skyFrame.waitForFunction(
    () => window.__tinySkylineDebug?.displayList?.commands?.some((c) => c.op === 'drawText' && c.text === 'Count: 1'),
    null,
    { timeout: 10_000 },
  )
  await clickAt(initialAudit.tapBtnRect)
  await skyFrame.waitForFunction(
    () => window.__tinySkylineDebug?.displayList?.commands?.some((c) => c.op === 'drawText' && c.text === 'Count: 2'),
    null,
    { timeout: 10_000 },
  )
  console.log('✓ Canvas pointer hit-test -> bindtap -> setData incremental Canvas repaint verified (Count: 0 -> 1 -> 2)')

  // 3. Tap #anim-btn -> wx.worklet.timing + applyAnimatedStyle -> opacity & transform update in Rust ShadowTree!
  await clickAt(initialAudit.animBtnRect)
  await skyFrame.waitForFunction(
    (boxId) => {
      const cs = window.__tinySkylineDebug?.computedStyle(boxId, ['opacity'])
      return cs && Number(cs.opacity) <= 0.46
    },
    initialAudit.animBoxId,
    { timeout: 10_000 },
  )
  const animCheck = await skyFrame.evaluate((boxId) => {
    const cs = window.__tinySkylineDebug.computedStyle(boxId, ['opacity'])
    const hasTransform = window.__tinySkylineDebug.displayList.commands.some(
      (c) => c.op === 'transform' && c.matrix[4] > 50,
    )
    return { opacity: Number(cs.opacity), hasTransform }
  }, initialAudit.animBoxId)
  assert(animCheck.opacity <= 0.5 && animCheck.hasTransform, `Worklet animated style did not reach DisplayList: ${JSON.stringify(animCheck)}`)
  await page.locator('#app').screenshot({ path: animatedScreenshotPath })
  console.log(`✓ Worklet timing + applyAnimatedStyle verified (opacity=${animCheck.opacity}, translated=${animCheck.hasTransform})`)

  // 3b. Scroll <scroll-view> via wheel & tap scrolled-in item 4!
  const svRect = initialAudit.demoScrollRect
  await page.mouse.move(svRect.left + svRect.width * 0.5, svRect.top + svRect.height * 0.5)
  await page.mouse.wheel(0, 120)
  await skyFrame.waitForFunction(
    () => window.__tinySkylineDebug?.displayList?.commands?.some((c) => c.op === 'drawText' && /sv=[1-9]\d*/.test(c.text)),
    null,
    { timeout: 10_000 },
  )
  // Click near bottom of scroll-view where Scroll Item 4 scrolled into view.
  await page.mouse.click(svRect.left + svRect.width * 0.5, svRect.top + svRect.height - 18)
  await skyFrame.waitForFunction(
    () => window.__tinySkylineDebug?.displayList?.commands?.some((c) => c.op === 'drawText' && c.text.includes('hit4=1')),
    null,
    { timeout: 10_000 },
  )
  console.log('✓ <scroll-view> wheel scroll, bindscroll & scrolled hit-test verified')

  // 3c. Drag across <pan-gesture-handler worklet:ongesture="onPanGesture">!
  const panRect = initialAudit.panBoxRect
  const panStartX = panRect.left + 20
  const panStartY = panRect.top + panRect.height * 0.5
  await page.mouse.move(panStartX, panStartY)
  await page.mouse.down()
  await page.mouse.move(panStartX + 20, panStartY, { steps: 3 })
  await page.mouse.move(panStartX + 55, panStartY, { steps: 4 })
  await page.mouse.up()
  await skyFrame.waitForFunction(
    () => window.__tinySkylineDebug?.displayList?.commands?.some((c) => {
      if (c.op !== 'drawText') return false
      const m = /dx=(\d+)/.exec(c.text)
      return Boolean(m && Number(m[1]) >= 40)
    }),
    null,
    { timeout: 10_000 },
  )
  console.log('✓ <pan-gesture-handler worklet:ongesture> drag gesture recognition verified')

  // 4. Hybrid navigation: Skyline -> WebView -> navigateBack -> Skyline!
  await clickAt(initialAudit.navBtnRect)
  const webIframeHandle = await page
    .locator('iframe.tiny-runtime-render-frame[data-state="active"][data-renderer="webview"]')
    .elementHandle({ timeout: 15_000 })
  assert(Boolean(webIframeHandle), 'Hybrid WebView page did not become active')
  const webFrame = await webIframeHandle.contentFrame()
  await webFrame.waitForFunction(
    () => document.body.innerText.includes('Hybrid WebView Page (webview)'),
    null,
    { timeout: 15_000 },
  )
  console.log('✓ Hybrid navigation Skyline -> WebView verified')

  await page.evaluate(() => window.__skylineSmoke.program.navigateBack())
  await page
    .locator('iframe.tiny-runtime-render-frame[data-state="active"][data-renderer="skyline"]')
    .waitFor({ state: 'attached', timeout: 15_000 })
  const countStill2 = await skyFrame.evaluate(() => (
    window.__tinySkylineDebug?.displayList?.commands?.some((c) => c.op === 'drawText' && c.text === 'Count: 2')
  ))
  assert(countStill2, 'Skyline page state was lost after navigateBack from WebView')
  console.log('✓ Hybrid navigateBack WebView -> Skyline preserved Skyline canvas state')

  assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join('; ')}`)
  assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`)
  console.log(`\n✅ Skyline core rendering pipeline E2E PASSED (screenshot: ${path.relative(rootDir, screenshotPath)})`)
} finally {
  await browser.close()
  server.close()
}
