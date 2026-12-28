import { BridgeConnection } from '@tiny-devkit/bridge'
import {
  DIAGNOSTIC_CODES,
  type RendererKind,
  type SkylineRendererOptions,
} from '@tiny-devkit/manifest'
import type { WxsModuleTable } from '@tiny-devkit/wxs-runtime'
import { RuntimeTracer } from '../shared/trace'
import {
  CANVAS_CONTROL,
  COMPONENT_CONTROL,
  decodeTsno,
  QUERY_CONTROL,
  RUNTIME_CONTROL,
  TREE_PROTOCOL,
  type ComponentDefinitionPayload,
  type ComponentFlow,
  type CustomEventMessage,
  type EventReturnMessage,
  type RenderAnimationRequest,
  type RenderClearAnimationRequest,
  type RenderEventGeometry,
  type RenderHostAction,
  type RenderIntersectionEntry,
  type ComponentCommandRequest,
  type ComponentCommandResult,
  type RenderIntersectionRequest,
  type NodeOperation,
  type ServicePageMount,
  type SkylineStyleSheetPayload,
  type WxsRenderEffect,
} from '../tree-protocol/protocol'

export type TreeEventPayload = {
  id: string
  /** Render identity of the innermost event target, when it differs from `id`. */
  targetId?: string
  name: string
  pageId?: string
  detail?: unknown
  touches?: unknown[]
  changedTouches?: unknown[]
  /** Opaque render-side token used to correlate a listener return. */
  eventToken?: string
  /** Geometry of the innermost node the host resolved for this event. */
  target?: RenderEventGeometry
  /** Geometry of the node that owns the binding being dispatched. */
  currentTarget?: RenderEventGeometry
}

export type TreeRenderer = {
  /**
   * Mount a page directly from service-owned node operations, without
   * evaluating user page/component templates on the render side.
   */
  mountServicePage: (
    request: ServicePageMount & { nodeOps: NodeOperation[] },
  ) => void
  /** Mount the independent custom-tabBar root from service-owned node ops. */
  mountTabBarPage?: (request: ServicePageMount) => void
  /**
   * Component shell definitions collected from `define` flow messages or
   * incremental patches. Called before mount/node ops so the render tree can
   * register a template-less shell per component path.
   */
  setComponentDefinitions?: (definitions: Record<string, ComponentDefinitionPayload>) => void
  /** Page style scope, installed before mount (`~class` resolves against it). */
  setPageScope?: (scopeName: string) => void
  /**
   * Resolve after the backend reflected every update applied so far for the
   * page. The thread uses it to acknowledge a batch only once the DOM exists
   * (so `setData` completions can measure layout) and to signal the pageframe
   * mount back to the service. Hosts without an asynchronous renderer omit it.
   */
  whenRendered?: (pageId?: string) => Promise<void> | void
  /** Public built-in behavior scheme from the service compatibility config. */
  setBehaviorScheme?: (scheme: string) => void
  setEventSink?: (sink: (event: TreeEventPayload) => void) => void
  setWxsEffectSink?: (sink: (effect: WxsRenderEffect) => void) => void
  setComponentData?: (data: Record<string, Record<string, unknown>>) => void
  /** Apply incremental service-owned tree operations. */
  applyNodeOperations?: (operations: NodeOperation[]) => void
  /** Built-in components ask the host to act (e.g. `<navigator>` routing). */
  setHostActionSink?: (sink: (action: RenderHostAction) => void) => void
  /** Built-in components ask the host for a value (e.g. `<picker>`). */
  setHostRequestSink?: (sink: (method: string, payload: unknown) => Promise<unknown>) => void
  applyStyles?: (styles: string[]) => void
  /** Hot-replace one stylesheet in place without rebuilding DOM or losing state (ADR-0037 Phase 4A). */
  applyHmrStyle?: (update: {
    ownerPath?: string
    outputPath: string
    css: string
    lowPriorityCss?: string
  }) => void
  /** Install Skyline feature flags before mounting a Skyline page. */
  setSkylineOptions?: (options: SkylineRendererOptions) => void
  /** Install raw (unrewritten) WXSS stylesheets with integer scope IDs for Skyline. */
  applySkylineStyles?: (styles: SkylineStyleSheetPayload[]) => void
  setPagePath?: (pagePath: string) => void
  /** Execute a whitelisted command on a component instance (ADR-0023). */
  invokeComponent?: (
    request: ComponentCommandRequest,
  ) => ComponentCommandResult | Promise<ComponentCommandResult>
  measureCanvas?: (selector: string, canvasId: string) => {
    width: number
    height: number
    canvasId: string
    hasCanvas: boolean
  }
  setDiagnosticSink?: (sink: (diagnostic: {
    severity: 'warning' | 'error'
    code: string
    message: string
    details?: unknown
  }) => void) => void
  inspectTree?: () => unknown
  setWxsModules?: (table: WxsModuleTable) => void
  measure?: (ids: string[]) => Record<string, unknown>
  /** Dispatch a service-triggered custom event so WXS handlers can run. */
  dispatchCustomEvent?: (request: CustomEventMessage) => void
  /** Apply an opaque listener return correlated by the render-side token. */
  applyEventReturn?: (request: {
    eventToken: string
    result: unknown
  }) => void
  query?: (selector: string, all: boolean, scopeId?: string) => unknown[]
  observeIntersection?: (
    request: RenderIntersectionRequest,
    emit: (entries: RenderIntersectionEntry[]) => void,
  ) => (() => void) | undefined
  /** `this.animate`: play normalized keyframes on the resolved render nodes. */
  playAnimation?: (request: RenderAnimationRequest) => void
  /** `this.clearAnimate`: cancel playback and drop the animated properties. */
  clearAnimation?: (request: RenderClearAnimationRequest) => void
  dispose?: () => void
}

export type TreeThreadOptions = {
  /** Created by the host entry; the render thread never builds its own. */
  connection: BridgeConnection
  renderer: TreeRenderer
  initialPageId?: string
  /** Optional monotonic microsecond clock for Perfetto tracing (ADR-0037 Phase 1). */
  nowUs?: () => number
}

export type TreeThreadRuntime = {
  connection: BridgeConnection
}

/** Render-side thread for the WeChat-style split-tree protocol. */
export function bootTreeThread(options: TreeThreadOptions): TreeThreadRuntime {
  const connection = options.connection
  const tracer = new RuntimeTracer({
    lane: 'render-webview',
    connection,
    ...(options.nowUs ? { nowUs: options.nowUs } : {}),
  })
  let currentPageId = options.initialPageId

  /**
   * Echo the batch tokens once the render tree reflected the batch. The service
   * holds the `setData` completions until this arrives, so an error here must
   * not swallow the acknowledgement: `finally` in the handlers below keeps the
   * completion path alive while the diagnostic reports the failure.
   */
  const sendAck = (pageId: string | undefined, ack: unknown): void => {
    if (!Array.isArray(ack)) return
    const tokens = ack.filter((token): token is string => typeof token === 'string')
    if (tokens.length === 0) return
    connection.sendEvent(
      TREE_PROTOCOL.domain,
      TREE_PROTOCOL.ack,
      { ...(pageId ? { pageId } : {}), tokens },
      pageId ? { pageId } : {},
    )
  }

  const reportRenderError = (pageId: string | undefined, error: unknown, method: string): void => {
    connection.sendDiagnostic('error', {
      code: DIAGNOSTIC_CODES.RENDER_PATCH_ERROR,
      message: error instanceof Error ? error.message : String(error),
      details: {
        method,
        ...(error instanceof Error && error.stack ? { stack: error.stack } : {}),
      },
    }, pageId)
  }

  /**
   * Apply one service batch and acknowledge it exactly once. A renderer error
   * is reported and still acknowledged, so a `setData` completion can never be
   * left waiting on a batch that already failed.
   *
   * When the host can say when its render pass finished (`whenRendered`), the
   * acknowledgement waits for it: that is what makes a `setData` completion
   * observe the new DOM (P0-1) and what defers a page's component `ready`
   * until the pageframe mounted it (P0-2).
   */
  const applyBatch = (
    pageId: string | undefined,
    method: string,
    ack: unknown,
    apply: () => void,
    afterRendered?: () => void,
  ): void => {
    let applied = false
    const applyStartUs = tracer.isEnabled() ? tracer.nowUs() : 0
    try {
      apply()
      applied = true
    } catch (error) {
      reportRenderError(pageId, error, method)
    }
    if (tracer.isEnabled()) {
      tracer.recordComplete(`render.${method}`, 'tree', applyStartUs, {
        ...(pageId ? { pageId } : {}),
        args: { ok: applied },
      })
      tracer.flush(false)
    }
    const tokens = Array.isArray(ack)
      ? ack.filter((token): token is string => typeof token === 'string')
      : []
    const finish = (): void => {
      if (afterRendered) {
        try {
          afterRendered()
        } catch (error) {
          reportRenderError(pageId, error, method)
        }
      }
      if (tokens.length > 0) {
        if (tracer.isEnabled()) {
          for (const token of tokens) {
            tracer.recordFlow('render.ack', 'tree', 't', `ack:${token}`, {
              ...(pageId ? { pageId } : {}),
            })
          }
          tracer.flush(false)
        }
        connection.sendEvent(
          TREE_PROTOCOL.domain,
          TREE_PROTOCOL.ack,
          { ...(pageId ? { pageId } : {}), tokens },
          pageId ? { pageId } : {},
        )
      }
    }
    if (!applied) {
      // The batch failed before it could reach the renderer; nothing will
      // render, so release the completions now (the render error was reported)
      // without pretending the pageframe mounted.
      if (tokens.length > 0) finish()
      return
    }
    if (tokens.length === 0 && !afterRendered) return
    const waitForRender = options.renderer.whenRendered
    if (!waitForRender) {
      finish()
      return
    }
    let settled = false
    const settle = (): void => {
      if (settled) return
      settled = true
      finish()
    }
    try {
      Promise.resolve(waitForRender(pageId)).then(settle, settle)
    } catch {
      settle()
    }
  }

  options.renderer.setDiagnosticSink?.((diagnostic) => {
    connection.sendDiagnostic(
      diagnostic.severity === 'error' ? 'error' : 'warn',
      diagnostic,
    )
  })

  options.renderer.setHostActionSink?.((action) => {
    connection.sendEvent(
      TREE_PROTOCOL.domain, TREE_PROTOCOL.hostAction,
      action,
      currentPageId ? { pageId: currentPageId } : {},
    )
  })

  options.renderer.setHostRequestSink?.((method, payload) => (
    connection.call(
      TREE_PROTOCOL.domain,
      TREE_PROTOCOL.hostRequest,
      { method, payload },
      { ...(currentPageId ? { pageId: currentPageId } : {}), timeoutMs: 0 },
    )
  ))

  options.renderer.setEventSink?.((event) => {
    if (tracer.isEnabled()) {
      const startUs = tracer.nowUs()
      tracer.recordComplete(`render.event:${event.name}`, 'event', startUs, {
        ...(event.pageId ?? currentPageId ? { pageId: event.pageId ?? currentPageId } : {}),
        args: { event: event.name },
      })
      tracer.flush(false)
    }
    connection.sendEvent(
      TREE_PROTOCOL.domain, TREE_PROTOCOL.event,
      { ...event, pageId: event.pageId ?? currentPageId },
      currentPageId ? { pageId: currentPageId } : {},
    )
  })

  options.renderer.setWxsEffectSink?.((effect) => {
    connection.sendEvent(
      TREE_PROTOCOL.domain, TREE_PROTOCOL.wxsEffect,
      { ...effect, pageId: currentPageId },
      currentPageId ? { pageId: currentPageId } : {},
    )
  })

  connection.onControl(RUNTIME_CONTROL.domain, RUNTIME_CONTROL.bootstrap, (message) => {
    const payload = (message.payload ?? {}) as {
      initialPath?: string
      pageId?: string
    }
    currentPageId = payload.pageId ?? message.pageId ?? currentPageId
    return {
      status: 'ready',
      currentPath: payload.initialPath ?? '',
      pageId: currentPageId,
      components: [],
    }
  })

  /** The pageframe mounted the page and its first render pass is done. */
  const sendPageReady = (pageId: string): void => {
    connection.sendEvent(
      TREE_PROTOCOL.domain,
      TREE_PROTOCOL.pageReady,
      { pageId },
      { pageId },
    )
  }

  const decodeAttachedNodeOps = (
    attachmentIndex: unknown,
    attachments?: readonly Uint8Array[],
  ): NodeOperation[] => {
    if (typeof attachmentIndex !== 'number' || !attachments) return []
    const bytes = attachments[attachmentIndex]
    if (!bytes || bytes.byteLength === 0) return []
    return tracer.span(
      'tsno.decode',
      'bridge',
      () => decodeTsno(bytes),
      { ...(currentPageId ? { pageId: currentPageId } : {}), args: { tsnoBytes: bytes.byteLength } },
    )
  }

  const handleFlow = (
    message: { payload?: unknown; pageId?: string },
    attachments?: readonly Uint8Array[],
  ): void => {
    const payload = (message.payload ?? {}) as {
      pageId?: string
      pagePath?: string
      renderer?: RendererKind
      messages?: ComponentFlow[]
      styles?: string[]
      fallbackAppStyles?: string[]
      skylineOptions?: SkylineRendererOptions
      skylineStyles?: SkylineStyleSheetPayload[]
      wxsModules?: WxsModuleTable
      componentData?: Record<string, Record<string, unknown>>
      pageScope?: string
      tabFrame?: ServicePageMount
      behaviorScheme?: string
      ack?: string[]
      pageFrame?: {
        rootViewId?: string
      }
      nodeOpsAttachment?: number
    }
    currentPageId = payload.pageId ?? message.pageId ?? currentPageId
    let mountedPageId: string | undefined
    applyBatch(currentPageId, TREE_PROTOCOL.flow, payload.ack, () => {
      const nodeOps = decodeAttachedNodeOps(payload.nodeOpsAttachment, attachments)
      options.renderer.setPagePath?.(payload.pagePath ?? '')
      if (payload.pageScope) options.renderer.setPageScope?.(payload.pageScope)
      if (payload.behaviorScheme) options.renderer.setBehaviorScheme?.(payload.behaviorScheme)
      if (payload.skylineOptions) options.renderer.setSkylineOptions?.(payload.skylineOptions)
      if (payload.skylineStyles && payload.skylineStyles.length > 0) {
        options.renderer.applySkylineStyles?.(payload.skylineStyles)
      }
      if (payload.wxsModules) options.renderer.setWxsModules?.(payload.wxsModules)
      if (payload.componentData) options.renderer.setComponentData?.(payload.componentData)
      const definitions: Record<string, ComponentDefinitionPayload> = {}
      for (const entry of payload.messages ?? []) {
        if (entry.type === 'define') {
          definitions[entry.path] = entry.definition
          continue
        }
        if (entry.type === 'ready') {
          if (Object.keys(definitions).length > 0) {
            options.renderer.setComponentDefinitions?.(definitions)
          }
          if (!currentPageId) throw new Error('tree.flow has no page id')
          tracer.span('dom.mountServicePage', 'render', () => {
            options.renderer.mountServicePage({
              pageId: currentPageId!,
              ...(payload.pageFrame?.rootViewId
                ? { rootViewId: payload.pageFrame.rootViewId }
                : {}),
              pagePath: payload.pagePath ?? '',
              ...(payload.pageScope ? { scope: payload.pageScope } : {}),
              ...(payload.renderer ? { renderer: payload.renderer } : {}),
              nodeOps,
            })
          }, { pageId: currentPageId, args: { opCount: nodeOps.length, path: payload.pagePath ?? '' } })
          if (payload.tabFrame) {
            options.renderer.mountTabBarPage?.(payload.tabFrame)
          }
          mountedPageId = currentPageId
        }
      }
      const styles = [...(payload.styles ?? []), ...(payload.fallbackAppStyles ?? [])]
      if (styles.length > 0) {
        tracer.span('dom.applyStyles', 'render', () => {
          options.renderer.applyStyles?.(styles)
        }, { ...(currentPageId ? { pageId: currentPageId } : {}), args: { styleCount: styles.length } })
      }
    }, () => {
      // The service flushes pending component `ready` callbacks on this
      // message; it must arrive after the first render completed.
      if (mountedPageId) sendPageReady(mountedPageId)
    })
  }
  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.flow, (message, attachments) => {
    handleFlow(message, attachments)
  })
  connection.onEvent(RUNTIME_CONTROL.domain, RUNTIME_CONTROL.hmrStyle, (message) => {
    const payload = (message.payload ?? {}) as {
      ownerPath?: string
      outputPath?: string
      css?: string
      lowPriorityCss?: string
    }
    if (typeof payload.outputPath !== 'string' || typeof payload.css !== 'string') return
    options.renderer.applyHmrStyle?.({
      ...(payload.ownerPath ? { ownerPath: payload.ownerPath } : {}),
      outputPath: payload.outputPath,
      css: payload.css,
      ...(payload.lowPriorityCss ? { lowPriorityCss: payload.lowPriorityCss } : {}),
    })
  })
  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.customEvent, (message) => {
    const payload = (message.payload ?? {}) as Partial<CustomEventMessage>
    if (!payload.componentId || !payload.name) return
    options.renderer.dispatchCustomEvent?.(payload as CustomEventMessage)
  })
  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.eventReturn, (message) => {
    const payload = (message.payload ?? {}) as Partial<EventReturnMessage>
    if (!payload.eventToken) return
    options.renderer.applyEventReturn?.({
      eventToken: payload.eventToken,
      result: payload.result,
    })
  })
  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.patch, (message, attachments) => {
    const payload = (message.payload ?? {}) as {
      pageId?: string
      definitions?: ComponentDefinitionPayload[]
      componentData?: Record<string, Record<string, unknown>>
      nodeOpsAttachment?: number
      ack?: string[]
    }
    const pageId = payload.pageId ?? message.pageId ?? currentPageId
    if (payload.pageId) currentPageId = payload.pageId
    applyBatch(pageId, TREE_PROTOCOL.patch, payload.ack, () => {
      if (payload.definitions?.length) {
        options.renderer.setComponentDefinitions?.(Object.fromEntries(
          payload.definitions.map((definition) => [definition.path, definition]),
        ))
      }
      if (payload.componentData) options.renderer.setComponentData?.(payload.componentData)
      const nodeOps = decodeAttachedNodeOps(payload.nodeOpsAttachment, attachments)
      if (nodeOps.length > 0) {
        tracer.span('dom.applyNodeOperations', 'render', () => {
          options.renderer.applyNodeOperations?.(nodeOps)
        }, { ...(pageId ? { pageId } : {}), args: { opCount: nodeOps.length } })
      }
    })
  })
  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.animate, (message) => {
    const payload = (message.payload ?? {}) as Partial<RenderAnimationRequest>
    if (!Array.isArray(payload.viewIds) || payload.viewIds.length === 0) return
    if (!Array.isArray(payload.keyframes) || payload.keyframes.length === 0) return
    options.renderer.playAnimation?.({
      viewIds: payload.viewIds,
      keyframes: payload.keyframes,
      duration: Number(payload.duration) || 0,
      ...(payload.delay !== undefined ? { delay: payload.delay } : {}),
      ...(payload.easing !== undefined ? { easing: payload.easing } : {}),
      ...(payload.iterations !== undefined ? { iterations: payload.iterations } : {}),
      ...(payload.fill !== undefined ? { fill: payload.fill } : {}),
      ...(payload.scroll !== undefined ? { scroll: payload.scroll } : {}),
      ...(payload.selector !== undefined ? { selector: payload.selector } : {}),
      ...(payload.scopeId !== undefined ? { scopeId: payload.scopeId } : {}),
    })
  })
  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.clearAnimate, (message) => {
    const payload = (message.payload ?? {}) as Partial<RenderClearAnimationRequest>
    if (!Array.isArray(payload.viewIds) || payload.viewIds.length === 0) return
    options.renderer.clearAnimation?.({
      viewIds: payload.viewIds,
      ...(Array.isArray(payload.properties) ? { properties: payload.properties } : {}),
      ...(payload.selector !== undefined ? { selector: payload.selector } : {}),
      ...(payload.scopeId !== undefined ? { scopeId: payload.scopeId } : {}),
    })
  })
  connection.onControl(RUNTIME_CONTROL.domain, RUNTIME_CONTROL.inspectTree, () => options.renderer.inspectTree?.() ?? null)
  connection.onControl(RUNTIME_CONTROL.domain, RUNTIME_CONTROL.measure, (message) => {
    const payload = (message.payload ?? {}) as { ids?: string[] }
    return options.renderer.measure?.(payload.ids ?? []) ?? {}
  })
  connection.onControl(COMPONENT_CONTROL.domain, COMPONENT_CONTROL.invoke, (message) => {
    const payload = (message.payload ?? {}) as ComponentCommandRequest
    const invoke = options.renderer.invokeComponent
    if (!invoke) return { status: 'unsupported-method', method: payload.method ?? '' }
    return invoke(payload)
  })
  connection.onControl(QUERY_CONTROL.domain, QUERY_CONTROL.select, (message) => {
    const payload = (message.payload ?? {}) as { selector?: string; all?: boolean; scopeId?: string }
    return {
      nodes: options.renderer.query?.(
        String(payload.selector ?? ''),
        payload.all === true,
        payload.scopeId ? String(payload.scopeId) : undefined,
      ) ?? [],
    }
  })
  const intersectionObservers = new Map<string, () => void>()
  connection.onControl(QUERY_CONTROL.domain, QUERY_CONTROL.intersection, (message) => {
    const payload = (message.payload ?? {}) as {
      action?: 'observe' | 'unobserve' | 'disconnect'
      observerId?: string
    } & RenderIntersectionRequest
    const observerId = payload.observerId
    if (!observerId) return { status: 'missing-observer' }
    if (payload.action === 'unobserve' || payload.action === 'disconnect') {
      intersectionObservers.get(observerId)?.()
      intersectionObservers.delete(observerId)
      return { status: 'unobserved' }
    }
    if (payload.action !== 'observe') return { status: 'missing-action' }
    const cleanup = options.renderer.observeIntersection?.(payload, (entries) => {
      connection.sendEvent(
        QUERY_CONTROL.domain,
        QUERY_CONTROL.intersection,
        { observerId, entries },
        currentPageId ? { pageId: currentPageId } : {},
      )
    })
    if (!cleanup) return { status: 'unsupported-intersection' }
    intersectionObservers.get(observerId)?.()
    intersectionObservers.set(observerId, cleanup)
    return { status: 'observing' }
  })
  connection.onControl(TREE_PROTOCOL.domain, TREE_PROTOCOL.inspectTree, () => options.renderer.inspectTree?.() ?? null)
  connection.onControl(CANVAS_CONTROL.domain, CANVAS_CONTROL.measure, (message) => {
    const payload = (message.payload ?? {}) as { selector?: string; canvasId?: string }
    return options.renderer.measureCanvas?.(
      String(payload.selector ?? ''),
      String(payload.canvasId ?? ''),
    ) ?? { width: 0, height: 0, canvasId: '', hasCanvas: false }
  })

  connection.onControl(TREE_PROTOCOL.domain, TREE_PROTOCOL.measure, (message) => {
    const payload = (message.payload ?? {}) as { ids?: string[] }
    return options.renderer.measure?.(payload.ids ?? []) ?? {}
  })

  return { connection }
}
