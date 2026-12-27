/**
 * Debugger session client.
 *
 * This is app-level policy: how much history the panel keeps, how a runtime
 * state snapshot becomes the panel's view model, and when a launch counts as
 * inspectable. It drives the platform glue through `@tiny-devkit/web-sdk`; the
 * iframe/message-port/HostCore layer itself lives in `@tiny-devkit/host-web`.
 */
import type { RuntimeDiagnostic, RuntimePageState, RuntimeTabBarState } from '@tiny-devkit/runtime'
import type { InspectNode } from '@tiny-devkit/runtime'
import type { StorageValues, SystemInfo } from '@tiny-devkit/api'
import {
  mountTinyProgram,
  type TinyProgram,
  type TinyWebMenuButtonRect,
} from '@tiny-devkit/web-sdk'
import { createDevtoolApiHost } from './host-api'
import { projectComponentTree } from './componentTree'
import { pollHostPicker, showHostPicker, updateHostPicker } from './hostPicker'
import { launchExitState } from './pageStackState'

export type DevtoolRuntimeStatus = 'idle' | 'connecting' | 'running' | 'terminated' | 'error'

export type DevtoolLifecycleEvent = {
  sequence: number
  phase: string
  pageId: string
  path: string
  visible: boolean
  timestamp: number
  extra?: Record<string, unknown>
}

export type DevtoolNavigationState = {
  title?: string
  backgroundColor?: string
  textStyle?: 'white' | 'black'
  loading?: boolean
  /** `wx.setTopBarText` override for the chrome title. */
  topBarText?: string
  /** `wx.setBackgroundColor` for the screen behind the page. */
  pageBackground?: string
  /** `wx.setBackgroundTextStyle`: pull-down spinner colour. */
  backgroundTextStyle?: 'dark' | 'light'
  /** `wx.enableAlertBeforeUnload`: toolbar back asks first. */
  alertBeforeUnload?: string
  /** `wx.setWindowSize`: simulated screen size override. */
  windowSize?: { width: number; height: number }
  /** `wx.hideHomeButton`: hide the chrome's home affordance. */
  homeHidden?: boolean
}

export type DevtoolRuntimeState = {
  status: DevtoolRuntimeStatus
  currentPage?: string
  pageStack: string[]
  /** Every page in the stack with its own render frame and visibility. */
  pages: RuntimePageState[]
  /** Ordered page lifecycle timeline (onLoad/onShow/onReady/onHide/onUnload/...). */
  lifecycle: DevtoolLifecycleEvent[]
  /** Runtime overrides from `wx.setNavigationBar*` on the active page. */
  navigation?: DevtoolNavigationState
  /** Host-rendered pull-down refresh indicator is visible. */
  refreshing?: boolean
  /** `wx.hideShareMenu` / `wx.showShareMenu` state for the chrome menu. */
  shareMenuVisible?: boolean
  /** Native tab bar state for the active tab page, when the app declares one. */
  tabBar?: RuntimeTabBarState
  diagnostics: RuntimeDiagnostic[]
  /** Component-level projection of the active page's render tree. */
  tree?: InspectNode | null
  error?: string
}

export type DevtoolPageStateSnapshot = {
  pageId: string
  path: string
  query: Record<string, string>
  data: Record<string, unknown>
  savedExitState: unknown
  exitState?: unknown
}

export type DevtoolRuntimeOptions = {
  appId?: string
  /** Artifact directory URL (the directory containing manifest.json). */
  generatedBase: string
  initialPath: string
  systemInfo?: Partial<SystemInfo>
  menuButton?: TinyWebMenuButtonRect
  storage?: StorageValues
  container?: HTMLElement
  diagnosticLimit?: number
  lifecycleLimit?: number
  /** Maximum pages per mini program. Defaults to 10. */
  maxPageStack?: number
  /** Exit state loaded before the launch page's onLoad. */
  initialExitState?: unknown
  /**
   * App-level host capabilities requested by render built-ins. Returning
   * `undefined` leaves the request to the debugger's own handlers.
   */
  onHostRequest?: (
    method: string,
    payload: unknown,
    context: { pageId?: string },
  ) => Promise<unknown> | undefined
}

export type DevtoolRuntimeListener = (state: DevtoolRuntimeState) => void

/**
 * One mini program as the debugger sees it. React and Redux only talk to this
 * client; it drives the host and projects its events into debugger state.
 */
export class DevtoolRuntimeClient {
  private readonly options: DevtoolRuntimeOptions
  private readonly listeners = new Set<DevtoolRuntimeListener>()
  private readonly navigationOverrides = new Map<string, DevtoolNavigationState>()
  private refreshTimer: ReturnType<typeof setTimeout> | undefined
  private program: TinyProgram | null = null
  private container: HTMLElement | null = null
  private ownsContainer = false
  private launchPath: string
  private launchExitState: unknown
  private state: DevtoolRuntimeState = {
    status: 'idle',
    pageStack: [],
    pages: [],
    lifecycle: [],
    diagnostics: [],
  }

  constructor(options: DevtoolRuntimeOptions) {
    this.options = options
    this.launchPath = options.initialPath
    this.launchExitState = options.initialExitState
  }

  getState(): DevtoolRuntimeState {
    return this.state
  }

  subscribe(listener: DevtoolRuntimeListener): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async launch(): Promise<void> {
    if (this.state.status === 'running' || this.state.status === 'connecting') return
    this.navigationOverrides.clear()
    if (this.refreshTimer !== undefined) clearTimeout(this.refreshTimer)
    this.refreshTimer = undefined
    this.update({
      status: 'connecting',
      currentPage: undefined,
      pageStack: [],
      pages: [],
      lifecycle: [],
      navigation: undefined,
      refreshing: false,
      shareMenuVisible: true,
      tabBar: undefined,
      diagnostics: [],
      tree: undefined,
      error: undefined,
    })
    const container = this.options.container ?? document.createElement('div')
    if (!this.options.container) {
      container.className = 'tiny-devtool-runtime'
      container.style.width = '100%'
      container.style.height = '100%'
      document.body.appendChild(container)
      this.ownsContainer = true
    }
    this.container = container
    const facts = (this.options.systemInfo ?? {}) as Partial<SystemInfo> & {
      version?: string
      host?: string
      enableDebug?: boolean
      theme?: 'light' | 'dark'
    }
    const systemFacts = { ...facts } as Partial<SystemInfo> & Record<string, unknown>
    // Keep window geometry live: the SDK reads the container box on every
    // synchronous host call instead of freezing the launch-time height.
    delete systemFacts.windowWidth
    delete systemFacts.windowHeight
    const safeArea = facts.safeArea
    const safeAreaInset = safeArea
      && facts.screenWidth !== undefined
      && facts.screenHeight !== undefined
      ? {
          top: safeArea.top,
          right: facts.screenWidth - safeArea.right,
          bottom: facts.screenHeight - safeArea.bottom,
          left: safeArea.left,
        }
      : undefined
    const appBaseInfo = {
      version: facts.version ?? '8.0.0',
      host: facts.host ?? 'WeChat',
      enableDebug: facts.enableDebug ?? false,
      theme: facts.theme === 'dark' ? 'dark' as const : 'light' as const,
    }
    const apiOverrides = createDevtoolApiHost({
      onNavigation: (action, params) => this.applyNavigation(action, params),
      onShareMenu: (visible) => this.update({ shareMenuVisible: visible }),
    })
    try {
      this.program = await mountTinyProgram({
        container,
        source: this.options.generatedBase,
        appId: this.options.appId ?? 'devtool',
        initialPath: this.launchPath,
        ...(this.launchExitState !== undefined
          ? { initialExitState: this.launchExitState }
          : {}),
        ...(this.options.maxPageStack !== undefined
          ? { maxPageStack: this.options.maxPageStack }
          : {}),
        storage: this.options.storage ?? {},
        device: {
          systemInfo: systemFacts,
          appBaseInfo,
          ...(safeAreaInset ? { safeAreaInset } : {}),
          ...(this.options.menuButton ? { menuButton: this.options.menuButton } : {}),
        },
        api: {
          handlers: apiOverrides.apiHandlers,
          syncHandlers: apiOverrides.syncApiHandlers,
        },
        onState: (state) => {
          if (state && typeof state === 'object') this.record(state as RuntimeDiagnostic)
        },
        onDiagnostic: (diagnostic) => this.record(diagnostic),
        onHostRequest: (method, payload, context) => {
          const appResult = this.options.onHostRequest?.(method, payload, context)
          if (appResult !== undefined) return appResult
          if (method === 'showPicker') {
            return showHostPicker(payload as Parameters<typeof showHostPicker>[0], this.container)
          }
          if (method === 'updatePicker') {
            updateHostPicker(payload as Parameters<typeof updateHostPicker>[0])
            return Promise.resolve({ status: 'ok' })
          }
          if (method === 'pollPicker') {
            const sessionId = (payload as { sessionId?: string } | null)?.sessionId ?? ''
            return Promise.resolve(pollHostPicker(sessionId))
          }
          return Promise.reject(new Error(`unsupported host request: ${method}`))
        },
      })
      // The service sends the post-ready tree snapshot asynchronously.
      await new Promise((resolve) => setTimeout(resolve, 300))
      this.update({ status: 'running' })
      await this.inspectTree()
    } catch (error) {
      const failedProgram = this.program
      this.program = null
      if (failedProgram) await failedProgram.destroy().catch(() => undefined)
      const message = error instanceof Error ? error.message : String(error)
      this.update({ status: 'error', error: message })
      throw error
    }
  }

  async terminate(): Promise<void> {
    const program = this.program
    this.program = null
    if (program) await program.destroy().catch(() => undefined)
    if (this.container && this.ownsContainer) {
      this.container.remove()
      this.container = null
      this.ownsContainer = false
    }
    this.update({
      status: 'terminated',
      currentPage: undefined,
      pageStack: [],
      pages: [],
      tabBar: undefined,
      tree: undefined,
    })
  }

  async reload(initialPath?: string, initialExitState?: unknown): Promise<void> {
    if (initialPath) this.launchPath = initialPath
    this.launchExitState = initialExitState
    await this.terminate()
    this.update({ status: 'idle' })
    await this.launch()
  }

  async navigate(url: string): Promise<string | undefined> {
    const pageId = await this.requireProgram().navigateTo(url)
    await this.inspectTree(pageId)
    return pageId
  }

  /** Capture page data and saved exit state before a debugger reload. */
  async snapshotPageState(): Promise<DevtoolPageStateSnapshot[]> {
    const snapshots = await this.requireProgram().snapshotPageState()
    return snapshots as DevtoolPageStateSnapshot[]
  }

  /** Apply a page snapshot after its page has been recreated. */
  async restorePageState(snapshot: DevtoolPageStateSnapshot): Promise<void> {
    await this.requireProgram().restorePageState({
      ...snapshot,
      exitState: launchExitState(snapshot) ?? null,
    })
  }

  async back(delta = 1): Promise<void> {
    const pageId = await this.requireProgram().navigateBack(delta)
    await this.inspectTree(pageId)
  }

  /** Tap a native tab bar item; cached tab pages are shown without remounting. */
  async tapTab(index: number): Promise<void> {
    const item = this.state.tabBar?.items[index]
    if (!item) throw new Error(`tabBar item ${index} is not available`)
    const pageId = await this.requireProgram().switchTab(item.pagePath, index)
    await this.inspectTree(pageId)
  }

  async inspectTree(pageId: string | undefined = this.activePageId ?? this.program?.activePage): Promise<InspectNode | null> {
    // Host inspection is page-scoped: no active page means there is nothing to
    // inspect yet (e.g. before the first page is ready).
    if (!pageId) {
      this.update({ tree: null })
      return null
    }
    const tree = await this.requireProgram().inspectTree(pageId) as InspectNode | null
    // The host reports the live render DOM; the panel only wants the
    // mini-program component levels (see `componentTree.ts`).
    const componentTree = projectComponentTree(tree)
    this.update({ tree: componentTree })
    return componentTree
  }

  async foreground(): Promise<void> {
    await this.requireProgram().setPageVisible(true)
  }

  async background(): Promise<void> {
    await this.requireProgram().setPageVisible(false)
  }

  /** Invoke the active page's `onShareAppMessage` / timeline / favorites hook. */
  async share(type: 'appMessage' | 'timeline' | 'favorites' = 'appMessage'): Promise<unknown> {
    return this.requireProgram().share(type)
  }

  /** Deliver a simulator host capability event to the active page. */
  sendHostEvent(name: string, payload?: unknown, pageId?: string): boolean {
    return this.program?.sendHostEvent(name, payload, pageId ?? this.activePageId) ?? false
  }

  /** Deliver a global `wx.onXXX` event into the service thread. */
  emitGlobalEvent(name: string, payload?: unknown): void {
    this.program?.emitGlobalEvent(name, payload)
  }

  /** Keep the configured system-info API and `onResize` in sync with host chrome. */
  async resize(width: number, height: number): Promise<void> {
    await this.requireProgram().resize(width, height)
  }

  private get activePageId(): string | undefined {
    return this.state.pageStack.at(-1)
  }

  private requireProgram(): TinyProgram {
    if (!this.program || this.state.status !== 'running') {
      throw new Error('runtime is not running')
    }
    return this.program
  }

  /**
   * `wx.setNavigationBar*` is page-scoped. Keep an override per page so going
   * back restores the title/color the page had before it was hidden.
   */
  private applyNavigation(
    action: 'title' | 'color' | 'loading'
      | 'topBarText' | 'background' | 'backgroundTextStyle'
      | 'alertBeforeUnload' | 'disableAlertBeforeUnload' | 'windowSize' | 'hideHomeButton',
    params: Record<string, unknown>,
  ): void {
    const page = this.state.currentPage
    if (!page) return
    const next: DevtoolNavigationState = { ...(this.navigationOverrides.get(page) ?? {}) }
    if (action === 'title' && typeof params.title === 'string') {
      next.title = params.title
    } else if (action === 'color') {
      if (typeof params.backgroundColor === 'string') next.backgroundColor = params.backgroundColor
      const front = String(params.frontColor ?? '').toLowerCase()
      if (front === '#ffffff') next.textStyle = 'white'
      else if (front === '#000000') next.textStyle = 'black'
    } else if (action === 'loading' && typeof params.visible === 'boolean') {
      next.loading = params.visible
    } else if (action === 'topBarText') {
      next.topBarText = String(params.text ?? '')
    } else if (action === 'background') {
      if (typeof params.backgroundColor === 'string') next.pageBackground = params.backgroundColor
    } else if (action === 'backgroundTextStyle') {
      next.backgroundTextStyle = params.textStyle === 'light' ? 'light' : 'dark'
    } else if (action === 'alertBeforeUnload') {
      next.alertBeforeUnload = String(params.message ?? '')
    } else if (action === 'disableAlertBeforeUnload') {
      next.alertBeforeUnload = undefined
    } else if (action === 'windowSize') {
      next.windowSize = { width: Number(params.width), height: Number(params.height) }
    } else if (action === 'hideHomeButton') {
      next.homeHidden = true
    }
    this.navigationOverrides.set(page, next)
    this.update({ navigation: { ...next } })
  }

  private record(diagnostic: RuntimeDiagnostic): void {
    const limit = this.options.diagnosticLimit ?? 500
    const diagnostics = [...this.state.diagnostics, diagnostic].slice(-limit)
    const next: DevtoolRuntimeState = { ...this.state, diagnostics }
    if (diagnostic.code === 'RUNTIME_STATE') {
      const details = diagnostic.details as {
        pageStack?: string[]
        currentPage?: string
        pages?: RuntimePageState[]
        tabBar?: RuntimeTabBarState
      } | undefined
      if (Array.isArray(details?.pageStack)) next.pageStack = [...details.pageStack]
      if (typeof details?.currentPage === 'string') {
        if (details.currentPage !== this.state.currentPage) {
          const override = this.navigationOverrides.get(details.currentPage)
          next.navigation = override ? { ...override } : undefined
        }
        next.currentPage = details.currentPage
      }
      if (Array.isArray(details?.pages)) next.pages = details.pages.map((page) => ({ ...page }))
      if (details?.tabBar) next.tabBar = details.tabBar
    }
    if (diagnostic.code === 'PULL_DOWN_REFRESH_STOPPED') {
      if (this.refreshTimer !== undefined) clearTimeout(this.refreshTimer)
      this.refreshTimer = undefined
      next.refreshing = false
    }
    if (diagnostic.code === 'PAGE_LIFECYCLE') {
      const details = diagnostic.details as {
        pageId?: string
        path?: string
        phase?: string
        sequence?: number
        visible?: boolean
        extra?: Record<string, unknown>
      } | undefined
      if (details?.phase === 'onPullDownRefresh') {
        // `startPullDownRefresh` and the real pull gesture both land here. The
        // host has no stop signal (`stopPullDownRefresh` is replied to inside
        // HostCore), so keep the indicator for a short natural duration.
        next.refreshing = true
        if (this.refreshTimer !== undefined) clearTimeout(this.refreshTimer)
        this.refreshTimer = setTimeout(() => {
          this.refreshTimer = undefined
          this.update({ refreshing: false })
        }, 900)
      }
      if (details?.phase && details.pageId && details.path) {
        const limitLifecycle = this.options.lifecycleLimit ?? 300
        const event: DevtoolLifecycleEvent = {
          sequence: details.sequence ?? this.state.lifecycle.length + 1,
          phase: details.phase,
          pageId: details.pageId,
          path: details.path,
          visible: Boolean(details.visible),
          timestamp: diagnostic.timestamp,
          ...(details.extra ? { extra: details.extra } : {}),
        }
        next.lifecycle = [...this.state.lifecycle, event].slice(-limitLifecycle)
      }
    }
    this.update(next)
  }

  private update(patch: Partial<DevtoolRuntimeState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener(this.state)
  }
}
