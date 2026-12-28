import {
  DIAGNOSTIC_CODES,
  TINY_ENGINE_NAMING,
  resolveSkylineOptions,
  type Manifest,
  type PageArtifact,
  type SkylineRendererOptions,
} from '@tiny-devkit/manifest'
import type {
  RenderAnimationRequest,
  RenderClearAnimationRequest,
  RenderEventGeometry,
  RenderNode,
  RenderPatch,
  NodeOperationSink,
  NodeOperation,
  SkylineStyleSheetPayload,
} from '../../tree-protocol/protocol'
import { diffRenderTree } from '../../tree-protocol/diff'
import type { AssetUrlResolver, ProtocolRelativeUrlResolver } from '../../shared/assets'
import { normalizeAnimationFrames, animationTimingOptions } from '../../tree-protocol/animation'
import * as glassEasel from 'glass-easel'
import type { MiniProgramComponentSchema } from '../../component/schema'
import type { QueryNodeSnapshot } from './query'
import type { TemplateRegistry } from '../../shared/template'
import type { NormalizedComponentDefinition } from '../../component/definition/types'
import { wxsPageScopeKey, type WxsRuntime } from '@tiny-devkit/wxs-runtime'
import {
  GlassEaselRuntimeAdapter,
  type BuiltinComponentProvider,
  type LogicFrameworkContext,
  type PageBackendSelector,
  type PageRendererKind,
} from './glass/adapter'
import { NodeOperationLedger } from './node-operation-ledger'
import {
  LogicBackendContext,
  LogicBackendElement,
  findLogicNodeByElement,
  type LogicStyleSheetRole,
} from './backend'
import {
  ComposedLogicBackendContext,
  ComposedLogicBackendElement,
} from './composed-backend'
import { AnimatedStyleController } from './animated-style'
import { PageTreeManager } from './page-tree'
import { createRuntimeDiagnostic } from '../../shared/diagnostics'
import {
  createLogicSelectorQuery,
  queryLogicNodes,
  snapshotLogicNode,
  type QueryViewRequest,
  type QueryViewResult,
} from './query'
import type {
  ViewEventPayload,
  ViewIntersectionEntry,
  ViewIntersectionRequest,
  ViewRect,
} from './events'

export type LogicTreeAdapterOptions = {
  manifest: Manifest
  templates: TemplateRegistry
  pageOptions?: ReadonlyMap<string, { methods?: Record<string, (...args: unknown[]) => unknown> }>
  componentDefinitions?: ReadonlyMap<string, NormalizedComponentDefinition>
  /** Geometry of nodes addressed by their shared component/page id. */
  measureView?: (viewIds: string[]) => Promise<Record<string, ViewRect>>
  /** Scoped render query for nodes that have no render-side node id. */
  queryView?: (request: QueryViewRequest & { pageId?: string }) => Promise<QueryViewResult>
  loadStyle?: (outputPath: string) => string
  /** Host hook used to resolve stylesheet `url(...)` assets before delivery. */
  resolveAssetUrl?: AssetUrlResolver
  /** Host policy for protocol-relative stylesheet URLs in custom-scheme pages. */
  resolveProtocolRelativeUrl?: ProtocolRelativeUrlResolver
  /** Runtime page kind, derived from the actual registration. */
  isComponentPage?: (path: string) => boolean
  onDataChange?: (pageId: string) => void
  /** Raw `setData` patch a page root applied, before the render batch. */
  onPageDataPatch?: (pageId: string, patch: Record<string, unknown>) => void
  onDiagnostic?: (diagnostic: import('../../shared/diagnostics').RuntimeDiagnostic) => void
  /** Report a handler/observer error raised inside glass-easel. */
  onError?: (pageId: string | undefined, message: string, details?: unknown) => void
  /**
   * Run a component `setData` completion after the render thread applied the
   * update. Without it (standalone logic tree) the adapter falls back to
   * glass-easel's own render pass.
   */
  afterRender?: (pageId: string, callback: () => void) => void
  /** Router / opener-channel hooks for page and component instances. */
  frameworkContext?: LogicFrameworkContext
  viewIntersection?: {
    observe: (request: ViewIntersectionRequest & { pageId: string }) => void
    unobserve: (observerId: string, pageId: string) => void
  }
  /**
   * A component `triggerEvent` was dispatched in the logic tree. The service
   * forwards it to the render tree so WXS handlers run there (WeChat's view
   * side); JS listeners have already run here.
   */
  onCustomEvent?: (
    pageId: string,
    componentId: string,
    name: string,
    detail: unknown,
    options?: { bubbles?: boolean; composed?: boolean },
  ) => void
  /**
   * Fields of the actual page runtime instance. Page lifecycle methods may
   * assign custom fields (`this.lines = []`); template event handlers run on
   * the logic-tree method caller, so those reads need this fallback.
   */
  pageFields?: (pageId: string) => Record<string, unknown> | undefined
  /** Render-thread animation commands issued by `this.animate`/`clearAnimate`. */
  viewAnimation?: {
    play: (request: RenderAnimationRequest & { pageId: string }) => void
    clear: (request: RenderClearAnimationRequest & { pageId: string }) => void
  }
  /** Page-scoped WXS module state for service-side template evaluation. */
  wxsRuntime?: WxsRuntime
  /**
   * Scope of the service-side WXS module instances. WeChat 3.17.5
   * glass-easel keeps one module table per service thread (shared across
   * pages/instances); the legacy pageframe path keeps the old per-page scope.
   */
  wxsScope?: 'page' | 'thread'
  /**
   * Prototype/test hook for the service-owned node-operation protocol.
   *
   * Production wiring is still on the legacy snapshot/projection path until
   * the render mirror is implemented; the sink lets the service glass tree
   * emit the new protocol for in-memory parity tests.
   */
  nodeOperations?: NodeOperationSink
  /**
   * Per-page attribution for node operations. When present the backend sink
   * records every operation under the page currently evaluating its template.
   */
  nodeOperationLedger?: NodeOperationLedger
  /** Per-page glass-easel backend factory (WebView Shadow vs Skyline Composed). */
  selectBackend?: PageBackendSelector
  /** Optional host/glue-supplied built-in component provider (keeps kernel pure). */
  builtinComponents?: BuiltinComponentProvider
  /** Optional host hook resolving `.fields({ node: true })` / `.node()` handles. */
  resolveSelectorNode?: import('./query').SelectorNodeResolver
}

/**
 * Service-side logic tree: glass-easel runs against a recording backend and
 * projects a host-neutral render tree (`tree-protocol/protocol.ts`) for the render thread.
 */
export class LogicTreeAdapter {
  readonly backend: LogicBackendContext
  readonly composedBackend: ComposedLogicBackendContext
  readonly glass: GlassEaselRuntimeAdapter
  private readonly animatedStyles = new AnimatedStyleController()
  private readonly pageTrees = new Map<string, PageTreeManager>()
  private activePageId?: string
  private readonly pageStyleEntries = new Map<string, Array<{
    path: string
    content: string
    role: LogicStyleSheetRole
  }>>()
  private activeTouches: unknown[] | undefined
  private activeChangedTouches: unknown[] | undefined
  private readonly manifest: Manifest
  private readonly loadStyle: (outputPath: string) => string
  private readonly resolveAssetUrl?: AssetUrlResolver
  private readonly resolveProtocolRelativeUrl?: ProtocolRelativeUrlResolver
  private readonly isComponentPage?: (path: string) => boolean
  private componentSchemas: MiniProgramComponentSchema[] = []
  private componentDefinitions?: ReadonlyMap<string, NormalizedComponentDefinition>
  private readonly styledPages = new Set<string>()
  private readonly afterRender?: LogicTreeAdapterOptions['afterRender']
  private readonly measureView?: (viewIds: string[]) => Promise<Record<string, ViewRect>>
  private readonly queryView?: (request: QueryViewRequest & { pageId?: string }) => Promise<QueryViewResult>
  private readonly customTabBarPath?: string
  private readonly tabBarPagePaths = new Set<string>()
  private readonly onDiagnostic?: LogicTreeAdapterOptions['onDiagnostic']
  private readonly reportedPages = new Set<string>()
  private readonly viewIntersection?: LogicTreeAdapterOptions['viewIntersection']
  private readonly viewAnimation?: LogicTreeAdapterOptions['viewAnimation']
  private readonly wxsRuntime?: WxsRuntime
  private readonly wxsThreadScope: boolean
  private readonly nodeOperationLedger?: NodeOperationLedger
  private readonly onDataChange?: (pageId: string) => void
  private readonly builtinComponents?: BuiltinComponentProvider
  private readonly resolveSelectorNode?: import('./query').SelectorNodeResolver
  private readonly intersectionObservers = new Map<string, {
    callbacks: Map<string, (entry: Record<string, unknown>) => void>
    selectorByViewId: Map<string, string>
    pageId: string
  }>()
  private intersectionObserverCounter = 0

  constructor(options: LogicTreeAdapterOptions) {
    this.nodeOperationLedger = options.nodeOperationLedger
    this.onDataChange = options.onDataChange
    this.builtinComponents = options.builtinComponents
    this.resolveSelectorNode = options.resolveSelectorNode
    const recordNodeOp = options.nodeOperations || options.nodeOperationLedger
      ? (operation: NodeOperation) => {
          if (this.nodeOperationLedger) {
            if (!this.nodeOperationLedger.hasActivePage && this.activePageId) {
              this.nodeOperationLedger.recordFor(this.activePageId, operation)
              this.onDataChange?.(this.activePageId)
            } else {
              this.nodeOperationLedger.record(operation)
            }
          }
          options.nodeOperations?.(operation)
        }
      : undefined
    this.backend = new LogicBackendContext({
      ...(recordNodeOp ? { nodeOperations: recordNodeOp } : {}),
    })
    this.composedBackend = new ComposedLogicBackendContext({
      ...(recordNodeOp ? { nodeOperations: recordNodeOp } : {}),
      ...(options.resolveAssetUrl ? { resolveAssetUrl: options.resolveAssetUrl } : {}),
      resolveSourcePath: (node) => this.glass.sourcePathForNode(node),
      resolvePageId: (node) => this.glass.pageIdForNode(node),
      ...(options.builtinComponents?.transformAttribute
        ? { transformAttribute: options.builtinComponents.transformAttribute }
        : {}),
    })
    this.componentDefinitions = options.componentDefinitions
    this.manifest = options.manifest
    this.loadStyle = options.loadStyle ?? (() => '')
    this.resolveAssetUrl = options.resolveAssetUrl
    this.resolveProtocolRelativeUrl = options.resolveProtocolRelativeUrl
    this.isComponentPage = options.isComponentPage
    this.measureView = options.measureView
    this.queryView = options.queryView
    this.viewIntersection = options.viewIntersection
    this.viewAnimation = options.viewAnimation
    this.wxsRuntime = options.wxsRuntime
    this.wxsThreadScope = options.wxsScope === 'thread'
    this.onDiagnostic = options.onDiagnostic
    const appConfig = options.manifest.app?.configuration?.effective as
      | Record<string, unknown>
      | undefined
    const tabBar = appConfig?.tabBar
    if (tabBar && typeof tabBar === 'object' && !Array.isArray(tabBar)
      && (tabBar as Record<string, unknown>).custom === true) {
      const customPath = 'custom-tab-bar/index'
      if (options.manifest.components.some((component) => component.path === customPath)) {
        this.customTabBarPath = customPath
      }
      const list = (tabBar as Record<string, unknown>).list
      if (Array.isArray(list)) {
        for (const item of list) {
          if (!item || typeof item !== 'object') continue
          const pagePath = (item as Record<string, unknown>).pagePath
          if (typeof pagePath === 'string') {
            this.tabBarPagePaths.add(pagePath.replace(/^\/+/, ''))
          }
        }
      }
    }
    this.afterRender = options.afterRender
    this.glass = new GlassEaselRuntimeAdapter({
      backend: this.backend as unknown as glassEasel.GeneralBackendContext,
      ...(options.builtinComponents ? { builtinComponents: options.builtinComponents } : {}),
      selectBackend: (context) => {
        const custom = options.selectBackend?.(context)
        if (custom) return custom
        if (context.renderer === 'skyline') {
          return this.composedBackend as unknown as glassEasel.GeneralBackendContext
        }
        return undefined
      },
      manifest: options.manifest,
      templates: options.templates,
      ...(options.resolveAssetUrl ? { resolveAssetUrl: options.resolveAssetUrl } : {}),
      ...(options.resolveProtocolRelativeUrl
        ? { resolveProtocolRelativeUrl: options.resolveProtocolRelativeUrl }
        : {}),
      ...(options.isComponentPage ? { isComponentPage: options.isComponentPage } : {}),
      logicPageOptions: options.pageOptions,
      logicComponentDefinitions: options.componentDefinitions,
      ...(options.frameworkContext ? { frameworkContext: options.frameworkContext } : {}),
      logicQueryFactory: (component) => this.createSelectorQueryFor(component),
      componentHandleFactory: (component) => this.componentHandle(component),
      onLogicDataChange: options.onDataChange,
      ...(options.onPageDataPatch ? { onPageDataPatch: options.onPageDataPatch } : {}),
      ...(options.afterRender ? { afterRender: options.afterRender } : {}),
      ...(options.pageFields ? { pageFields: options.pageFields } : {}),
      ...(this.nodeOperationLedger
        ? {
          beginPageUpdate: (pageId: string) => this.nodeOperationLedger?.begin(pageId),
          endPageUpdate: (pageId: string) => this.nodeOperationLedger?.end(pageId),
        }
        : {}),
      logicTouchState: () => this.getActiveTouches(),
      logicIntersectionFactory: (component, observerOptions) => (
        this.createIntersectionObserverFor(component, observerOptions)
      ),
      logicAnimationFactory: {
        animate: (component, selector, keyframes, duration, options) => (
          this.animateFor(component, selector, keyframes, duration, options)
        ),
        clear: (component, selector, options, callback) => (
          this.clearAnimateFor(component, selector, options, callback)
        ),
        applyAnimatedStyle: (component, selector, updater, animOptions, callback) => (
          this.applyAnimatedStyleFor(component, selector, updater, animOptions, callback)
        ),
        clearAnimatedStyle: (component, selector, properties, callback) => (
          this.clearAnimatedStyleFor(component, selector, properties, callback)
        ),
      },
      onCustomEvent: (pageId, component, name, detail, eventOptions) => {
        const node = findLogicNodeByElement(component)
        if (!node) return
        options.onCustomEvent?.(pageId, this.ensureViewId(node), name, detail, eventOptions)
      },
    })
    this.wxsRuntime?.bindScopeResolver?.((renderer) => this.wxsScopeForRenderer(renderer))
    glassEasel.addGlobalErrorListener((error, method, relatedComponent) => {
      const message = error instanceof Error ? error.message : String(error)
      options.onError?.(
        this.glass.pageIdFor(relatedComponent),
        message,
        method ? { method } : undefined,
      )
    })
    this.backend.setScopeNameResolver(
      (scopeId) => this.glass.componentSpace.styleScopeManager.queryName(scopeId),
    )
    // The kernel owns the WeChat `"simple"` copy (`cloneDataValue`) at the
    // setData/initial-data boundaries; glass keeps references so Date and
    // function values are not flattened by its built-in strategy.
    this.glass.componentSpace.updateComponentOptions({
      dataDeepCopy: glassEasel.DeepCopyKind.None,
      propertyPassingDeepCopy: glassEasel.DeepCopyKind.None,
    })
    for (const page of options.manifest.pages) this.glass.registerPageArtifact(page)
  }

  registerComponentSchemas(schemas: MiniProgramComponentSchema[]): void {
    const merged = new Map(this.componentSchemas.map((schema) => [schema.path, schema]))
    for (const schema of schemas) merged.set(schema.path, schema)
    this.componentSchemas = [...merged.values()]
    this.glass.registerComponentSchemas(schemas)
    for (const pageTree of this.pageTrees.values()) {
      pageTree.components.replace(this.visibleSchemasFor(pageTree.path))
    }
  }

  mountPage(
    path: string,
    data: Record<string, unknown> = {},
    pageId: string,
  ): RenderNode | null {
    let styleStart: number | undefined
    if (!this.styledPages.has(path)) {
      this.styledPages.add(path)
      styleStart = this.backend.styleEntryCount()
      this.glass.registerStyles(
        this.manifest,
        this.loadStyle,
        this.componentSchemas,
        { pagePath: path },
      )
    }
    this.activePageId = pageId
    // `data` is the page instance's own copy (P0-10); glass must receive that
    // same object because its data factory may be evaluated more than once.
    let page: glassEasel.GeneralComponent
    this.nodeOperationLedger?.begin(pageId)
    try {
      page = this.glass.mountPage(path, data, pageId)
    } finally {
      this.nodeOperationLedger?.end(pageId)
    }
    this.reportMissingComponents(path)
    if (styleStart !== undefined) {
      this.pageStyleEntries.set(path, this.backend.styleEntriesSince(styleStart))
    }
    const backendElement = (page as unknown as { getBackendElement?: () => unknown })
      .getBackendElement?.() as LogicBackendElement | undefined
    if (!backendElement) throw new Error(`logic page has no backend element: ${pageId}`)
    const pageTree = new PageTreeManager(pageId, path, backendElement)
    this.pageTrees.set(pageId, pageTree)
    pageTree.components.replace(this.visibleSchemasFor(path))
    this.nodeOperationLedger?.begin(pageId)
    try {
      this.mountCustomTabBarRoot(pageId, path, pageTree)
    } finally {
      this.nodeOperationLedger?.end(pageId)
    }
    let renderTree: RenderNode | null = null
    const usesShadowLogicBackend = this.glass.pageBackend(pageId)
      === (this.backend as unknown as glassEasel.GeneralBackendContext)
    if (!this.nodeOperationLedger && usesShadowLogicBackend) {
      renderTree = this.snapshotRenderTree(pageId)
      if (renderTree) pageTree.recordRenderTree(renderTree)
      const tabBarTree = this.snapshotTabBarTree(pageId)
      if (tabBarTree) pageTree.recordTabBarRenderTree(tabBarTree)
    }
    // With a render bridge, component `ready` waits for the pageframe's mount
    // acknowledgement (`tree.ready`), i.e. the first render. A standalone
    // logic tree has no frame, so it keeps the synchronous path.
    if (!this.afterRender) this.glass.triggerPendingReady(pageId)
    return renderTree
  }

  /** Relation nodes of the service-side page component. */
  relationNodes(pageId: string, relationKey: string): unknown[] {
    return this.glass.relationNodes(pageId, relationKey)
  }

  /** Tear down a page root and its render/relation state. */
  unmountPage(pageId: string): void {
    try {
      this.animatedStyles.releasePage(pageId)
      this.nodeOperationLedger?.drop(pageId)
      this.pageTrees.get(pageId)?.clear()
      this.pageTrees.delete(pageId)
      this.glass.unmountPage(pageId)
      if (this.activePageId === pageId) this.activePageId = undefined
    } finally {
      this.wxsRuntime?.releasePage?.(pageId)
    }
  }

  /** Run component `ready` callbacks deferred until the pageframe rendered. */
  flushPageReady(pageId: string): void {
    this.glass.triggerPendingReady(pageId)
  }

  /** Deliver a page lifetime to the page's service-side components. */
  triggerPageLifetime(pageId: string, phase: 'show' | 'hide' | 'resize', event?: unknown): void {
    this.glass.triggerPageLifetime(pageId, phase, event)
  }

  applyPageData(pageId: string, patch: Record<string, unknown>): void {
    const page = this.glass.getMountedComponentByPageId(pageId)
    if (!page) throw new Error(`logic page is not mounted: ${pageId}`)
    this.nodeOperationLedger?.begin(pageId)
    try {
      page.setData(patch)
      this.glass.resolvePageRelations(pageId)
      this.glass.schedulePendingReady(pageId)
    } finally {
      this.nodeOperationLedger?.end(pageId)
    }
  }

  /** Take and clear the node operations attributed to a page. */
  takeNodeOperations(pageId: string): NodeOperation[] | undefined {
    if (this.nodeOperationLedger) {
      this.nodeOperationLedger.begin(pageId)
      try {
        this.composedBackend.refreshDeferredAttributes()
      } finally {
        this.nodeOperationLedger.end(pageId)
      }
    }
    return this.nodeOperationLedger?.take(pageId)
  }

  /** Runtime-registered stylesheets (shared/page scopes) for the render tree. */
  /** Compiler-assigned style scope of the mounted page. */
  pageScopeName(pageId: string): string | undefined {
    const path = this.pageTrees.get(pageId)?.path
    return path ? this.glass.pageScopeName(path) : undefined
  }

  /** Absolute `usingComponents` paths of the mounted page. */
  pageUsingComponents(pageId: string): Record<string, string> {
    const path = this.pageTrees.get(pageId)?.path
    return path ? this.glass.pageUsingComponents(path) : {}
  }

  pagePathFor(pageId: string): string {
    return this.pageTrees.get(pageId)?.path ?? ''
  }

  /** Shared view id of the mounted page root (O(1), no tree snapshot). */
  pageRootId(pageId: string): string | undefined {
    const root = this.pageTrees.get(pageId)?.root
    return root ? this.ensureViewId(root) : undefined
  }

  /** Shared view id of the mounted custom tabBar root, when the page has one. */
  tabBarRootId(pageId: string): string | undefined {
    const root = this.pageTrees.get(pageId)?.getTabBarRoot()
    return root ? this.ensureViewId(root) : undefined
  }

  /** Backend context selected for one mounted page (Shadow or Composed). */
  pageBackend(pageId: string): glassEasel.GeneralBackendContext | undefined {
    return this.glass.pageBackend(pageId)
  }

  /** Renderer kind resolved for one mounted page (`webview` or `skyline`). */
  pageRenderer(pageId: string): PageRendererKind {
    return this.glass.pageRenderer(pageId)
  }

  /** Resolved Skyline feature flags for one mounted page. */
  skylineOptions(pageId: string): SkylineRendererOptions {
    const pagePath = this.pageTrees.get(pageId)?.path
    return resolveSkylineOptions(this.manifest, pagePath)
  }

  /** Raw (unrewritten) WXSS stylesheets with integer scope IDs for a Skyline page. */
  skylineStyles(pageId: string): SkylineStyleSheetPayload[] {
    const pagePath = this.pageTrees.get(pageId)?.path
    if (!pagePath) return []
    const defaultSheets = this.builtinComponents?.defaultStyles?.({ renderer: 'skyline' }) ?? []
    return this.glass.skylineStylesForPage(
      this.manifest,
      pagePath,
      this.loadStyle,
      this.componentSchemas,
      defaultSheets,
    )
  }

  /** Component paths whose definitions are visible to one page tree. */
  componentPathsForPage(pageId: string): string[] {
    return this.pageTrees.get(pageId)?.components.paths() ?? []
  }

  /** The page-scoped tree manager, for diagnostics and parity tests. */
  pageTree(pageId: string): PageTreeManager | undefined {
    return this.pageTrees.get(pageId)
  }

  private wxsScopeForRenderer(renderer: unknown): string | undefined {
    if (this.wxsThreadScope) return 'thread:service'
    const shadowRoot = (renderer as {
      shadowRoot?: { getHostNode?: () => unknown; _$host?: unknown }
    } | undefined)?.shadowRoot
    const host = shadowRoot?.getHostNode?.() ?? shadowRoot?._$host
    const pageId = this.glass.pageIdFor(host)
    if (!pageId) return undefined
    return wxsPageScopeKey(pageId)
  }

  private visibleSchemasFor(pagePath: string): MiniProgramComponentSchema[] {
    const used = this.glass.usedComponentPaths(pagePath)
    if (this.tabBarPagePaths.has(pagePath) && this.customTabBarPath) {
      used.add(this.customTabBarPath)
    }
    return this.componentSchemas.filter((schema) => used.has(schema.path))
  }

  private mountCustomTabBarRoot(
    pageId: string,
    path: string,
    pageTree: PageTreeManager,
  ): void {
    if (!this.customTabBarPath || !this.tabBarPagePaths.has(path)) return
    // Until every renderer supports two roots the compiler may still inject
    // `<custom-tab-bar />` into the page template. In that case keep using the
    // page-owned instance and avoid creating a duplicate tab root.
    const existing = queryLogicNodes(pageTree.root, 'custom-tab-bar', false, true)
      .some((node) => node.nodeType === 'component')
    if (existing) return
    const root = this.glass.mountTabBar(pageId, this.customTabBarPath)
    if (root) pageTree.setTabBarRoot(root)
  }

  private pageStyles(pageId?: string): Array<{
    path: string
    content: string
    role: LogicStyleSheetRole
  }> {
    const path = pageId ? this.pageTrees.get(pageId)?.path : undefined
    if (path) return this.pageStyleEntries.get(path) ?? []
    return [...this.pageStyleEntries.values()].flat()
  }

  hasAppPageScope(pageId?: string): boolean {
    if (pageId) {
      const entries = this.pageStyles(pageId)
      if (entries.length > 0) return entries.some((entry) => entry.role === 'page-scope')
    }
    return this.backend.hasAppPageScope()
  }

  styleTexts(pageId?: string): string[] {
    return this.pageStyles(pageId)
      .filter((entry) => entry.role !== 'app' && entry.role !== 'builtin')
      .map((entry) => entry.content)
  }

  /** Resolve a mini-program selector to logic-tree component handles. */
  selectComponents(pageId: string, selector: string, all: boolean): unknown[] {
    const pageTree = this.pageTrees.get(pageId)
    const root = pageTree?.root
    if (!root) return []
    const tabBarRoot = pageTree.getTabBarRoot()
    if (selector.trim() === 'custom-tab-bar' && tabBarRoot?.__wxElement) {
      return [this.componentHandle(tabBarRoot.__wxElement)]
    }
    return this.glass.selectComponents(root, selector, all)
      .map((component) => this.componentHandle(component))
  }

  private reportMissingComponents(path: string): void {
    if (this.reportedPages.has(path)) return
    this.reportedPages.add(path)
    const page = this.manifest.pages.find((item) => item.path === path)
    const using = page?.configuration?.effective?.usingComponents
    if (!using || typeof using !== 'object') return
    const known = new Set([
      ...this.manifest.pages.map((item) => item.path),
      ...this.manifest.components.map((item) => item.path),
    ])
    for (const [tag, target] of Object.entries(using as Record<string, unknown>)) {
      if (typeof target !== 'string') continue
      const normalized = target.replace(/^\//, '').replace(/\.js$/, '')
      if (known.has(normalized)) continue
      this.onDiagnostic?.(createRuntimeDiagnostic(
        'warning',
        DIAGNOSTIC_CODES.UNSUPPORTED_COMPONENT,
        `unsupported component: ${tag}`,
        'service',
        path,
        { tag, target },
      ))
    }
  }

  private componentHandle(component: unknown): unknown {
    const target = component as Record<string, unknown>
    // WeChat returns the `export()` result for a component that declared
    // `wx://component-export`; `undefined` falls back to the instance proxy.
    const exported = this.resolveComponentExport(component)
    if (exported !== undefined) return exported
    const element = (target as { getBackendElement?: () => unknown }).getBackendElement?.()
    const select = (selector: string, all: boolean): unknown[] => {
      if (!element) return []
      return this.glass.selectComponents(element as LogicBackendElement, selector, all)
        .map((selected) => this.componentHandle(selected))
    }
    return new Proxy(target, {
      get: (source, property) => {
        if (property === 'selectComponent') {
          return (selector: string) => select(selector, false)[0] ?? null
        }
        if (property === 'selectAllComponents') {
          return (selector: string) => select(selector, true)
        }
        if (property === 'selectOwnerComponent') {
          return () => {
            const parent = this.glass.ownerComponentFor(
              component as glassEasel.GeneralComponent,
            )
            return parent ? this.componentHandle(parent) : null
          }
        }
        const value = Reflect.get(source, property)
        return typeof value === 'function' ? value.bind(source) : value
      },
    })
  }

  /** Run `methods.__export__` contributed by `wx://component-export`. */
  private resolveComponentExport(component: unknown): unknown {
    const path = (component as { is?: unknown }).is
    if (typeof path !== 'string') return undefined
    const exporter = this.componentDefinitions?.get(path)?.methods.get('__export__')
    if (typeof exporter !== 'function') return undefined
    const caller = (component as { getMethodCaller?: () => unknown }).getMethodCaller?.()
      ?? component
    try {
      return exporter.call(caller)
    } catch {
      return undefined
    }
  }

  getMountedComponent(path: string): unknown {
    return this.glass.getMountedComponent(path)
  }

  getMountedComponentByPageId(pageId: string): unknown {
    return this.glass.getMountedComponentByPageId(pageId)
  }

  getMountedComponentByComponentId(componentId: string): unknown {
    return this.glass.getMountedComponentByComponentId(componentId)
  }

  getComponentSnapshot(): unknown[] {
    return this.glass.getComponentSnapshot()
  }

  getComponentCount(): number {
    return this.glass.getComponentCount()
  }

  whenRendered(): Promise<void> {
    return this.glass.whenRendered()
  }

  inspectTree(): unknown {
    return this.glass.inspectTree()
  }

  registerStyles(
    manifest: Manifest,
    loadStyle?: (path: string) => string,
    schemas?: MiniProgramComponentSchema[],
    options?: { pagePath?: string },
  ): void {
    this.glass.registerStyles(manifest, loadStyle, schemas, options)
  }

  registerPageArtifact(page: PageArtifact): void {
    this.glass.registerPageArtifact(page)
  }

  /** Snapshot the logic tree in the host-neutral render-tree protocol. */
  /** Resolve a render view id back to its logic node. */
  findNodeByViewId(viewId: string): LogicBackendElement | undefined {
    return this.backend.findByViewId(viewId)
      ?? (this.composedBackend.findByViewId(viewId) as unknown as LogicBackendElement | undefined)
  }

  /**
   * Render-facing identity.
   *
   * Element ids stay render-local (R2): the service only ever hands out the
   * shared id of a component or the page root. Element queries/animations are
   * addressed by a component scope + selector, never by a cross-thread node id.
   */
  renderIdentity(node: LogicBackendElement): string {
    return this.ensureViewId(node)
  }

  /** Ensure a logic node has a stable render view id. */
  ensureViewId(node: LogicBackendElement): string {
    if (node instanceof ComposedLogicBackendElement) {
      return this.composedBackend.ensureViewId(node)
    }
    return this.backend.ensureViewId(node)
  }

  /** Page id for a glass element, with a fallback while a page is mounting. */
  pageIdFor(element: unknown): string | undefined {
    const pageId = this.glass.pageIdFor(element)
    if (pageId) return pageId
    return this.activePageId ?? [...this.pageTrees.keys()][0]
  }

  /**
   * Snapshot component data keyed by component host view id. Page data stays
   * on the separate page-data path; this map supplies the initial render
   * instances and per-instance data hints without a render-to-service round trip.
   */
  snapshotComponentData(pageId: string): Record<string, Record<string, unknown>> {
    const pageTree = this.pageTrees.get(pageId)
    if (!pageTree) return {}
    const result: Record<string, Record<string, unknown>> = {}
    const visit = (node: LogicBackendElement, skipSelf = false): void => {
      if (node.nodeType === 'component') {
        if (!skipSelf && node.__wxElement) {
          const element = node.__wxElement as unknown as {
            asGeneralComponent?: () => Record<string, unknown>
          }
          const component = element.asGeneralComponent?.() ?? element as unknown as Record<string, unknown>
          const data = component.data
          if (data && typeof data === 'object') {
            result[this.ensureViewId(node)] = data as Record<string, unknown>
          }
        }
        if (node.shadowRoot) for (const child of node.shadowRoot.children) visit(child)
      }
      for (const child of node.children) visit(child)
    }
    visit(pageTree.root, true)
    const tabBarRoot = pageTree.getTabBarRoot()
    if (tabBarRoot) visit(tabBarRoot)
    return result
  }

  /**
   * Record the component data already sent to the render tree, so the next
   * update only carries components whose data changed.
   */
  seedComponentData(pageId: string): void {
    this.pageTrees.get(pageId)?.seedComponentData(this.snapshotComponentData(pageId))
  }

  /**
   * Component-scoped data patch.
   *
   * WeChat ships `setData` as a per-component patch; sending the whole component
   * data map on every structural diff would make each keystroke cross the
   * bridge with every component's data.
   */
  updateComponentData(pageId: string): Record<string, Record<string, unknown>> {
    const pageTree = this.pageTrees.get(pageId)
    return pageTree ? pageTree.updateComponentData(this.snapshotComponentData(pageId)) : {}
  }

  snapshotRenderTree(pageId: string): RenderNode | null {
    const pageTree = this.pageTrees.get(pageId)
    if (!pageTree) throw new Error(`logic page is not mounted: ${pageId}`)
    if (
      this.glass.pageBackend(pageId)
      !== (this.backend as unknown as glassEasel.GeneralBackendContext)
    ) {
      return null
    }
    return this.backend.snapshotRenderTree(pageId, pageTree.root)
  }

  /** Initial snapshot of the independent custom tabBar root. */
  snapshotTabBarTree(pageId: string): RenderNode | null {
    const pageTree = this.pageTrees.get(pageId)
    if (!pageTree) throw new Error(`logic page is not mounted: ${pageId}`)
    const root = pageTree.getTabBarRoot()
    if (!root) return null
    return this.backend.snapshotRenderTree(pageId, root, {
      rootKey: 'tabBar',
      rootMode: 'component',
    })
  }

  /** The custom tabBar component path, when this page owns a tab root. */
  tabBarPagePath(pageId: string): string | undefined {
    const pageTree = this.pageTrees.get(pageId)
    return pageTree?.getTabBarRoot() ? this.customTabBarPath : undefined
  }

  /** Diff the current render-node tree against the previous one. */
  updateRenderTree(pageId: string): { snapshot: RenderNode; patches: RenderPatch[] } {
    const pageTree = this.pageTrees.get(pageId)
    if (!pageTree) throw new Error(`logic page is not mounted: ${pageId}`)
    const snapshot = this.snapshotRenderTree(pageId)
    if (!snapshot) throw new Error(`logic page is not mounted: ${pageId}`)
    const previous = pageTree.advanceRenderTree(snapshot)
    return { snapshot, patches: previous ? diffRenderTree(previous, snapshot) : [] }
  }

  /** Diff the independent tabBar root against its previous snapshot. */
  updateTabBarTree(pageId: string): { snapshot: RenderNode | null; patches: RenderPatch[] } {
    const pageTree = this.pageTrees.get(pageId)
    if (!pageTree) throw new Error(`logic page is not mounted: ${pageId}`)
    const snapshot = this.snapshotTabBarTree(pageId)
    if (!snapshot) return { snapshot: null, patches: [] }
    const previous = pageTree.advanceTabBarRenderTree(snapshot)
    return { snapshot, patches: previous ? diffRenderTree(previous, snapshot) : [] }
  }

  /**
   * Query the recorded logic tree. Geometry is zero here (the view layer owns
   * layout); dataset and node identity stay typed and service-side.
   */
  createIntersectionObserverFor(
    component: unknown,
    options: Record<string, unknown> = {},
  ): Record<string, unknown> {
    const firstPageTree = this.pageTrees.values().next().value as PageTreeManager | undefined
    const root = findLogicNodeByElement(component)
      ?? firstPageTree?.root
      ?? this.backend.getRootNode()
    const pageId = this.activePageId ?? firstPageTree?.pageId ?? ''
    this.intersectionObserverCounter += 1
    const observerId = `logic-observer-${this.intersectionObserverCounter}`
    const callbacks = new Map<string, (entry: Record<string, unknown>) => void>()
    const selectorByViewId = new Map<string, string>()
    const thresholds = Array.isArray(options.thresholds)
      ? options.thresholds.map((value) => Number(value)).filter((value) => Number.isFinite(value))
      : [0]
    const observeAll = options.observeAll === true
    let relativeTo: { type: 'viewport' | 'selector'; selector?: string; margins?: Record<string, number> } = {
      type: 'viewport',
    }
    const sendObserve = (): void => {
      const viewIds: string[] = []
      const rootIds = new Map<string, string>()
      for (const [selector] of callbacks) {
        for (const node of queryLogicNodes(root, selector, observeAll)) {
          const viewId = this.renderIdentity(node)
          viewIds.push(viewId)
          rootIds.set(viewId, selector)
        }
      }
      for (const [viewId, selector] of rootIds) {
        selectorByViewId.set(viewId, selector)
      }
      if (viewIds.length === 0) return
      let rootViewId: string | undefined
      if (relativeTo.type === 'selector' && relativeTo.selector) {
        const [relative] = queryLogicNodes(root, relativeTo.selector, false)
        if (relative) rootViewId = this.renderIdentity(relative)
      }
      this.viewIntersection?.observe({
        observerId,
        pageId,
        viewIds,
        ...(rootViewId ? { rootViewId } : {}),
        thresholds,
        ...(relativeTo.margins ? { rootMargin: relativeTo.margins } : {}),
      })
    }
    const tree = this
    const handle: Record<string, unknown> = {
      relativeTo(selector: string, margins?: Record<string, number>) {
        relativeTo = { type: 'selector', selector: String(selector), margins }
        return handle
      },
      relativeToViewport(margins?: Record<string, number>) {
        relativeTo = { type: 'viewport', margins }
        return handle
      },
      observe(selector: string, callback: (entry: Record<string, unknown>) => void) {
        if (typeof selector !== 'string' || typeof callback !== 'function') return handle
        callbacks.set(selector, callback)
        sendObserve()
        return handle
      },
      unobserve(selector: string) {
        callbacks.delete(selector)
        tree.viewIntersection?.unobserve(observerId, pageId)
        return handle
      },
      disconnect() {
        callbacks.clear()
        tree.intersectionObservers.delete(observerId)
        tree.viewIntersection?.unobserve(observerId, pageId)
        return undefined
      },
    }
    this.intersectionObservers.set(observerId, { callbacks, selectorByViewId, pageId })
    return handle
  }

  handleViewIntersection(
    observerId: string,
    entries: ViewIntersectionEntry[],
  ): void {
    const registration = this.intersectionObservers.get(observerId)
    if (!registration) return
    for (const entry of entries) {
      const selector = registration.selectorByViewId.get(entry.viewId)
      if (!selector) continue
      const callback = registration.callbacks.get(selector)
      if (!callback) continue
      const node = this.findNodeByViewId(entry.viewId)
      const dataset: Record<string, unknown> = {}
      if (node) for (const [key, value] of node.dataset) dataset[key] = value
      callback({
        ...entry,
        id: node?.id ?? '',
        dataset,
      })
    }
  }

  getActiveTouches(): { touches?: unknown[]; changedTouches?: unknown[] } {
    return { touches: this.activeTouches, changedTouches: this.activeChangedTouches }
  }

  /** Page-level `this.createSelectorQuery()`; resolved by the glass page. */
  pageSelectorQuery(pageId: string): Record<string, unknown> {
    return this.createSelectorQueryFor(this.glass.getMountedComponentByPageId(pageId))
  }

  /** Page-level `this.createIntersectionObserver()`. */
  pageIntersectionObserver(
    pageId: string,
    options?: Record<string, unknown>,
  ): Record<string, unknown> {
    return this.createIntersectionObserverFor(
      this.glass.getMountedComponentByPageId(pageId),
      options ?? {},
    )
  }

  /** Page-level `this.animate(selector, keyframes, duration, options)`. */
  pageAnimate(
    pageId: string,
    selector: string,
    keyframes: unknown,
    duration: unknown,
    options?: unknown,
  ): boolean {
    return this.animateFor(this.glass.getMountedComponentByPageId(pageId), selector, keyframes, duration, options)
  }

  /** Page-level `this.clearAnimate(selector)`. */
  pageClearAnimate(
    pageId: string,
    selector: string,
    options?: unknown,
    callback?: unknown,
  ): boolean {
    return this.clearAnimateFor(
      this.glass.getMountedComponentByPageId(pageId),
      selector,
      options,
      callback,
    )
  }

  /** Page-level `this.applyAnimatedStyle(selector, updater, options, callback)`. */
  pageApplyAnimatedStyle(
    pageId: string,
    selector: string,
    updater: () => unknown,
    options?: Record<string, unknown>,
    callback?: () => void,
  ): boolean {
    return this.applyAnimatedStyleFor(
      this.glass.getMountedComponentByPageId(pageId),
      selector,
      updater,
      options,
      callback,
    )
  }

  /** Page-level `this.clearAnimatedStyle(selector, properties, callback)`. */
  pageClearAnimatedStyle(
    pageId: string,
    selector: string,
    properties?: string[],
    callback?: () => void,
  ): boolean {
    return this.clearAnimatedStyleFor(
      this.glass.getMountedComponentByPageId(pageId),
      selector,
      properties,
      callback,
    )
  }

  applyAnimatedStyleFor(
    component: unknown,
    selector: string,
    updater: () => unknown,
    _options?: Record<string, unknown>,
    callback?: () => void,
  ): boolean {
    const pageId = this.pageIdFor(component)
    if (!pageId || !component) return false
    return this.animatedStyles.apply({
      pageId,
      component: component as glassEasel.GeneralComponent,
      selector,
      updater,
      onUpdate: (id) => this.onDataChange?.(id),
      beginPageUpdate: (id) => this.nodeOperationLedger?.begin(id),
      endPageUpdate: (id) => this.nodeOperationLedger?.end(id),
      callback,
    })
  }

  clearAnimatedStyleFor(
    component: unknown,
    selector: string,
    properties?: string[],
    callback?: () => void,
  ): boolean {
    const pageId = this.pageIdFor(component)
    if (!pageId || !component) return false
    return this.animatedStyles.clear({
      pageId,
      component: component as glassEasel.GeneralComponent,
      selector,
      properties,
      onUpdate: (id) => this.onDataChange?.(id),
      beginPageUpdate: (id) => this.nodeOperationLedger?.begin(id),
      endPageUpdate: (id) => this.nodeOperationLedger?.end(id),
      callback,
    })
  }

  createSelectorQueryFor(component: unknown): Record<string, unknown> {
    const firstPageTree = this.pageTrees.values().next().value as PageTreeManager | undefined
    const node = findLogicNodeByElement(component)
      ?? firstPageTree?.root
      ?? this.backend.getRootNode()
    const pageId = this.pageIdFor(component)
    return createLogicSelectorQuery(
      { ensureViewId: (target) => this.ensureViewId(target) },
      node,
      this.measureView,
      this.queryView
        ? (request) => this.queryView!({ ...request, ...(pageId ? { pageId } : {}) })
        : undefined,
      this.resolveSelectorNode,
      pageId,
    )
  }

  /**
   * `this.animate(selector, keyframes, duration, options|callback)`.
   *
   * The logic tree resolves both the target and the optional scroll source;
   * playback and scroll-to-time mapping belong to the render thread.
   */
  animateFor(
    component: unknown,
    selector: string,
    keyframes: unknown,
    duration: unknown,
    options?: unknown,
  ): boolean {
    if (typeof selector !== 'string' || selector.length === 0) return false
    const callback = typeof options === 'function' ? options as () => void : undefined
    const settings = options && typeof options === 'object'
      ? options as Record<string, unknown>
      : {}
    const frames = normalizeAnimationFrames(keyframes)
    if (frames.length === 0) return false
    const pageId = this.animationPageId(component)
    const target = this.animationTarget(component, selector)
    if (!pageId || !target) {
      this.onDiagnostic?.(createRuntimeDiagnostic(
        'warning',
        DIAGNOSTIC_CODES.ANIMATION_TARGET_MISSING,
        `this.animate found no node for selector ${selector}`,
        'service',
        pageId ?? '',
        { selector },
      ))
      return false
    }
    const requested = Number(duration)
    const timing = animationTimingOptions(
      Number.isFinite(requested) ? requested : 400,
      settings,
    )
    let scroll: RenderAnimationRequest['scroll']
    if (typeof settings.scrollSource === 'string' && settings.scrollSource) {
      const source = this.animationTarget(component, settings.scrollSource)
      const startOffset = Number(settings.startScrollOffset)
      const endOffset = Number(settings.endScrollOffset)
      const timeRange = Number(settings.timeRange)
      scroll = {
        sourceViewId: source ? this.renderIdentity(source) : '',
        sourceSelector: settings.scrollSource,
        sourceScopeId: this.animationScopeId(component),
        startOffset: Number.isFinite(startOffset) ? startOffset : 0,
        endOffset: Number.isFinite(endOffset) ? endOffset : 0,
        ...(Number.isFinite(timeRange) && timeRange > 0 ? { timeRange } : {}),
      }
    }
    this.viewAnimation?.play({
      pageId,
      viewIds: [this.renderIdentity(target)],
      keyframes: frames as Array<Record<string, unknown>>,
      ...timing,
      ...(scroll ? { scroll } : {}),
      // Fallback for targets inside an evaluated shadow tree: the id above is
      // logic-only there, so the render tree resolves the selector in scope.
      selector,
      scopeId: this.animationScopeId(component),
    })
    if (callback && !scroll) {
      const iterations = timing.iterations ?? 1
      const total = timing.duration * iterations + (timing.delay ?? 0)
      setTimeout(() => callback(), Math.max(total, 0))
    }
    return true
  }

  /** `this.clearAnimate(selector[, options][, callback])`. */
  clearAnimateFor(
    component: unknown,
    selector: string,
    options?: unknown,
    callback?: unknown,
  ): boolean {
    if (typeof selector !== 'string' || selector.length === 0) return false
    const settings = typeof options === 'function' ? undefined : options
    const done = typeof options === 'function' ? options : callback
    if (typeof done === 'function') setTimeout(() => done(), 0)
    const pageId = this.animationPageId(component)
    const target = this.animationTarget(component, selector)
    if (!pageId || !target) return false
    const properties = Object.entries(settings && typeof settings === 'object'
      ? settings as Record<string, unknown>
      : {})
      .filter(([, enabled]) => enabled === true)
      .map(([name]) => name)
    this.viewAnimation?.clear({
      pageId,
      viewIds: [this.renderIdentity(target)],
      ...(properties.length > 0 ? { properties } : {}),
      selector,
      scopeId: this.animationScopeId(component),
    })
    return true
  }

  private animationScopeId(component: unknown): string {
    const firstPageTree = this.pageTrees.values().next().value as PageTreeManager | undefined
    const scope = findLogicNodeByElement(component)
      ?? firstPageTree?.root
      ?? this.backend.getRootNode()
    return this.ensureViewId(scope)
  }

  private animationTarget(component: unknown, selector: string): LogicBackendElement | undefined {
    const firstPageTree = this.pageTrees.values().next().value as PageTreeManager | undefined
    const root = findLogicNodeByElement(component)
      ?? firstPageTree?.root
      ?? this.backend.getRootNode()
    const [target] = queryLogicNodes(root, selector, false)
    return target as LogicBackendElement | undefined
  }

  private animationPageId(component: unknown): string | undefined {
    const firstPageTree = this.pageTrees.values().next().value as PageTreeManager | undefined
    return this.glass.pageIdFor(component)
      ?? this.activePageId
      ?? firstPageTree?.pageId
  }

  query(pageId: string, selector: string, all: boolean): QueryNodeSnapshot[] {
    const root = this.pageTrees.get(pageId)?.root ?? this.backend.getRootNode()
    const viewIds = { ensureViewId: (target: LogicBackendElement) => this.ensureViewId(target) }
    return queryLogicNodes(root, selector, all)
      .map((node) => snapshotLogicNode(viewIds, node))
  }

  /** Dispatch a projected DOM event through the glass-easel logic tree. */
  dispatchViewEvent(
    payload: ViewEventPayload,
    onListenerReturn?: (result: unknown) => void,
  ): boolean {
    if (payload.touches || payload.changedTouches) {
      this.activeTouches = payload.touches
      this.activeChangedTouches = payload.changedTouches
    }
    const node = this.findNodeByViewId(payload.viewId)
    const element = node?.__wxElement
    if (!element) return false
    const targetElement = payload.targetId
      ? this.findNodeByViewId(payload.targetId)?.__wxElement
      : undefined
    const dispatchElement = targetElement
      && typeof (targetElement as { triggerEvent?: unknown }).triggerEvent === 'function'
      ? targetElement
      : element
    // Layout geometry is measured by the render thread; mirror it onto the
    // logic element so `event.currentTarget.offsetLeft` works synchronously.
    // Hosts that only measure the event target fall back to that measurement.
    const currentGeometry = payload.currentTarget ?? payload.target
    if (currentGeometry) applyEventGeometry(element, currentGeometry)
    if (payload.target) applyEventGeometry(targetElement ?? dispatchElement, payload.target)
    // Hosts normalize built-in event detail (switch/checkbox-group/slider/...);
    // the service must not re-derive it from host-native event fields.
    let detail: unknown = payload.detail ?? {}
    if (payload.name.startsWith('touch')) {
      detail = {
        ...(payload.detail && typeof payload.detail === 'object' ? payload.detail as object : {}),
        touches: payload.touches ?? [],
        changedTouches: payload.changedTouches ?? [],
      }
    }
    if (payload.name.startsWith('touch')) {
      const event = {
        type: payload.name,
        detail,
        touches: payload.touches ?? [],
        changedTouches: payload.changedTouches ?? [],
      }
      const methodName = payload.name === 'touchstart'
        ? 'touchStart'
        : payload.name === 'touchmove'
          ? 'touchMove'
          : payload.name === 'touchend'
            ? 'touchEnd'
            : payload.name === 'touchcancel' ? 'touchCancel' : payload.name
      let current: unknown = dispatchElement
      while (current) {
        const component = (current as { asGeneralComponent?: () => unknown }).asGeneralComponent?.()
        const target = component as Record<string, unknown> | undefined
        const handler = target?.[methodName] ?? target?.[payload.name]
        if (typeof handler === 'function') {
          ;(handler as (event: unknown) => void).call(target, event)
          this.activeTouches = undefined
          this.activeChangedTouches = undefined
          return true
        }
        const ownerShadow = (current as {
          ownerShadowRoot?: { _$host?: unknown }
        }).ownerShadowRoot
        current = (current as { parentNode?: unknown }).parentNode
          ?? ownerShadow?._$host
      }
    }
    const eventPageId = payload.pageId ?? this.pageIdFor(element)
    if (eventPageId) this.nodeOperationLedger?.begin(eventPageId)
    try {
      // WXML/WXS handlers read `event.touches` directly (not `detail.touches`),
      // so touch payloads ride along as extra event fields.
      const extraFields = {
        ...(payload.name.startsWith('touch')
          ? {
              touches: payload.touches ?? [],
              changedTouches: payload.changedTouches ?? [],
            }
          : {}),
        ...(payload.wxsHandled ? { [TINY_ENGINE_NAMING.wxsHandledField]: true } : {}),
      }
      let listenerReturn: unknown
      const handleListenerReturn = (result: unknown): void => {
        listenerReturn = result
      }
      glassEasel.Event.triggerEvent(dispatchElement as never, payload.name, detail, {
        bubbles: true,
        composed: true,
        ...(extraFields ? { extraFields } : {}),
        handleListenerReturn,
      })
      if (
        this.builtinComponents?.onViewEvent
        && (node as unknown) instanceof ComposedLogicBackendElement
      ) {
        const composedNode = node as unknown as ComposedLogicBackendElement
        this.builtinComponents.onViewEvent({
          name: payload.name,
          tagName: composedNode.tagName,
          attributes: composedNode.attributes,
          element,
          detail,
          listenerReturn,
        })
      }
      onListenerReturn?.(listenerReturn)
    } finally {
      this.activeTouches = undefined
      this.activeChangedTouches = undefined
      if (eventPageId) {
        this.nodeOperationLedger?.end(eventPageId)
        if (this.nodeOperationLedger?.hasPending(eventPageId)) {
          this.onDataChange?.(eventPageId)
        }
      }
    }
    return true
  }
}

/**
 * WeChat hands handlers a node proxy with `offsetLeft/offsetTop/offsetWidth/
 * offsetHeight`. glass-easel hands them its element, so the measured values are
 * written onto it right before dispatch.
 */
function applyEventGeometry(element: unknown, geometry: RenderEventGeometry): void {
  const target = element as Record<string, unknown>
  target.offsetLeft = geometry.offsetLeft
  target.offsetTop = geometry.offsetTop
  target.offsetWidth = geometry.offsetWidth
  target.offsetHeight = geometry.offsetHeight
}
