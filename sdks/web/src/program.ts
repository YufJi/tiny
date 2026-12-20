import { manifestUsesSkyline } from '@tiny/manifest'
import { HOST_CORE_API_KEYS, WasmBrowserHost, createPersistentStorage } from '@tiny/host-web'
import type { RenderUrlContext } from '@tiny/host-web'
import type { HostApiHandlers, StorageValues, SyncApiHandlers } from '@tiny/api'
import type { RuntimeDiagnostic, RuntimeManifest } from '@tiny/runtime'
import { createTinyArtifactLoader } from './artifacts'
import { collectApiCapabilities } from './capabilities'
import type { TinyProgramCapabilities } from './capabilities'
import { createTinyWebDevice } from './device'
import { TinyWebSdkError, describeError } from './errors'
import { createTinyWebHandlers } from './handlers'
import type { TinyPageStateSnapshot, TinyProgramOptions } from './types'
import { createDefaultHostCoreFactory } from './wasm'
import {
  THREAD_CONFIG_GLOBAL,
  THREAD_CONFIG_HASH_KEY,
  THREAD_ERROR_MESSAGE,
  encodeThreadConfig,
  serializeThreadConfig,
} from './threads/thread-config'
import type { TinyThreadConfig } from './threads/thread-config'
import {
  renderThreadSource,
  serviceThreadSource,
  skylineRenderThreadSource,
} from './generated/thread-sources'

const DEFAULT_APP_ID = 'tiny-program'
const CLOSE_WAIT_MS = 250

type StateListener = (state: unknown) => void
type DiagnosticListener = (diagnostic: RuntimeDiagnostic) => void

type TinyProgramInternals = {
  appId: string
  baseUrl: string
  capabilities: TinyProgramCapabilities
  storage: StorageValues
  host: WasmBrowserHost
  stateListeners: Set<StateListener>
  diagnosticListeners: Set<DiagnosticListener>
  cleanup: () => void
  threadUrls: string[]
}

function createProgramId(): string {
  const random = globalThis.crypto?.randomUUID?.()
  if (random) return random
  return `tiny-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function createThreadHtml(source: string, configJson: string): string {
  const script = source.replace(/<\/script/gi, '<\\/script')
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Tiny runtime thread</title></head>
  <body>
    <div id="app"></div>
    <script>globalThis[${JSON.stringify(THREAD_CONFIG_GLOBAL)}]=${configJson}</script>
    <script type="module">${script}</script>
  </body>
</html>`
}

function createThreadUrl(source: string, configJson: string): string {
  return URL.createObjectURL(
    new Blob([createThreadHtml(source, configJson)], { type: 'text/html' }),
  )
}

function resolveThreadBaseUrl(baseUrl: string, pageHref: string): string {
  let url: URL
  try {
    url = new URL(baseUrl, pageHref)
  } catch (error) {
    throw new TinyWebSdkError('INVALID_OPTIONS', `threads.baseUrl "${baseUrl}" is not a valid URL.`, {
      cause: error,
      hint: 'Pass a directory URL such as "/tiny-threads" or "https://example.test/tiny-threads".',
    })
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  if (url.origin !== 'null' && url.origin !== new URL(pageHref).origin) {
    throw new TinyWebSdkError(
      'INVALID_OPTIONS',
      'Tiny SDK thread documents must be served from the same origin as the embedding page.',
      { hint: 'The synchronous host bridge requires same-origin thread frames.' },
    )
  }
  url.search = ''
  url.hash = ''
  return url.href
}

function createThreadErrorWatcher(view: Window, programId: string): {
  promise: Promise<never>
  dispose: () => void
} {
  let rejectPromise: ((error: unknown) => void) | undefined
  const promise = new Promise<never>((_, reject) => {
    rejectPromise = reject
  })
  const onMessage = (event: MessageEvent): void => {
    const data = event.data as {
      type?: unknown
      channel?: unknown
      programId?: unknown
      message?: unknown
    } | undefined
    if (
      data?.type !== THREAD_ERROR_MESSAGE
      || data.programId !== programId
    ) return
    if (view.location.origin !== 'null' && event.origin !== view.location.origin) return
    const channel = data.channel === 'render' ? 'render' : 'service'
    rejectPromise?.(new TinyWebSdkError(
      'THREAD_BOOT_FAILED',
      `The ${channel} thread could not start: ${String(data.message ?? 'unknown error')}`,
      { hint: 'Check that the artifact directory is served correctly (manifest, templates, styles and service bundle).' },
    ))
  }
  view.addEventListener('message', onMessage)
  return {
    promise,
    dispose() {
      view.removeEventListener('message', onMessage)
    },
  }
}

function mergeHandlers<T extends Record<string, unknown>>(
  defaults: T,
  overrides: Partial<T> | undefined,
): T {
  if (!overrides) return defaults
  const merged: Record<string, unknown> = { ...defaults }
  for (const [key, value] of Object.entries(overrides)) {
    if (typeof value === 'function') merged[key] = value
  }
  return merged as T
}

function resolveInitialPath(manifest: RuntimeManifest, requested: string | undefined): string {
  const candidate = (requested ?? manifest.pages[0]?.path ?? '').trim().replace(/^\/+/, '')
  if (!candidate) {
    throw new TinyWebSdkError('INVALID_OPTIONS', 'The mini-program has no initial page.', {
      hint: 'Declare at least one page in app.json.',
    })
  }
  const path = candidate.split(/[?#]/, 1)[0] ?? candidate
  if (!manifest.pages.some((page) => page.path === path)) {
    const available = manifest.pages.slice(0, 8).map((page) => page.path).join(', ')
    throw new TinyWebSdkError(
      'INVALID_OPTIONS',
      `initialPath "${requested}" is not a page of this mini-program. Pages: ${available}${manifest.pages.length > 8 ? ', …' : ''}`,
      { hint: 'Pass a page declared in app.json or omit initialPath.' },
    )
  }
  return candidate
}

/**
 * One launched mini-program instance.
 *
 * Create it with {@link mountTinyProgram}; the constructor is internal.
 */
export class TinyProgram {
  readonly appId: string
  readonly baseUrl: string
  readonly capabilities: TinyProgramCapabilities
  /** The storage map used by `wx.*Storage`, exposed for host integration/tests. */
  readonly storage: StorageValues

  private readonly host: WasmBrowserHost
  private readonly stateListeners: Set<StateListener>
  private readonly diagnosticListeners: Set<DiagnosticListener>
  private readonly cleanup: () => void
  private readonly threadUrls: string[]
  private destroyed = false

  /** @internal Use mountTinyProgram. */
  constructor(internals: TinyProgramInternals) {
    this.appId = internals.appId
    this.baseUrl = internals.baseUrl
    this.capabilities = internals.capabilities
    this.storage = internals.storage
    this.host = internals.host
    this.stateListeners = internals.stateListeners
    this.diagnosticListeners = internals.diagnosticListeners
    this.cleanup = internals.cleanup
    this.threadUrls = internals.threadUrls
  }

  /** Page id that currently owns the render surface. */
  get activePage(): string | undefined {
    return this.destroyed ? undefined : this.host.activePage
  }

  onState(listener: StateListener): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  onDiagnostic(listener: DiagnosticListener): () => void {
    this.diagnosticListeners.add(listener)
    return () => this.diagnosticListeners.delete(listener)
  }

  async navigateTo(url: string): Promise<string | undefined> {
    return this.pageCommand({ type: 'navigateTo', url })
  }

  async redirectTo(url: string): Promise<string | undefined> {
    return this.pageCommand({ type: 'redirectTo', url })
  }

  async reLaunch(url: string): Promise<string | undefined> {
    return this.pageCommand({ type: 'reLaunch', url })
  }

  async switchTab(url: string, index?: number): Promise<string | undefined> {
    return this.pageCommand({
      type: 'switchTab',
      url,
      ...(index === undefined ? {} : { index }),
    })
  }

  async navigateBack(delta = 1): Promise<string | undefined> {
    return this.pageCommand({ type: 'navigateBack', delta })
  }

  /** Capture page data and saved exit state before a runtime reload. */
  async snapshotPageState(): Promise<TinyPageStateSnapshot[]> {
    const result = await this.command({ type: 'snapshotPageState' })
    return Array.isArray(result) ? result as TinyPageStateSnapshot[] : []
  }

  /** Apply a page snapshot after its page has been recreated. */
  async restorePageState(snapshot: TinyPageStateSnapshot): Promise<void> {
    await this.command({
      type: 'restorePageState',
      pageId: snapshot.pageId,
      data: snapshot.data ?? {},
      savedExitState: snapshot.savedExitState ?? null,
      exitState: snapshot.exitState ?? null,
    })
  }

  /** Show or hide the current page surface for host chrome and background state. */
  async setPageVisible(visible: boolean): Promise<void> {
    await this.command({ type: 'setPageVisible', visible })
  }

  /** Invoke the active page's `onShareAppMessage` / timeline / favorites hook. */
  async share(type: 'appMessage' | 'timeline' | 'favorites' = 'appMessage'): Promise<unknown> {
    return this.command({
      type: 'share',
      shareType: type,
      from: 'menu',
    })
  }

  /** Deliver a host capability event to a render page. */
  sendHostEvent(name: string, payload?: unknown, pageId?: string): boolean {
    if (this.destroyed) return false
    return this.host.sendHostEvent(name, payload, pageId)
  }

  /** Inspect the live render tree; defaults to the active page. */
  async inspectTree(pageId: string | undefined = this.activePage): Promise<unknown> {
    this.requireLive()
    return this.host.inspectTree(pageId)
  }

  /**
   * Notify the runtime that the container box changed. Host facts read through
   * the synchronous channel always use the live container size; this call also
   * fires the page `onResize` lifecycle.
   */
  async resize(width: number, height: number): Promise<void> {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new TinyWebSdkError(
        'INVALID_OPTIONS',
        `resize(width, height) needs positive finite numbers, received ${String(width)}×${String(height)}.`,
      )
    }
    await this.command({ type: 'resize', width, height })
  }

  /** Deliver a host platform event to the global `wx.onXXX` listeners. */
  emitGlobalEvent(name: string, payload?: unknown): void {
    if (this.destroyed) return
    this.host.emitGlobalEvent(name, payload)
  }

  /** Close the HostCore session and remove every thread iframe and thread asset. */
  async destroy(): Promise<void> {
    if (this.destroyed) return
    this.destroyed = true
    this.cleanup()
    const close = this.host.command({ type: 'close' }).catch(() => undefined)
    await Promise.race([
      close,
      new Promise<void>((resolve) => setTimeout(resolve, CLOSE_WAIT_MS)),
    ])
    this.host.dispose()
    for (const url of this.threadUrls) URL.revokeObjectURL(url)
  }

  private async pageCommand(command: Record<string, unknown>): Promise<string | undefined> {
    const result = await this.command(command) as { pageId?: string } | undefined
    return result?.pageId
  }

  private async command(command: Record<string, unknown>): Promise<unknown> {
    this.requireLive()
    return this.host.command(command)
  }

  private requireLive(): void {
    if (this.destroyed) {
      throw new TinyWebSdkError('INVALID_OPTIONS', 'This TinyProgram has been destroyed.', {
        hint: 'Call mountTinyProgram again to start another instance.',
      })
    }
  }
}

/**
 * Compile output -> a running mini-program in one call.
 *
 * ```ts
 * const program = await mountTinyProgram({
 *   container: document.getElementById('app')!,
 *   source: '/miniprogram',
 * })
 * ```
 */
export async function mountTinyProgram(options: TinyProgramOptions): Promise<TinyProgram> {
  if (!options || !options.container || !options.source) {
    throw new TinyWebSdkError(
      'INVALID_OPTIONS',
      'mountTinyProgram needs a container element and a source directory.',
      { hint: 'Pass `{ container, source: "/path/to/compiled-miniprogram" }`.' },
    )
  }
  const { container } = options
  if (typeof container.appendChild !== 'function') {
    throw new TinyWebSdkError(
      'INVALID_OPTIONS',
      'The container option must be an HTMLElement.',
    )
  }
  const view = container.ownerDocument?.defaultView
    ?? (typeof window === 'undefined' ? undefined : window)
  if (!view) {
    throw new TinyWebSdkError('INVALID_OPTIONS', 'mountTinyProgram requires a browser document.')
  }

  const loader = createTinyArtifactLoader(options.source)
  const manifest = await loader.loadManifest()
  const appId = options.appId ?? DEFAULT_APP_ID
  const initialPath = resolveInitialPath(manifest, options.initialPath)
  const device = createTinyWebDevice(container, options.device)

  const explicitStorage = options.storage
  const persistent = explicitStorage ? undefined : createPersistentStorage(`tiny.storage.${appId}`)
  const storage = explicitStorage ?? persistent!.values
  const onStorageChange = (): void => {
    persistent?.flush()
    options.onStorageChange?.()
  }

  let emitGlobalEvent: (name: string, payload?: unknown) => void = () => undefined
  let scrollActivePage: (scrollTop: number, behavior: 'auto' | 'smooth') => boolean = () => false
  const builtIn = createTinyWebHandlers({
    appId,
    container,
    storage,
    onStorageChange,
    getSystemInfo: device.getSystemInfo,
    emitGlobalEvent: (name, payload) => emitGlobalEvent(name, payload),
    scrollActivePage: (scrollTop, behavior) => scrollActivePage(scrollTop, behavior),
    resolveWorkerUrl: (workerPath) => loader.resolveAssetUrl(workerPath, '') ?? workerPath,
    ...(options.api?.identity ? { identity: options.api.identity } : {}),
    ...(options.api?.onNavigationTitle
      ? { onNavigationTitle: options.api.onNavigationTitle }
      : {}),
  })
  const apiHandlers: HostApiHandlers = mergeHandlers(builtIn.apiHandlers, options.api?.handlers)
  const syncApiHandlers: SyncApiHandlers = mergeHandlers(
    builtIn.syncApiHandlers,
    options.api?.syncHandlers,
  )
  const capabilities = collectApiCapabilities(apiHandlers, syncApiHandlers, HOST_CORE_API_KEYS)

  const stateListeners = new Set<StateListener>()
  const diagnosticListeners = new Set<DiagnosticListener>()
  if (options.onState) stateListeners.add(options.onState)
  if (options.onDiagnostic) diagnosticListeners.add(options.onDiagnostic)

  const programId = createProgramId()
  const threadConfig: TinyThreadConfig = {
    baseUrl: loader.baseUrl,
    appId,
    programId,
    apiCapabilities: capabilities.apis,
    appBaseInfo: device.getAppBaseInfo(),
    ...(options.device?.safeAreaInset
      ? { safeAreaInset: { ...options.device.safeAreaInset } }
      : {}),
    ...(options.device?.menuButton
      ? { menuButton: { ...options.device.menuButton } }
      : {}),
  }
  const configJson = serializeThreadConfig(threadConfig)
  const threadUrls: string[] = []
  let serviceUrl: string
  let renderUrl: (context: RenderUrlContext) => string
  let renderUrlQuery = false
  const usesSkyline = manifestUsesSkyline(manifest)
  if (options.threads) {
    const base = resolveThreadBaseUrl(options.threads.baseUrl, view.location.href)
    const fragment = `${THREAD_CONFIG_HASH_KEY}=${encodeThreadConfig(threadConfig)}`
    serviceUrl = `${base}service.html#${fragment}`
    const renderDocument = `${base}render.html#${fragment}`
    const skylineRenderDocument = `${base}skyline-render.html#${fragment}`
    renderUrl = (context) => (
      context.renderer === 'skyline' ? skylineRenderDocument : renderDocument
    )
    renderUrlQuery = true
  } else {
    serviceUrl = createThreadUrl(serviceThreadSource, configJson)
    threadUrls.push(serviceUrl)
    // One Blob shared by every page, but a distinct object URL per page: frame
    // identity (devtools, Playwright, diagnostics) is addressed by URL.
    const renderBlob = new Blob([createThreadHtml(renderThreadSource, configJson)], {
      type: 'text/html',
    })
    const skylineRenderBlob = usesSkyline
      ? new Blob([createThreadHtml(skylineRenderThreadSource, configJson)], {
          type: 'text/html',
        })
      : undefined
    renderUrl = (context) => {
      const blob = context.renderer === 'skyline' && skylineRenderBlob
        ? skylineRenderBlob
        : renderBlob
      const url = URL.createObjectURL(blob)
      threadUrls.push(url)
      return url
    }
  }
  const watcher = createThreadErrorWatcher(view, programId)

  let host: WasmBrowserHost | undefined
  try {
    host = new WasmBrowserHost({
      appId,
      manifest,
      serviceUrl,
      renderUrl,
      renderUrlQuery,
      initialPath,
      container,
      apiHandlers,
      syncApiHandlers,
      ...(options.initialExitState !== undefined
        ? { initialExitState: options.initialExitState }
        : {}),
      ...(options.maxPageStack !== undefined ? { maxPageStack: options.maxPageStack } : {}),
      onState: (state) => {
        for (const listener of stateListeners) listener(state)
      },
      onDiagnostic: (diagnostic) => {
        for (const listener of diagnosticListeners) listener(diagnostic)
      },
      ...(options.onHostRequest ? { onHostRequest: options.onHostRequest } : {}),
    }, options.hostCoreFactory ?? createDefaultHostCoreFactory())

    // Wire host callbacks before launch: the first page can already emit global
    // events (worker messages, keyboard/sensor events) while it is booting.
    emitGlobalEvent = (name, payload) => host!.emitGlobalEvent(name, payload)
    scrollActivePage = (scrollTop, behavior) => host!.scrollActivePage(scrollTop, behavior)
    const launch = host.launch()
    // If the thread reports a boot error first, the abandoned launch promise
    // must not become an unhandled rejection when cleanup disposes the host.
    launch.catch(() => undefined)
    await Promise.race([launch, watcher.promise])
  } catch (error) {
    watcher.dispose()
    builtIn.dispose()
    host?.dispose()
    for (const url of threadUrls) URL.revokeObjectURL(url)
    if (error instanceof TinyWebSdkError) throw error
    throw new TinyWebSdkError(
      'THREAD_BOOT_FAILED',
      `The mini-program did not start: ${describeError(error)}`,
      { hint: 'Check the artifact directory, the host APIs and the browser console.', cause: error },
    )
  }
  watcher.dispose()

  const liveHost = host
  return new TinyProgram({
    appId,
    baseUrl: loader.baseUrl,
    capabilities,
    storage,
    host: liveHost,
    stateListeners,
    diagnosticListeners,
    cleanup() {
      watcher.dispose()
      builtIn.dispose()
    },
    threadUrls,
  })
}
