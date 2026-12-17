import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import type { Diagnostic } from '@tiny/manifest'
import { compileMiniProgram } from './compile'
import { formatDiagnostic } from './format'

export type DevServerOptions = {
  sourceDir: string
  /** Fixed output directory; defaults to a temporary directory removed on stop. */
  outputDir?: string
  host?: string
  port?: number
  typecheck?: boolean
  stdout?: (line: string) => void
  stderr?: (line: string) => void
}

export type DevServerHandle = {
  url: string
  outputDir: string
  stop: () => Promise<void>
}

const DEFAULT_HOST = '127.0.0.1'
const DEFAULT_PORT = 5189
const SOURCE_MOUNT = '/miniprogram/'
const THREADS_ROUTE = '/tiny-threads/'
const SDK_ROUTE = '/tiny-web-sdk.js'
const EVENT_ROUTE = '/__tiny_dev/events'

const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
}

type BuildOutcome = {
  ok: boolean
  pages: number
  components: number
  diagnostics: Diagnostic[]
  errors: string[]
}

type DevStatus = {
  ok: boolean
  diagnostics: string[]
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderDevPage(title: string, status: DevStatus): string {
  const statusJson = JSON.stringify(status).replace(/</g, '\\u003c')
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" href="data:," />
    <title>Tiny dev · ${escapeHtml(title)}</title>
    <style>
      * { box-sizing: border-box; }
      html, body { height: 100%; margin: 0; }
      body {
        display: flex;
        align-items: center;
        justify-content: center;
        background: #eef3f7;
        color: #17212b;
        font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      }
      .shell {
        overflow: hidden;
        width: 399px;
        border: 1px solid #d5e0e8;
        border-radius: 28px;
        background: #fff;
        box-shadow: 0 24px 60px rgba(25, 46, 62, 0.16);
      }
      .bar {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 40px;
        padding: 0 16px;
        border-bottom: 1px solid #edf2f6;
        color: #5e6f7e;
        font-size: 12px;
      }
      .bar strong { color: #17212b; }
      .bar span { margin-left: auto; color: #8999a7; }
      #app {
        position: relative;
        width: 375px;
        height: 667px;
        margin: 12px;
        overflow: hidden;
        border-radius: 14px;
        background: #fff;
      }
      #dev-overlay {
        position: fixed;
        right: 0;
        bottom: 0;
        left: 0;
        z-index: 10;
        max-height: 50vh;
        overflow: auto;
        border-top: 1px solid #ff6b6b;
        background: #2a1515;
        color: #ffd9d9;
        font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
        padding: 16px 20px;
        white-space: pre-wrap;
      }
      #dev-overlay[hidden] { display: none; }
      @media (max-width: 480px) {
        body { align-items: flex-start; }
        .shell { width: 100%; border: 0; border-radius: 0; box-shadow: none; }
        #app { width: 100%; height: calc(100vh - 64px); margin: 0; border-radius: 0; }
      }
    </style>
  </head>
  <body>
    <main class="shell">
      <div class="bar">
        <strong>Tiny dev</strong>
        <span>edit and save to reload</span>
      </div>
      <div id="app"></div>
    </main>
    <div id="dev-overlay" hidden></div>
    <script>window.__TINY_DEV_STATUS__ = ${statusJson};</script>
    <script type="module">
      import { mountTinyProgram } from '${SDK_ROUTE}'

      const overlay = document.getElementById('dev-overlay')
      const app = document.getElementById('app')
      const status = window.__TINY_DEV_STATUS__

      function showDiagnostics(list) {
        if (!Array.isArray(list) || list.length === 0) {
          overlay.hidden = true
          overlay.replaceChildren()
          return
        }
        overlay.hidden = false
        overlay.replaceChildren(...list.map((line) => {
          const row = document.createElement('div')
          row.textContent = String(line)
          return row
        }))
      }

      showDiagnostics(status && status.diagnostics)

      if (!status || status.ok) {
        try {
          const program = await mountTinyProgram({
            container: app,
            source: '/miniprogram',
            appId: 'tiny-dev',
            threads: { baseUrl: '${THREADS_ROUTE}' },
          })
          window.__tinyDevProgram = program
        } catch (error) {
          showDiagnostics([error instanceof Error ? error.message : String(error)])
        }
      }

      const events = new EventSource('${EVENT_ROUTE}')
      events.onmessage = (event) => {
        const payload = JSON.parse(event.data)
        if (payload.type === 'reload') location.reload()
        if (payload.type === 'errors') showDiagnostics(payload.diagnostics)
      }
    </script>
  </body>
</html>`
}

function resolveSdkBrowserBundle(): string {
  try {
    const require = createRequire(import.meta.url)
    return require.resolve('@tiny/web-sdk/browser')
  } catch (error) {
    throw new Error(
      'Could not resolve the @tiny/web-sdk standalone browser bundle. ' +
        'Build @tiny/web-sdk first (`pnpm --filter @tiny/web-sdk build`). ' +
        (error instanceof Error ? error.message : String(error)),
    )
  }
}

async function compileOnce(
  sourceDir: string,
  outputDir: string,
  typecheck: boolean | undefined,
): Promise<BuildOutcome> {
  try {
    const result = await compileMiniProgram({
      sourceDir,
      outputDir,
      clean: true,
      ...(typecheck === false ? { typecheck: false } : {}),
    })
    const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')
    return {
      ok: errors.length === 0,
      pages: result.manifest.pages.length,
      components: result.manifest.components.length,
      diagnostics: result.diagnostics,
      errors: errors.map(formatDiagnostic),
    }
  } catch (error) {
    return {
      ok: false,
      pages: 0,
      components: 0,
      diagnostics: [],
      errors: [`Build failed: ${error instanceof Error ? error.message : String(error)}`],
    }
  }
}

function printDiagnostics(
  outcome: BuildOutcome,
  stdout: (line: string) => void,
  stderr: (line: string) => void,
): void {
  for (const diagnostic of outcome.diagnostics) {
    if (diagnostic.severity === 'error') stderr(formatDiagnostic(diagnostic))
    else if (diagnostic.severity === 'warning') stdout(formatDiagnostic(diagnostic))
  }
  for (const error of outcome.errors) {
    if (!outcome.diagnostics.some((diagnostic) => formatDiagnostic(diagnostic) === error)) {
      stderr(error)
    }
  }
}

function sendText(
  response: http.ServerResponse,
  statusCode: number,
  body: string,
  contentType = 'text/plain; charset=utf-8',
  headOnly = false,
): void {
  response.statusCode = statusCode
  response.setHeader('Content-Type', contentType)
  response.setHeader('Cache-Control', 'no-store')
  response.end(headOnly ? undefined : body)
}

async function serveFile(
  response: http.ServerResponse,
  filePath: string,
  headOnly: boolean,
): Promise<void> {
  try {
    const data = await fsPromises.readFile(filePath)
    response.statusCode = 200
    response.setHeader(
      'Content-Type',
      CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    )
    response.setHeader('Cache-Control', 'no-store')
    response.end(headOnly ? undefined : data)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    sendText(response, code === 'ENOENT' ? 404 : 500, code === 'ENOENT' ? 'Not found' : 'Read failed', 'text/plain; charset=utf-8', headOnly)
  }
}

/**
 * Compile, serve and watch a mini-program for local development.
 *
 * The preview page uses the Web SDK's standalone browser bundle, so it needs
 * neither Vite nor a build of the consumer page. Successful rebuilds reload the
 * page; failed builds are reported to the terminal and to the page overlay.
 */
export async function startDevServer(options: DevServerOptions): Promise<DevServerHandle> {
  const sourceDir = path.resolve(options.sourceDir)
  const outputDir = options.outputDir
    ? path.resolve(options.outputDir)
    : await fsPromises.mkdtemp(path.join(os.tmpdir(), 'tiny-dev-'))
  const ownsOutput = !options.outputDir
  const host = options.host ?? DEFAULT_HOST
  const port = options.port ?? DEFAULT_PORT
  const stdout = options.stdout ?? ((line: string) => process.stdout.write(`${line}\n`))
  const stderr = options.stderr ?? ((line: string) => process.stderr.write(`${line}\n`))

  let stopped = false
  let latestStatus: DevStatus = { ok: false, diagnostics: [] }
  let building = false
  let pending = false
  let rebuildTimer: ReturnType<typeof setTimeout> | undefined
  const sseClients = new Set<http.ServerResponse>()
  let watcher: fs.FSWatcher | undefined
  let activeServer: http.Server | undefined

  const broadcast = (payload: unknown): void => {
    const message = `data: ${JSON.stringify(payload)}\n\n`
    for (const client of [...sseClients]) {
      try {
        client.write(message)
      } catch {
        sseClients.delete(client)
      }
    }
  }

  try {
    const sdkBrowserBundlePath = resolveSdkBrowserBundle()
    const sdkThreadsDir = path.join(path.dirname(sdkBrowserBundlePath), 'threads')
    const browserBundle = await fsPromises.readFile(sdkBrowserBundlePath)
    const startedAt = Date.now()
    const initial = await compileOnce(sourceDir, outputDir, options.typecheck)
    latestStatus = { ok: initial.ok, diagnostics: initial.errors }
    printDiagnostics(initial, stdout, stderr)
    if (initial.ok) {
      stdout(`Compiled in ${Date.now() - startedAt}ms`)
    } else {
      stderr(`Initial build failed (${Date.now() - startedAt}ms)`)
    }

    const handleRequest = async (
      request: http.IncomingMessage,
      response: http.ServerResponse,
    ): Promise<void> => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendText(response, 405, 'Method not allowed')
        return
      }
      let url: URL
      try {
        url = new URL(request.url ?? '/', 'http://localhost')
      } catch {
        sendText(response, 400, 'Bad request')
        return
      }
      if (url.pathname === '/' || url.pathname === '/index.html') {
        sendText(
          response,
          200,
          renderDevPage(path.basename(sourceDir), latestStatus),
          'text/html; charset=utf-8',
          request.method === 'HEAD',
        )
        return
      }
      if (url.pathname === SDK_ROUTE) {
        response.statusCode = 200
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        response.setHeader('Cache-Control', 'no-store')
        response.end(request.method === 'HEAD' ? undefined : browserBundle)
        return
      }
      if (url.pathname.startsWith(THREADS_ROUTE)) {
        let relative: string
        try {
          relative = decodeURIComponent(url.pathname.slice(THREADS_ROUTE.length))
        } catch {
          sendText(response, 400, 'Bad request')
          return
        }
        const target = path.resolve(sdkThreadsDir, relative)
        if (target !== sdkThreadsDir && !target.startsWith(`${sdkThreadsDir}${path.sep}`)) {
          sendText(response, 403, 'Forbidden')
          return
        }
        await serveFile(response, target, request.method === 'HEAD')
        return
      }
      if (url.pathname === EVENT_ROUTE) {
        if (request.method !== 'GET') {
          sendText(response, 405, 'Method not allowed')
          return
        }
        response.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        })
        response.write('retry: 500\n\n')
        sseClients.add(response)
        request.on('close', () => {
          sseClients.delete(response)
        })
        return
      }
      if (url.pathname.startsWith(SOURCE_MOUNT)) {
        let relative: string
        try {
          relative = decodeURIComponent(url.pathname.slice(SOURCE_MOUNT.length))
        } catch {
          sendText(response, 400, 'Bad request')
          return
        }
        const target = path.resolve(outputDir, relative)
        if (target !== outputDir && !target.startsWith(`${outputDir}${path.sep}`)) {
          sendText(response, 403, 'Forbidden')
          return
        }
        await serveFile(response, target, request.method === 'HEAD')
        return
      }
      sendText(response, 404, 'Not found')
    }

    const server = http.createServer((request, response) => {
      void handleRequest(request, response)
    })
    server.requestTimeout = 0
    activeServer = server

    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off('listening', onListening)
        reject(error)
      }
      const onListening = (): void => {
        server.off('error', onError)
        resolve()
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(port, host)
    })

    const address = server.address() as AddressInfo | null
    const actualPort = address?.port ?? port
    const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host
    const url = `http://${displayHost}:${actualPort}/`

    const isIgnoredPath = (filename: string): boolean => {
      const relative = path.relative(sourceDir, path.resolve(sourceDir, filename))
      if (!relative) return false
      const segments = relative.split(path.sep)
      if (segments.includes('node_modules') || segments.includes('.git')) return true
      const absolute = path.resolve(sourceDir, relative)
      return absolute === outputDir || absolute.startsWith(`${outputDir}${path.sep}`)
    }

    const rebuild = async (): Promise<void> => {
      if (stopped) return
      if (building) {
        pending = true
        return
      }
      building = true
      try {
        const started = Date.now()
        const outcome = await compileOnce(sourceDir, outputDir, options.typecheck)
        latestStatus = { ok: outcome.ok, diagnostics: outcome.errors }
        printDiagnostics(outcome, stdout, stderr)
        if (outcome.ok) {
          stdout(`Rebuilt ${outcome.pages} page(s) in ${Date.now() - started}ms`)
          broadcast({ type: 'reload' })
        } else {
          stderr(`Rebuild failed (${Date.now() - started}ms)`)
          broadcast({ type: 'errors', diagnostics: outcome.errors })
        }
      } finally {
        building = false
        if (pending) {
          pending = false
          rebuildTimer = setTimeout(() => {
            rebuildTimer = undefined
            void rebuild()
          }, 0)
        }
      }
    }
    const scheduleRebuild = (): void => {
      if (stopped) return
      if (rebuildTimer) clearTimeout(rebuildTimer)
      rebuildTimer = setTimeout(() => {
        rebuildTimer = undefined
        void rebuild()
      }, 120)
    }

    watcher = fs.watch(sourceDir, { recursive: true }, (_event, filename) => {
      if (filename && isIgnoredPath(String(filename))) return
      scheduleRebuild()
    })
    watcher.on('error', (error) => {
      stderr(`Watcher error: ${error instanceof Error ? error.message : String(error)}`)
    })

    return {
      url,
      outputDir,
      stop: async () => {
        if (stopped) return
        stopped = true
        if (rebuildTimer) clearTimeout(rebuildTimer)
        rebuildTimer = undefined
        watcher?.close()
        watcher = undefined
        for (const client of sseClients) client.end()
        sseClients.clear()
        const closed = new Promise<void>((resolve) => {
          server.close(() => resolve())
        })
        server.closeAllConnections?.()
        await closed
        if (ownsOutput) {
          await fsPromises.rm(outputDir, { recursive: true, force: true }).catch(() => undefined)
        }
      },
    }
  } catch (error) {
    watcher?.close()
    if (activeServer?.listening) {
      const closingServer = activeServer
      const closed = new Promise<void>((resolve) => {
        closingServer.close(() => resolve())
      })
      closingServer.closeAllConnections?.()
      await closed
    }
    if (ownsOutput) await fsPromises.rm(outputDir, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}
