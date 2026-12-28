import type { BridgeConnection } from '@tiny-devkit/bridge'
import { DIAGNOSTIC_CODES } from '@tiny-devkit/manifest'
import type { WxsModuleTable, WxsRuntime } from '@tiny-devkit/wxs-runtime'
import type { MiniProgramComponentSchema } from '../../component/schema'
import { cloneJsonSafe } from '../../shared/data'
import type { StyleLoader, TemplateRegistry } from '../../shared/template'
import { RuntimeTracer } from '../../shared/trace'
import {
  encodeTsno,
  TREE_PROTOCOL,
  TSNO_FLAG_COMPOSED,
  type TreePatchPayload,
} from '../../tree-protocol/protocol'
import { LogicTreeAdapter } from '../logic-tree/adapter'
import type {
  BuiltinComponentProvider,
  LogicFrameworkContext,
  PageBackendSelector,
} from '../logic-tree/glass/adapter'
import type { SkylineNativeBackend } from '../logic-tree/skyline-native-backend'
import { NodeOperationLedger } from '../logic-tree/node-operation-ledger'
import { attachRenderInbound, type RenderWxsEffect } from './inbound'
import type { ServiceRenderPage, ServiceRenderPort } from './port'
import {
  RenderProjection,
  type RenderProjectionOptions,
  type ServicePageComponent,
} from './projection'
import { createRenderRpc } from './rpc'
import { RenderUpdateScheduler } from './scheduler'
import { WxsBindingStore } from './wxs-bindings'
import {
  dispatchWxsEffect,
  installWxsEventHost,
  type WxsEventHostOptions,
} from './wxs-host'

export type { ServiceRenderPage, ServiceRenderPort } from './port'
export type { ServicePageComponent } from './projection'

/** Page-scoped framework hooks forwarded to the logic tree. */
export type ServiceLogicFrameworkContext = LogicFrameworkContext

/** Cross-thread tree protocol observability options. */
export type TreeProtocolOptions = {
  /**
   * Observability hook: size of every `tree.flow` / `tree.patch` payload.
   *
   * `bytes` is the JSON text length (characters, not UTF-8 bytes) of the whole
   * payload, so the parts can be compared with each other and with the mount
   * baseline. Off by default; enabling it costs one stringify per batch.
   */
  onPayload?: (info: TreePayloadInfo) => void
}

export type TreePayloadInfo = {
  kind: 'flow' | 'patch'
  pageId: string
  bytes: number
  /** Service-owned tree operations carried by this message. */
  nodeOpsBytes: number
  /** Per-component value updates (WXS `change:prop`, diagnostics). */
  componentDataBytes: number
  /** Newly registered component shell definitions carried on a patch. */
  definitionsBytes: number
}

export type ServiceRenderBridgeOptions = RenderProjectionOptions & {
  connection: BridgeConnection
  loadTemplates: () => Promise<TemplateRegistry> | TemplateRegistry
  getPage: (pageId: string) => ServiceRenderPage | undefined
  /** `this.router` / `this.pageRouter` / opener-channel hooks for the logic tree. */
  frameworkContext?: ServiceLogicFrameworkContext
  onLogicTreeCreated?: (tree: unknown) => void
  /** Report an error raised by page/component logic (the app `onError` hook). */
  onError: (message: string) => void
  /** Page-scoped WXS runtime shared with generated service templates. */
  wxsRuntime?: WxsRuntime
  /** Element-projection mode; defaults to `never` (data-only mount). */
  treeProtocol?: TreeProtocolOptions
  /** Optional per-page glass-easel backend factory (WebView Shadow vs Skyline Composed). */
  selectBackend?: PageBackendSelector
  /** Optional host/glue-supplied built-in component provider (keeps kernel pure). */
  builtinComponents?: BuiltinComponentProvider
  /** Optional zero-JSON native Skyline backend bypassing bridge serialization for nodeOps. */
  skylineBackend?: SkylineNativeBackend
  /** Optional host hook resolving `.fields({ node: true })` / `.node()` handles. */
  resolveSelectorNode?: import('../logic-tree/query').SelectorNodeResolver
  /** Optional monotonic microsecond clock for Perfetto tracing (ADR-0037 Phase 1). */
  nowUs?: () => number
}

/**
 * Service-render bridge, the façade of the service-side render layer.
 *
 * The bridge owns the logic-tree lifecycle and transport wiring. Payload
 * projection lives in `projection.ts`; batching and `setData` completions live
 * in `scheduler.ts`; WXS state, inbound events and render RPCs have their own
 * modules. The page stack and API modules talk to this class only through
 * {@link ServiceRenderPort}.
 */
export class ServiceRenderBridge implements ServiceRenderPort {
  private readonly options: ServiceRenderBridgeOptions
  private readonly connection: BridgeConnection
  private readonly projection: RenderProjection
  private readonly scheduler = new RenderUpdateScheduler()
  private readonly bindings = new WxsBindingStore()
  private readonly mountedPages = new Set<string>()
  private logicTree: LogicTreeAdapter | null = null
  private wxsModules?: WxsModuleTable
  private wxsHostOptions?: WxsEventHostOptions
  private readonly pendingTabBarReady = new Map<
    string,
    Array<(tabBar: unknown) => void>
  >()
  private readonly nodeOperationLedger = new NodeOperationLedger()
  private readonly tracer: RuntimeTracer

  constructor(options: ServiceRenderBridgeOptions) {
    this.options = options
    this.connection = options.connection
    this.tracer = new RuntimeTracer({
      lane: 'service',
      connection: this.connection,
      ...(options.nowUs ? { nowUs: options.nowUs } : {}),
    })
    this.projection = new RenderProjection(options, () => this.logicTree)
    attachRenderInbound(this.connection, {
      getLogicTree: () => this.logicTree,
      isMounted: (pageId) => this.mountedPages.has(pageId),
      sendFlow: (pageId) => this.sendTreeFlow(pageId),
      flushPageReady: (pageId) => this.flushPageReady(pageId),
      reportError: (message) => this.options.onError(message),
      dispatchWxsEffect: (pageId, effect) => this.dispatchWxsEffect(pageId, effect),
      acknowledgeRenders: (tokens) => this.acknowledgeRenders(tokens),
      tracer: this.tracer,
    })
  }

  get trace(): RuntimeTracer {
    return this.tracer
  }

  /**
   * Build the definition table and logic tree after artifacts and host state
   * are available. Returns the component schemas the bootstrap reply carries.
   */
  async start(): Promise<MiniProgramComponentSchema[]> {
    const schemas = this.tracer.span('service.initSchemas', 'lifecycle', () => (
      this.projection.initialize()
    ))
    const loadTemplatesStartUs = this.tracer.isEnabled() ? this.tracer.nowUs() : 0
    const templates = await this.options.loadTemplates()
    if (this.tracer.isEnabled()) {
      this.tracer.recordComplete('service.loadTemplates', 'lifecycle', loadTemplatesStartUs)
    }
    this.wxsModules = templates.wxsModules
    const initTreeStartUs = this.tracer.isEnabled() ? this.tracer.nowUs() : 0
    this.logicTree = new LogicTreeAdapter({
      manifest: this.options.manifest,
      templates,
      ...(this.options.loadStyle ? { loadStyle: this.options.loadStyle } : {}),
      ...(this.options.resolveAssetUrl
        ? { resolveAssetUrl: this.options.resolveAssetUrl }
        : {}),
      ...(this.options.resolveProtocolRelativeUrl
        ? { resolveProtocolRelativeUrl: this.options.resolveProtocolRelativeUrl }
        : {}),
      ...(this.options.isComponentPage
        ? { isComponentPage: this.options.isComponentPage }
        : {}),
      pageOptions: this.options.pageOptions,
      componentDefinitions: this.options.componentDefinitions,
      ...(this.options.frameworkContext
        ? { frameworkContext: this.options.frameworkContext }
        : {}),
      onDataChange: (pageId) => this.scheduleTreeUpdate(pageId),
      pageFields: (pageId) => (
        this.options.getPage(pageId) as unknown as Record<string, unknown> | undefined
      ),
      onCustomEvent: (pageId, componentId, name, detail, eventOptions) => {
        // JS listeners already ran in the logic tree. Only forward events that
        // actually have a WXS binding on this page: forwarding every
        // `triggerEvent` would replay unrelated custom events in the render
        // tree (and cost a bridge message per event).
        if (!this.bindings.hasEvent(pageId, name)) return
        this.connection.sendEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.customEvent, {
          pageId,
          componentId,
          name,
          detail: cloneJsonSafe(detail),
          ...(eventOptions ? { options: cloneJsonSafe(eventOptions) } : {}),
        }, { pageId })
      },
      onDiagnostic: (diagnostic) => this.connection.sendDiagnostic('warn', diagnostic),
      onError: (pageId, message, details) => {
        this.options.onError(message)
        this.connection.sendDiagnostic('error', {
          code: DIAGNOSTIC_CODES.EVENT_HANDLER_ERROR,
          message,
          details,
        }, pageId)
      },
      afterRender: (pageId, callback) => this.completeAfterRender(pageId, callback),
      ...(this.options.wxsRuntime ? { wxsRuntime: this.options.wxsRuntime } : {}),
      ...(this.options.selectBackend ? { selectBackend: this.options.selectBackend } : {}),
      ...(this.options.builtinComponents
        ? { builtinComponents: this.options.builtinComponents }
        : {}),
      ...(this.options.resolveSelectorNode
        ? { resolveSelectorNode: this.options.resolveSelectorNode }
        : {}),
      wxsScope: 'thread',
      nodeOperationLedger: this.nodeOperationLedger,
      ...createRenderRpc(this.connection),
    })
    this.logicTree.registerComponentSchemas(schemas)
    this.installWxsHost()
    this.options.onLogicTreeCreated?.(this.logicTree)
    if (this.tracer.isEnabled()) {
      this.tracer.recordComplete('service.initLogicTree', 'lifecycle', initTreeStartUs)
    }
    return schemas
  }

  /**
   * Rebuild the render-facing schema/definition table after a lazy package
   * registered new components. Returns the newly added schemas.
   */
  refreshComponentDefinitions(pageId?: string): MiniProgramComponentSchema[] {
    if (!pageId) return this.projection.refresh()
    // Loading a lazy component definition makes glass-easel replace placeholders
    // through its backend, outside the normal setData page attribution window.
    this.nodeOperationLedger.begin(pageId)
    let added: MiniProgramComponentSchema[]
    try {
      added = this.projection.refresh()
    } finally {
      this.nodeOperationLedger.end(pageId)
    }
    if (added.length > 0) this.scheduleTreeUpdate(pageId)
    return added
  }

  /** Serializable schemas for component-as-page artifacts, for bootstrap. */
  pageComponents(): ServicePageComponent[] {
    return this.projection.pageComponents()
  }

  mountPage(page: ServiceRenderPage): void {
    if (!this.logicTree || this.mountedPages.has(page.pageId)) return
    this.tracer.span('service.mountPage', 'page', () => {
      this.tracer.span('glass.mountPage', 'glass', () => {
        this.logicTree!.mountPage(page.path, page.data, page.pageId)
      }, { pageId: page.pageId, args: { path: page.path } })
      this.mountedPages.add(page.pageId)
      this.sendTreeFlow(page.pageId)
      // The first snapshot carries the full map; later updates only send changes.
      this.tracer.span('glass.seedComponentData', 'glass', () => {
        this.logicTree!.seedComponentData(page.pageId)
      }, { pageId: page.pageId })
      this.flushTabBarReady(page.pageId)
    }, { pageId: page.pageId, args: { path: page.path } })
  }

  unmountPage(pageId: string): void {
    if (this.pageRenderer(pageId) === 'skyline') {
      this.options.skylineBackend?.destroyPage(pageId)
    }
    this.mountedPages.delete(pageId)
    this.scheduler.dropPage(pageId)
    this.bindings.clear(pageId)
    this.pendingTabBarReady.delete(pageId)
    this.logicTree?.unmountPage(pageId)
  }

  /**
   * The pageframe mounted the page and finished its first render.
   *
   * `ready` still waits for any update the page raised from `onLoad`/`onShow`
   * (that data must be in the first observable layout), so it rides the normal
   * completion queue instead of running inline.
   */
  flushPageReady(pageId: string): void {
    if (!this.logicTree) return
    this.completeAfterRender(pageId, () => this.logicTree?.flushPageReady(pageId))
  }

  /**
   * Run a `setData` completion once the render thread applied the update that
   * carries the data. The token rides on the next `tree.patch`/`tree.flow` for
   * the page; a batch that produces no bridge message (nothing observable
   * changed) completes right after the service-side flush.
   */
  completeAfterRender(pageId: string, callback: () => void): void {
    if (typeof callback !== 'function') return
    if (!this.logicTree) {
      // No render tree exists (standalone kernel harness): keep the callback
      // asynchronous, like WeChat, instead of falling back to sync delivery.
      queueMicrotask(() => this.runCompletion(pageId, callback))
      return
    }
    this.scheduler.queueCompletion(pageId, callback)
    this.scheduleTreeUpdate(pageId)
  }

  /**
   * `this.getTabBar(callback)` compatibility: the custom tab bar is a service
   * component, so it can be resolved before its render view exists. If the
   * page has not created it yet, wait for the next service-side mount/update.
   */
  onTabBarReady(pageId: string, callback: (tabBar: unknown) => void): void {
    if (typeof callback !== 'function') return
    const tabBar = this.logicTree?.selectComponents(pageId, 'custom-tab-bar', false)[0]
    if (tabBar) {
      callback(tabBar)
      return
    }
    if (!this.mountedPages.has(pageId)) return
    const queue = this.pendingTabBarReady.get(pageId)
    if (queue) queue.push(callback)
    else this.pendingTabBarReady.set(pageId, [callback])
  }

  syncPageData(pageId: string, patch: Record<string, unknown>): void {
    if (!this.logicTree || !this.mountedPages.has(pageId)) return
    try {
      // `applyPageData` goes through the page root's glass `setData`, whose
      // wrapper records the patch; recording it here too would double it.
      this.tracer.span('service.setData', 'service', () => {
        this.logicTree!.applyPageData(pageId, patch)
      }, { pageId, args: { keyCount: Object.keys(patch).length } })
      this.scheduleTreeUpdate(pageId)
    } catch (error) {
      // The glass `setData` wrapper records a patch only after glass accepted
      // it, so a failure here left nothing behind; dropping "the last patch"
      // would discard an earlier valid patch from the same tick.
      this.connection.sendDiagnostic('warn', {
        code: DIAGNOSTIC_CODES.LOGIC_TREE_ERROR,
        message: error instanceof Error ? error.message : String(error),
      }, pageId)
    }
  }

  triggerPageLifetime(
    pageId: string,
    phase: 'show' | 'hide' | 'resize',
    event?: unknown,
  ): void {
    this.logicTree?.triggerPageLifetime(pageId, phase, event)
  }

  selectComponents(pageId: string, selector: string, all: boolean): unknown[] {
    return this.logicTree?.selectComponents(pageId, selector, all) ?? []
  }

  relationNodes(pageId: string, relationKey: string): unknown[] {
    return this.logicTree?.relationNodes(pageId, relationKey) ?? []
  }

  pageSelectorQuery(pageId: string): Record<string, unknown> {
    return this.logicTree?.pageSelectorQuery(pageId) ?? {}
  }

  pageIntersectionObserver(
    pageId: string,
    options: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return this.logicTree?.pageIntersectionObserver(pageId, options) ?? {}
  }

  pageAnimate(
    pageId: string,
    selector: string,
    keyframes: unknown,
    duration: unknown,
    options?: unknown,
  ): boolean {
    return this.logicTree?.pageAnimate(pageId, selector, keyframes, duration, options) ?? false
  }

  pageClearAnimate(
    pageId: string,
    selector: string,
    options?: unknown,
    callback?: unknown,
  ): boolean {
    return this.logicTree?.pageClearAnimate(pageId, selector, options, callback) ?? false
  }

  pageApplyAnimatedStyle(
    pageId: string,
    selector: string,
    updater: () => unknown,
    options?: Record<string, unknown>,
    callback?: () => void,
  ): boolean {
    return this.logicTree?.pageApplyAnimatedStyle(pageId, selector, updater, options, callback) ?? false
  }

  pageClearAnimatedStyle(
    pageId: string,
    selector: string,
    properties?: string[],
    callback?: () => void,
  ): boolean {
    return this.logicTree?.pageClearAnimatedStyle(pageId, selector, properties, callback) ?? false
  }

  /**
   * Apply a service-side HMR update while preserving page stack & component state (ADR-0037 Phase 4A).
   */
  applyHmr(payload: {
    kind?: string
    ownerPath?: string
    stylePatch?: { ownerPath?: string; outputPath: string; css: string; lowPriorityCss?: string }
  }): { applied: boolean; kind: string; reason?: string } {
    const kind = String(payload.kind ?? 'full-reload')
    if (kind === 'style' && payload.stylePatch) {
      const patch = payload.stylePatch
      for (const pageId of this.mountedPages) {
        if (this.pageRenderer(pageId) === 'skyline' && this.options.skylineBackend) {
          this.options.skylineBackend.appendSourceStylesheet(pageId, patch.outputPath, patch.css, 0)
          this.options.skylineBackend.flush?.(pageId)
        }
      }
      return { applied: true, kind: 'style' }
    }
    if (kind === 'template') {
      // Trigger incremental re-evaluation on mounted pages while preserving live page data.
      for (const pageId of this.mountedPages) {
        const page = this.options.getPage(pageId)
        if (page) {
          this.syncPageData(pageId, page.data)
        }
      }
      return { applied: true, kind: 'template' }
    }
    this.connection.sendDiagnostic('log', {
      code: 'HMR_RELOAD_REASON',
      message: `HMR fallback to state-preserved reload for ${kind}`,
      details: { kind, ownerPath: payload.ownerPath },
    })
    return { applied: false, kind, reason: 'state-preserved-reload-required' }
  }

  pageRenderer(pageId: string): 'webview' | 'skyline' {
    return this.logicTree?.pageRenderer(pageId) ?? 'webview'
  }

  private dispatchWxsEffect(pageId: string, effect: RenderWxsEffect): void {
    if (!this.logicTree || !this.wxsHostOptions) return
    dispatchWxsEffect(this.logicTree, pageId, effect, this.wxsHostOptions)
  }

  private installWxsHost(): void {
    this.wxsHostOptions = {
      getLogicTree: () => this.logicTree ?? undefined,
      getPage: (pageId) => this.options.getPage(pageId),
      requestRenderUpdate: (pageId) => this.scheduleTreeUpdate(pageId),
      onBinding: (pageId, binding) => {
        this.bindings.register(pageId, binding)
      },
      onDiagnostic: (pageId, code, message, details) => {
        this.connection.sendDiagnostic('warn', { code, message, details }, pageId)
      },
    }
    // WXS event handlers resolve their `ins` descriptor through this global
    // hook. Install before the first page mounts so the first event already
    // has one; a new service thread simply replaces the previous hook.
    installWxsEventHost(this.wxsHostOptions)
  }

  private sendTreeFlow(pageId: string): void {
    const startUs = this.tracer.isEnabled() ? this.tracer.nowUs() : 0
    const ack = this.scheduler.takeCompletionBatch(pageId)
    const nodeOps = this.logicTree?.takeNodeOperations(pageId) ?? []
    const nativeSkyline = this.pageRenderer(pageId) === 'skyline'
      ? this.options.skylineBackend
      : undefined
    const bridgeTsno = !nativeSkyline && nodeOps.length > 0
      ? this.tracer.span(
          'tsno.encode',
          'bridge',
          () => encodeTsno(nodeOps),
          { pageId, args: { opCount: nodeOps.length } },
        )
      : undefined
    const payload = this.projection.buildServiceFlow(
      pageId,
      ack,
      this.wxsModules,
      bridgeTsno ? 0 : undefined,
    )
    if (!payload) return
    if (nativeSkyline) {
      const rootViewId = (payload.pageFrame as { rootViewId?: string } | undefined)?.rootViewId
      const skylineOps = rootViewId
        ? [...nodeOps, { op: 'setRoot' as const, id: rootViewId }]
        : nodeOps
      if (skylineOps.length > 0) {
        const tsno = this.tracer.span(
          'tsno.encode',
          'bridge',
          () => encodeTsno(skylineOps, TSNO_FLAG_COMPOSED),
          { pageId, args: { opCount: skylineOps.length, composed: true } },
        )
        this.tracer.span(
          'skyline.applyOperationsBinary',
          'skyline',
          () => nativeSkyline.applyOperationsBinary(pageId, tsno),
          { pageId, args: { opCount: skylineOps.length, tsnoBytes: tsno.byteLength } },
        )
      }
      nativeSkyline.flush?.(pageId)
    }
    this.reportTreePayload('flow', pageId, payload, bridgeTsno?.byteLength ?? 0)
    if (this.tracer.isEnabled()) {
      this.tracer.recordComplete('service.sendTreeFlow', 'tree', startUs, {
        pageId,
        args: {
          opCount: nodeOps.length,
          tsnoBytes: bridgeTsno?.byteLength ?? 0,
          nativeSkyline: Boolean(nativeSkyline),
        },
      })
      if (ack) {
        for (const token of ack) {
          this.tracer.recordFlow('tree.flow', 'tree', 's', `ack:${token}`, { pageId })
        }
      }
    }
    this.connection.sendEvent(
      TREE_PROTOCOL.domain,
      TREE_PROTOCOL.flow,
      payload,
      {
        pageId,
        ...(bridgeTsno ? { attachments: [bridgeTsno] } : {}),
      },
    )
  }

  private scheduleTreeUpdate(pageId: string): void {
    if (!this.logicTree || !this.mountedPages.has(pageId)) return
    this.scheduler.schedule(pageId, (id) => this.flushPage(id))
  }

  private flushPage(pageId: string): void {
    if (!this.logicTree || !this.mountedPages.has(pageId)) return
    const startUs = this.tracer.isEnabled() ? this.tracer.nowUs() : 0
    try {
      const nodeOps = this.logicTree?.takeNodeOperations(pageId)
      const componentData = this.tracer.span(
        'glass.updateComponentData',
        'glass',
        () => this.logicTree!.updateComponentData(pageId),
        { pageId },
      )
      const hasComponentData = Object.keys(componentData).length > 0
      const definitions = nodeOps
        ? this.projection.newDefinitionsForNodeOps(pageId, nodeOps)
        : []
      const nativeSkyline = this.pageRenderer(pageId) === 'skyline'
        ? this.options.skylineBackend
        : undefined
      if (nativeSkyline && nodeOps && nodeOps.length > 0) {
        const tsno = this.tracer.span(
          'tsno.encode',
          'bridge',
          () => encodeTsno(nodeOps, TSNO_FLAG_COMPOSED),
          { pageId, args: { opCount: nodeOps.length, composed: true } },
        )
        this.tracer.span(
          'skyline.applyOperationsBinary',
          'skyline',
          () => nativeSkyline.applyOperationsBinary(pageId, tsno),
          { pageId, args: { opCount: nodeOps.length, tsnoBytes: tsno.byteLength } },
        )
        nativeSkyline.flush?.(pageId)
      }
      const bridgeTsno = !nativeSkyline && nodeOps && nodeOps.length > 0
        ? this.tracer.span(
            'tsno.encode',
            'bridge',
            () => encodeTsno(nodeOps),
            { pageId, args: { opCount: nodeOps.length } },
          )
        : undefined
      if (Boolean(bridgeTsno) || hasComponentData || definitions.length > 0) {
        const ack = this.scheduler.takeCompletionBatch(pageId)
        const payload: TreePatchPayload = this.projection.buildPatch(pageId, {
          ...(definitions.length > 0 ? { definitions } : {}),
          ...(bridgeTsno ? { nodeOpsAttachment: 0 } : {}),
          componentData,
          ...(ack ? { ack } : {}),
        })
        this.reportTreePayload('patch', pageId, payload, bridgeTsno?.byteLength ?? 0)
        if (this.tracer.isEnabled()) {
          this.tracer.recordComplete('service.flushPage', 'tree', startUs, {
            pageId,
            args: {
              opCount: nodeOps?.length ?? 0,
              tsnoBytes: bridgeTsno?.byteLength ?? 0,
              nativeSkyline: Boolean(nativeSkyline),
            },
          })
          if (ack) {
            for (const token of ack) {
              this.tracer.recordFlow('tree.patch', 'tree', 's', `ack:${token}`, { pageId })
            }
          }
        }
        this.connection.sendEvent(
          TREE_PROTOCOL.domain,
          TREE_PROTOCOL.patch,
          payload,
          {
            pageId,
            ...(bridgeTsno ? { attachments: [bridgeTsno] } : {}),
          },
        )
      } else {
        this.scheduler.flushCompletions(pageId, (id, callback) => (
          this.runCompletion(id, callback)
        ))
      }
      this.flushTabBarReady(pageId)
    } catch (error) {
      this.connection.sendDiagnostic('warn', {
        code: DIAGNOSTIC_CODES.LOGIC_TREE_ERROR,
        message: error instanceof Error ? error.message : String(error),
      }, pageId)
      // The update failed before it crossed the bridge; still run the
      // completions once instead of leaving them pending forever.
      this.scheduler.flushCompletions(pageId, (id, callback) => (
        this.runCompletion(id, callback)
      ))
    }
  }

  /** Optional payload-size telemetry (benchmarks, devtool diagnostics). */
  private reportTreePayload(
    kind: 'flow' | 'patch',
    pageId: string,
    payload: Record<string, unknown>,
    nodeOpsBytes: number,
  ): void {
    const report = this.options.treeProtocol?.onPayload
    if (!report) return
    const size = (value: unknown): number => {
      if (value === undefined) return 0
      try {
        return JSON.stringify(value)?.length ?? 0
      } catch {
        return 0
      }
    }
    report({
      kind,
      pageId,
      bytes: size(payload) + nodeOpsBytes,
      nodeOpsBytes,
      componentDataBytes: size(payload.componentData),
      definitionsBytes: size(payload.definitions),
    })
  }

  /** The render thread reflected one or more batches. */
  private acknowledgeRenders(tokens: string[]): void {
    if (this.tracer.isEnabled()) {
      for (const token of tokens) {
        this.tracer.recordFlow('service.ackComplete', 'tree', 'f', `ack:${token}`)
      }
    }
    this.scheduler.acknowledgeRenders(tokens, (pageId, callback) => (
      this.runCompletion(pageId, callback)
    ))
  }

  private runCompletion(pageId: string, callback: () => void): void {
    try {
      callback()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.options.onError(message)
      this.connection.sendDiagnostic('error', {
        code: DIAGNOSTIC_CODES.SET_DATA_CALLBACK_ERROR,
        message,
        details: error instanceof Error && error.stack ? { stack: error.stack } : {},
      }, pageId || undefined)
    }
  }

  private flushTabBarReady(pageId: string): void {
    const callbacks = this.pendingTabBarReady.get(pageId)
    if (!callbacks || callbacks.length === 0) return
    const tabBar = this.logicTree?.selectComponents(pageId, 'custom-tab-bar', false)[0]
    if (!tabBar) return
    this.pendingTabBarReady.delete(pageId)
    for (const callback of callbacks) callback(tabBar)
  }
}
