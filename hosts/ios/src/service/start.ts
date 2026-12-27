import { createApiHost, createGlobalEventHub } from '@tiny-devkit/api'
import type { ApiContext } from '@tiny-devkit/api'
import { bootServiceThread } from '@tiny-devkit/runtime'
import type {
  RuntimeManifest,
  ServiceThreadRuntime,
  TemplateRegistry,
} from '@tiny-devkit/runtime'
import { connectHostBridge, installHostBridge } from '@tiny-devkit/bridge'
import { createSkylineBuiltinComponentProvider } from '@tiny-devkit/components-skyline'
import { createRemoteCanvasAdapter } from './canvas'
import { createIOSApiExtensions, IOS_HOST_API_KEYS } from './capabilities'
import { installHostShims } from './shims'
import {
  createIosNativeWorkletHost,
  createIosSkylineNativeBackend,
} from './skyline-bridge'
import {
  createNativeTransport,
  errorText,
  evaluateSource,
  installNativeSyncHost,
  reportError,
  type HostGlobal,
} from './transport'

export type TinyIOSApp = {
  appId: string
  label: string
  manifest: RuntimeManifest
  templatesSource: string
  serviceSource: string
  /** Compiler-emitted service chunks keyed by subpackage root. */
  subPackageSources?: Record<string, string>
  styles: Record<string, string>
  assetsBase: string
  launchOptions?: unknown
}

/**
 * Boot one mini-program service thread inside a JavaScriptCore context.
 *
 * The native host evaluates the generic engine after installing `__tinySend`,
 * `__tinySchedule` and the logging callbacks, and after injecting
 * `globalThis.__TINY_IOS_APP__` with the compiled app data.
 */
export function startTinyService(app: TinyIOSApp): void {
  installHostShims()
  const host = globalThis as unknown as HostGlobal
  const iosHost = (host.__TINY_IOS__ ?? {}) as HostGlobal

  const initialPath = app.manifest.pages[0]?.path ?? ''
  const launchOptions = app.launchOptions ?? {
    path: initialPath,
    query: {},
    scene: 1001,
  }

  let templates: TemplateRegistry | undefined
  let serviceEvaluated = false
  const evaluatedSubPackages = new Set<string>()

  const loadTemplates = (): TemplateRegistry => {
    if (templates) return templates
    const transformed = app.templatesSource.replace(/\bexport\s+default\s+/, 'return ')
    if (transformed === app.templatesSource) {
      throw new Error('templates.js does not contain an export default')
    }
    let value: TemplateRegistry
    try {
      value = new Function(transformed)() as TemplateRegistry
    } catch (error) {
      reportError(`templates.js: ${errorText(error)}`)
      throw error
    }
    if (!value) throw new Error('templates.js did not return a template registry')
    templates = value
    return value
  }

  const transport = createNativeTransport(host)
  installHostBridge(transport)
  const connection = connectHostBridge({
    localRole: 'service',
    peerRole: 'host',
    capabilities: { role: 'service' },
  })
  const canvas = createRemoteCanvasAdapter((payload) => {
    const send = host.__tinyCanvasSend
    if (typeof send === 'function') send(JSON.stringify(payload))
  })
  const { readSystemInfo } = installNativeSyncHost(host, transport, iosHost)

  const compatibility = app.manifest.runtimeCompatibility
  let runtime: ServiceThreadRuntime | undefined
  const events = createGlobalEventHub({
    onListenerError: (event, error) => connection.sendDiagnostic('warn', {
      code: 'GLOBAL_EVENT_LISTENER_ERROR',
      message: `${event}: ${error instanceof Error ? error.message : String(error)}`,
    }),
  })
  const apiContext: ApiContext = {
    connection,
    hostCapabilities: new Set(IOS_HOST_API_KEYS),
    apiName: compatibility.api.global,
    apiNamespaces: [compatibility.api.global, ...compatibility.api.aliases],
    canvas,
    resolveAssetUrl: (assetPath) => (
      app.assetsBase + assetPath.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')
    ),
    events,
    launchOptions,
    getActivePage: () => runtime?.activePage,
    getCurrentPagePath: () => runtime?.activePage?.path,
    get pageId() {
      return runtime?.activePage?.pageId
    },
    get tabBar() {
      return runtime?.tabBar
    },
    setNextPageEventChannel: (channel) => (
      runtime?.setNextPageEventChannel(channel) ?? (() => {})
    ),
    nativeWorklet: createIosNativeWorkletHost(host),
  }
  const apiHost = createApiHost(apiContext, createIOSApiExtensions(iosHost, readSystemInfo))
  host.__tinyServiceStarted?.(initialPath)

  try {
    runtime = bootServiceThread({
      connection,
      apiHost,
      manifest: app.manifest,
      initialPath,
      launchOptions,
      builtinComponents: createSkylineBuiltinComponentProvider({
        hostRequest: (method, payload) => connection.call(
          'tree',
          'hostRequest',
          { method, payload },
          {
            ...(runtime?.activePage?.pageId ? { pageId: runtime.activePage.pageId } : {}),
            timeoutMs: 0,
          },
        ),
      }),
      skylineBackend: createIosSkylineNativeBackend(host),
      maxPageStack: 10,
      loadTemplates,
      loadStyle: (stylePath) => app.styles[stylePath] ?? '',
      resolveAssetUrl: apiContext.resolveAssetUrl,
      resolveProtocolRelativeUrl: (url) => `https:${url}`,
      loadArtifacts: async () => {
        if (serviceEvaluated) return
        serviceEvaluated = true
        evaluateSource(app.serviceSource, 'service.js')
      },
      loadSubPackage: async (root) => {
        if (evaluatedSubPackages.has(root)) return
        const source = app.subPackageSources?.[root]
        if (!source) return
        evaluatedSubPackages.add(root)
        evaluateSource(source, `${root}.js`)
      },
      events,
      onPageRelease: (pageId) => canvas.releaseCanvasNode?.({ pageId }),
      resolveSelectorNode: async ({ selector, pageId, id, width, height }) => (
        (await canvas.acquireCanvasNode?.({
          selector,
          pageId: pageId ?? runtime?.activePage?.pageId,
          canvasId: id ?? '',
          width,
          height,
          resolveAssetUrl: (src) => (
            apiContext.resolveAssetUrl?.(src, { sourcePath: runtime?.activePage?.path ?? '' }) ?? undefined
          ),
        })) ?? null
      ),
    })
  } catch (error) {
    reportError(`service bootstrap: ${errorText(error)}`)
    throw error
  }
}
