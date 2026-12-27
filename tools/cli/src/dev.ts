import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Diagnostic } from '@tiny-devkit/manifest'
import { compileMiniProgram } from '@tiny-devkit/compiler'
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
const RUNTIME_ROUTE = '/runtime/'
const REGISTRY_ROUTE = '/runtime/apps.json'
const EVENTS_ROUTE = '/__tiny_dev/events'
const DEVTOOL_APP_ID = 'local'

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
  title: string
  firstPage: string
  diagnostics: Diagnostic[]
  errors: string[]
}

type DevStatus = {
  ok: boolean
  diagnostics: string[]
}

function resolveDevtoolUiDir(): string {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devtool-ui')
  if (!fs.existsSync(path.join(dir, 'index.html'))) {
    throw new Error(
      'The embedded Tiny devtool UI is missing. ' +
        'From the repository root run `pnpm build:devtool-ui` (or `pnpm build`). ' +
        'The packaged @tiny-devkit/cli includes it automatically.',
    )
  }
  return dir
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
    const manifest = result.manifest
    const effective = manifest.app?.configuration?.effective as {
      window?: { navigationBarTitleText?: unknown }
    } | undefined
    const title = typeof effective?.window?.navigationBarTitleText === 'string'
      ? effective.window.navigationBarTitleText
      : ''
    const subPackagePages = (manifest.subPackages ?? []).reduce(
      (total, subPackage) => total + subPackage.pages.length,
      0,
    )
    return {
      ok: errors.length === 0,
      pages: manifest.pages.length + subPackagePages,
      components: manifest.components.length,
      title,
      firstPage: manifest.pages[0]?.path ?? '',
      diagnostics: result.diagnostics,
      errors: errors.map(formatDiagnostic),
    }
  } catch (error) {
    return {
      ok: false,
      pages: 0,
      components: 0,
      title: '',
      firstPage: '',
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
 * The browser UI is the full Tiny devtool bundle shipped with @tiny-devkit/cli, opened
 * in single-project mode. Successful rebuilds notify the debugger so it can
 * refresh the active app session; failures are reported to the terminal and to
 * the debugger's build-error overlay.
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
    const devtoolUiDir = resolveDevtoolUiDir()
    const projectLabel = path.basename(sourceDir) || sourceDir
    let projectMeta = { title: '', pages: 0, firstPage: '' }
    const rememberProjectMeta = (outcome: BuildOutcome): void => {
      if (outcome.pages === 0 && !outcome.firstPage && !outcome.title) return
      projectMeta = {
        title: outcome.title,
        pages: outcome.pages,
        firstPage: outcome.firstPage,
      }
    }
    const registryJson = (): string => JSON.stringify({
      schemaVersion: 1,
      apps: [{
        id: DEVTOOL_APP_ID,
        label: projectLabel,
        title: projectMeta.title,
        pages: projectMeta.pages,
        firstPage: projectMeta.firstPage,
      }],
    }, null, 2)

    const startedAt = Date.now()
    const initial = await compileOnce(sourceDir, outputDir, options.typecheck)
    latestStatus = { ok: initial.ok, diagnostics: initial.errors }
    rememberProjectMeta(initial)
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
        if (url.searchParams.get('single') !== '1' || url.searchParams.get('dev') !== '1') {
          const params = new URLSearchParams(url.search)
          params.set('single', '1')
          params.set('dev', '1')
          response.writeHead(302, {
            Location: `/?${params.toString()}`,
            'Cache-Control': 'no-store',
          })
          response.end()
          return
        }
        await serveFile(
          response,
          path.join(devtoolUiDir, 'index.html'),
          request.method === 'HEAD',
        )
        return
      }
      if (url.pathname === REGISTRY_ROUTE) {
        sendText(
          response,
          200,
          registryJson(),
          'application/json; charset=utf-8',
          request.method === 'HEAD',
        )
        return
      }
      if (url.pathname.startsWith(RUNTIME_ROUTE)) {
        const prefix = `${RUNTIME_ROUTE}apps/${DEVTOOL_APP_ID}/generated/`
        if (!url.pathname.startsWith(prefix)) {
          sendText(response, 404, 'Not found')
          return
        }
        let relative: string
        try {
          relative = decodeURIComponent(url.pathname.slice(prefix.length))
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
      if (url.pathname === EVENTS_ROUTE) {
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
        response.write(`data: ${JSON.stringify({
          type: 'errors',
          diagnostics: latestStatus.diagnostics,
        })}\n\n`)
        request.on('close', () => {
          sseClients.delete(response)
        })
        return
      }
      let relative: string
      try {
        relative = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
      } catch {
        sendText(response, 400, 'Bad request')
        return
      }
      const target = path.resolve(devtoolUiDir, relative)
      if (target !== devtoolUiDir && !target.startsWith(`${devtoolUiDir}${path.sep}`)) {
        sendText(response, 403, 'Forbidden')
        return
      }
      await serveFile(response, target, request.method === 'HEAD')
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
        rememberProjectMeta(outcome)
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
