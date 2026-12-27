#!/usr/bin/env node
/**
 * Browser smoke for the standalone Web SDK bundle.
 *
 * It serves the SDK's static thread documents and a compiled demo app from one
 * origin with a Content-Security-Policy that forbids inline scripts and blob
 * frames. This exercises the public browser bundle, hosted thread mode and the
 * same-origin messaging/sync bridge.
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright-core'
import { compileMiniProgram } from '../../../packages/compiler/dist/index.js'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const smokeDir = path.join(rootDir, '.cache/sdk-web-smoke')
const fixtureOutput = path.join(smokeDir, 'miniprogram')
const sdkDist = path.join(rootDir, 'sdks/web/dist')
const threadDist = path.join(sdkDist, 'threads')
const compilerDist = path.join(rootDir, 'packages/compiler/dist/index.js')

const args = process.argv.slice(2)
let browserName = process.env.SDK_SMOKE_BROWSER ?? 'chromium'
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === '--browser') {
    const value = args[index + 1]
    if (!value) throw new Error('--browser needs a value')
    browserName = value
    index += 1
    continue
  }
  if (arg === '--help' || arg === '-h') {
    console.log('Usage: node scripts/tests/smoke/sdk-web-smoke.mjs [--browser chromium|firefox|webkit]')
    process.exit(0)
  }
  throw new Error(`unknown option: ${arg}`)
}

for (const [file, hint] of [
  [compilerDist, 'Run `pnpm --filter @tiny-devkit/compiler build` after building the workspace.'],
  [path.join(sdkDist, 'browser.js'), 'Run `pnpm --filter @tiny-devkit/web-sdk build` first.'],
  [path.join(threadDist, 'service.html'), 'The SDK build did not emit static thread documents.'],
  [path.join(threadDist, 'render.html'), 'The SDK build did not emit static thread documents.'],
]) {
  if (!fs.existsSync(file)) {
    throw new Error(`Missing ${path.relative(rootDir, file)}. ${hint}`)
  }
}

const result = await compileMiniProgram({
  sourceDir: path.join(rootDir, 'tests/e2e/demo'),
  outputDir: fixtureOutput,
  clean: true,
})
const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')
if (errors.length > 0) {
  throw new Error(`Demo fixture did not compile: ${errors.map((item) => item.message).join('; ')}`)
}

const csp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self' blob: data:",
  "frame-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Tiny Web SDK CSP smoke</title>
    <link rel="stylesheet" href="/style.css">
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/app.js"></script>
  </body>
</html>`

const css = 'html,body{margin:0;padding:0}#app{width:375px;height:667px}'

const client = `
window.__tinySdkSmoke = { diagnostics: [] }
try {
  const { mountTinyProgram } = await import('/sdk/browser.js')
  const program = await mountTinyProgram({
    container: document.getElementById('app'),
    source: '/miniprogram',
    appId: 'sdk-web-smoke',
    threads: { baseUrl: '/threads' },
    onDiagnostic: (diagnostic) => window.__tinySdkSmoke.diagnostics.push({
      severity: diagnostic?.severity,
      code: diagnostic?.code,
      message: String(diagnostic?.message ?? ''),
    }),
  })
  window.__tinySdkSmoke.program = program
  window.__tinySdkSmoke.ready = true
} catch (error) {
  window.__tinySdkSmoke.error = error instanceof Error ? error.stack || error.message : String(error)
}
`

const mime = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.mp3', 'audio/mpeg'],
  ['.mp4', 'video/mp4'],
])

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Content-Security-Policy': csp,
  })
  res.end(body)
}

async function serveFile(res, file) {
  const type = mime.get(path.extname(file).toLowerCase()) ?? 'application/octet-stream'
  const data = await fsp.readFile(file)
  res.writeHead(200, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Content-Security-Policy': csp,
  })
  res.end(data)
}

function resolveFile(root, relative) {
  const candidate = path.resolve(root, relative.replace(/^\/+/, ''))
  return candidate.startsWith(`${path.resolve(root)}${path.sep}`) ? candidate : undefined
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const pathname = decodeURIComponent(url.pathname)
    if (pathname === '/' || pathname === '/index.html') return send(res, 200, html, 'text/html; charset=utf-8')
    if (pathname === '/app.js') return send(res, 200, client, 'text/javascript; charset=utf-8')
    if (pathname === '/style.css') return send(res, 200, css, 'text/css; charset=utf-8')
    if (pathname === '/favicon.ico') return send(res, 204, '')

    let root
    let relative
    if (pathname.startsWith('/sdk/')) {
      root = sdkDist
      relative = pathname.slice('/sdk/'.length)
    } else if (pathname.startsWith('/threads/')) {
      root = threadDist
      relative = pathname.slice('/threads/'.length)
    } else if (pathname.startsWith('/miniprogram/')) {
      root = fixtureOutput
      relative = pathname.slice('/miniprogram/'.length)
    } else {
      return send(res, 404, 'not found')
    }
    const file = resolveFile(root, relative)
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      return send(res, 404, `not found: ${pathname}`)
    }
    return await serveFile(res, file)
  } catch (error) {
    send(res, 500, error instanceof Error ? error.message : String(error))
  }
})

await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})

const address = server.address()
const origin = `http://127.0.0.1:${address.port}`
const browsers = { chromium, firefox, webkit }
const browserType = browsers[browserName]
if (!browserType) {
  server.close()
  throw new Error(`Unknown browser: ${browserName}`)
}
const launchOptions = browserName === 'chromium'
  ? { channel: 'chrome', headless: true }
  : { headless: true }
const browser = await browserType.launch(launchOptions).catch((error) => {
  server.close()
  throw new Error(
    `Could not launch ${browserName}. Install it with ` +
      `"node node_modules/playwright-core/cli.js install ${browserName}": ${error.message}`,
  )
})

try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } })
  const consoleErrors = []
  const pageErrors = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const response = await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' })
  if (!response?.ok()) throw new Error(`SDK smoke page returned HTTP ${response?.status()}`)
  await page.waitForFunction(
    () => window.__tinySdkSmoke?.ready || window.__tinySdkSmoke?.error,
    null,
    { timeout: 30_000 },
  )
  const state = await page.evaluate(() => ({
    error: window.__tinySdkSmoke.error,
    diagnostics: window.__tinySdkSmoke.diagnostics,
    activePage: window.__tinySdkSmoke.program?.activePage,
    frames: [...document.querySelectorAll('iframe')].map((iframe) => ({
      className: iframe.className,
      src: iframe.src,
      state: iframe.dataset.state,
      pageId: iframe.dataset.pageId,
    })),
  }))
  if (state.error) throw new Error(`SDK mount failed: ${state.error}`)
  if (!state.activePage) throw new Error('SDK did not activate a page')
  const serviceFrame = state.frames.find((frame) => frame.className.includes('tiny-runtime-service-frame'))
  const renderFrame = state.frames.find(
    (frame) => frame.className.includes('tiny-runtime-render-frame') && frame.state === 'active',
  )
  if (!serviceFrame || !renderFrame) {
    throw new Error(`Runtime frames are missing: ${JSON.stringify(state.frames)}`)
  }
  if (!serviceFrame.src.startsWith(`${origin}/threads/service.html`) || serviceFrame.src.startsWith('blob:')) {
    throw new Error(`Service frame did not use static thread documents: ${serviceFrame.src}`)
  }
  if (!renderFrame.src.startsWith(`${origin}/threads/render.html`) || renderFrame.src.startsWith('blob:')) {
    throw new Error(`Render frame did not use static thread documents: ${renderFrame.src}`)
  }
  if (!serviceFrame.src.includes('#tiny-thread-config=') || !renderFrame.src.includes('#tiny-thread-config=')) {
    throw new Error('Static thread frames are missing the fragment configuration')
  }
  if (state.frames.some((frame) => frame.src.startsWith('blob:'))) {
    throw new Error(`Blob frame used under strict CSP: ${JSON.stringify(state.frames)}`)
  }

  const renderFrameObject = await page.locator('iframe.tiny-runtime-render-frame[data-state="active"]')
    .elementHandle()
    .then(async (handle) => handle?.contentFrame() ?? null)
  if (!renderFrameObject) throw new Error('Active render frame is not accessible')
  await renderFrameObject.waitForSelector('#app', { timeout: 15_000 })
  await renderFrameObject.waitForFunction(
    () => (document.querySelector('#app')?.innerText ?? '').includes('Tiny Glass-easel P0'),
    null,
    { timeout: 15_000 },
  )

  const runtimeErrors = state.diagnostics.filter((item) => item.severity === 'error')
  if (runtimeErrors.length > 0) {
    throw new Error(`Runtime diagnostics reported errors: ${JSON.stringify(runtimeErrors)}`)
  }
  if (consoleErrors.length > 0 || pageErrors.length > 0) {
    throw new Error(
      `Browser reported errors:\n${[
        ...consoleErrors.map((message) => `console: ${message}`),
        ...pageErrors.map((message) => `pageerror: ${message}`),
      ].join('\n')}`,
    )
  }
  console.log(`✅ Web SDK CSP smoke passed (${browserName}, ${state.activePage})`)
  console.log(`   CSP: ${csp}`)
  console.log(`   service: ${serviceFrame.src.split('#')[0]}`)
  console.log(`   render:  ${renderFrame.src.split('#')[0]}`)
} finally {
  await browser.close().catch(() => undefined)
  await new Promise((resolve) => server.close(() => resolve()))
}
