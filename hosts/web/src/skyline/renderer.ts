import type { SkylineRendererOptions } from '@tiny/manifest'
import type {
  NodeOperation,
  ServicePageMount,
  SkylineStyleSheetPayload,
  TreeEventPayload,
  TreeRenderer,
} from '@tiny/runtime'
import { createCanvasTextMeasurer, paintSkylineDisplayList } from './canvas-painter'
import type {
  SkylineDisplayList,
  SkylineHitTestResult,
  SkylineHoverConfig,
  SkylineInspectNode,
  SkylineNodeRect,
  WasmSkylinePageFactory,
  WasmSkylinePageLike,
} from './types'

export type SkylineCanvasRendererOptions = {
  /** Host DOM container receiving the single Skyline `<canvas>`. */
  container: HTMLElement
  /** Factory creating the underlying Rust `WasmSkylinePage` (`@tiny/skyline-wasm`). */
  createPage: WasmSkylinePageFactory
  /** Document override for tests; defaults to `globalThis.document`. */
  document?: Document
}

const TAP_DRIFT_PX = 10
const LONGPRESS_MS = 350

/** Translate Tiny's cross-thread `NodeOperation` into `tiny-skyline-core`'s `SkylineOp`. */
function toSkylineOps(operations: readonly NodeOperation[]): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = []
  for (const op of operations) {
    switch (op.op) {
      case 'createElement':
      case 'createText':
      case 'createFragment':
      case 'appendChild':
      case 'insertBefore':
      case 'removeChild':
      case 'replaceChild':
      case 'spliceChildren':
      case 'release':
      case 'setId':
      case 'setStyleScope':
      case 'addClass':
      case 'removeClass':
      case 'setStyle':
      case 'setAnimatedStyle':
      case 'clearAnimatedStyle':
      case 'setAttribute':
      case 'removeAttribute':
      case 'setText':
      case 'setDataset':
      case 'setListenerStats':
        result.push(op as unknown as Record<string, unknown>)
        break
      default:
        // Shadow-mode-only ops (slots, component shells, WXS bindings) do not exist in Composed mode.
        break
    }
  }
  return result
}

function queryInspectNodes(
  root: SkylineInspectNode | null,
  selector: string,
  all: boolean,
): SkylineNodeRect[] {
  if (!root) return []
  const trimmed = selector.trim()
  const match = /^([A-Za-z_][\w-]*)?(#[\w-]+)?((?:\.[\w-]+)*)$/.exec(trimmed)
  if (!match) return []
  const [, tag, idPart, classesPart] = match
  const expectedId = idPart ? idPart.slice(1) : undefined
  const expectedClasses = classesPart ? classesPart.split('.').filter(Boolean) : []
  if (!tag && !expectedId && expectedClasses.length === 0) return []

  const results: SkylineNodeRect[] = []
  const visit = (node: SkylineInspectNode): boolean => {
    if (node.nodeType === 'element') {
      const tagOk = !tag || node.tag === tag
      const idOk = !expectedId || node.domId === expectedId
      const cls = node.classes ?? []
      const classesOk = expectedClasses.every((name) => cls.includes(name))
      if (tagOk && idOk && classesOk) {
        results.push(node.rect)
        if (!all) return true
      }
    }
    for (const child of node.children ?? []) {
      if (visit(child)) return true
    }
    return false
  }
  visit(root)
  return results
}

/**
 * Web Canvas2D Skyline renderer backed by Rust `tiny-skyline-core` (WASM).
 *
 * Unlike the WebView DOM renderer, `<view>` elements never create DOM nodes:
 * `float-pigment-css` + `float-pigment-forest` compute styles, layout, DisplayList,
 * and hit-testing in Rust/WASM, and one DPR-scaled `<canvas>` paints the frame.
 */
export function createSkylineCanvasRenderer(
  options: SkylineCanvasRendererOptions,
): TreeRenderer {
  const doc = options.document ?? globalThis.document
  const view = doc.defaultView ?? globalThis.window
  const container = options.container

  container.innerHTML = ''
  if (doc.documentElement) {
    doc.documentElement.style.margin = '0'
    doc.documentElement.style.padding = '0'
    doc.documentElement.style.width = '100%'
    doc.documentElement.style.height = '100%'
    doc.documentElement.style.overflow = 'hidden'
  }
  if (doc.body) {
    doc.body.style.margin = '0'
    doc.body.style.padding = '0'
    doc.body.style.width = '100%'
    doc.body.style.height = '100%'
    doc.body.style.overflow = 'hidden'
  }
  container.style.position = 'relative'
  container.style.width = '100%'
  container.style.height = '100%'
  container.style.overflow = 'hidden'

  const canvas = doc.createElement('canvas')
  canvas.dataset.tinySkylineCanvas = '1'
  canvas.style.display = 'block'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.touchAction = 'none'
  container.appendChild(canvas)

  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('SkylineCanvasRenderer requires a 2D canvas context')

  let pageId = ''
  let pagePath = ''
  let eventSink: ((event: TreeEventPayload) => void) | undefined
  let diagnosticSink: ((d: { severity: 'warning' | 'error'; code: string; message: string; details?: unknown }) => void) | undefined
  let skylineOptions: Partial<SkylineRendererOptions> = {}
  let wasmPage: WasmSkylinePageLike | null = null
  let lastDisplayList: SkylineDisplayList | null = null
  let pendingQueue: Array<() => void> = []
  let initPromise: Promise<WasmSkylinePageLike> | null = null
  let disposed = false

  // Track render waiters resolved once layout_and_paint finishes.
  let paintScheduled = false
  let renderWaiters: Array<() => void> = []

  const readViewport = () => {
    const rect = container.getBoundingClientRect()
    const width = Math.max(1, Math.round(rect.width || view?.innerWidth || 375))
    const height = Math.max(1, Math.round(rect.height || view?.innerHeight || 667))
    const pixelRatio = Math.max(1, Number(view?.devicePixelRatio) || 2)
    return {
      width,
      height,
      pixelRatio,
      baseFontSize: 16,
      darkMode: false,
      safeAreaTop: 0,
      safeAreaBottom: 0,
      safeAreaLeft: 0,
      safeAreaRight: 0,
    }
  }

  const ensureWasmPage = (): Promise<WasmSkylinePageLike> => {
    if (wasmPage) return Promise.resolve(wasmPage)
    if (!initPromise) {
      const vp = readViewport()
      initPromise = Promise.resolve(
        options.createPage(JSON.stringify(vp), JSON.stringify(skylineOptions)),
      ).then((instance) => {
        if (disposed) {
          instance.free?.()
          throw new Error('SkylineCanvasRenderer disposed during init')
        }
        wasmPage = instance
        instance.set_text_measurer(createCanvasTextMeasurer(ctx))
        const queued = pendingQueue.splice(0)
        for (const task of queued) task()
        paintNow()
        return instance
      })
    }
    return initPromise
  }

  const withPage = (task: (page: WasmSkylinePageLike) => void): void => {
    if (wasmPage) {
      task(wasmPage)
      return
    }
    pendingQueue.push(() => {
      if (wasmPage) task(wasmPage)
    })
    void ensureWasmPage().catch((error) => {
      diagnosticSink?.({
        severity: 'error',
        code: 'SKYLINE_INIT_ERROR',
        message: error instanceof Error ? error.message : String(error),
      })
    })
  }

  const flushRenderWaiters = (): void => {
    const waiters = renderWaiters.splice(0)
    for (const resolve of waiters) resolve()
  }

  const paintNow = (): void => {
    paintScheduled = false
    if (disposed || !wasmPage) return
    try {
      const raw = wasmPage.layout_and_paint()
      const displayList = JSON.parse(raw) as SkylineDisplayList
      lastDisplayList = displayList
      paintSkylineDisplayList(canvas, ctx, displayList, Number(view?.devicePixelRatio) || 2)
    } catch (error) {
      diagnosticSink?.({
        severity: 'error',
        code: 'SKYLINE_PAINT_ERROR',
        message: error instanceof Error ? error.message : String(error),
      })
    } finally {
      flushRenderWaiters()
    }
  }

  const schedulePaint = (): void => {
    if (disposed) return
    if (!wasmPage) {
      void ensureWasmPage()
      return
    }
    if (paintScheduled) return
    paintScheduled = true
    const raf = view?.requestAnimationFrame
    if (typeof raf === 'function') {
      raf(() => paintNow())
    } else {
      setTimeout(paintNow, 0)
    }
  }

  // --- Hover & pointer gesture handling ---
  const activeHoverNodes = new Set<string>()
  const hoverTimers = new Map<string, ReturnType<typeof setTimeout>>()

  const clearHoverTimer = (id: string): void => {
    const timer = hoverTimers.get(id)
    if (timer !== undefined) {
      clearTimeout(timer)
      hoverTimers.delete(id)
    }
  }

  const startHoverForPath = (path: string[]): void => {
    if (!wasmPage) return
    for (const nodeId of path) {
      const raw = wasmPage.hover_config(nodeId)
      if (!raw || raw === 'null') continue
      const cfg = JSON.parse(raw) as SkylineHoverConfig | null
      if (!cfg || cfg.classes.length === 0) continue
      clearHoverTimer(nodeId)
      const activate = (): void => {
        if (disposed || !wasmPage) return
        activeHoverNodes.add(nodeId)
        if (wasmPage.set_hover_active(nodeId, true)) paintNow()
      }
      if (cfg.startTime <= 0) activate()
      else hoverTimers.set(nodeId, setTimeout(activate, cfg.startTime))
      if (cfg.stopPropagation) break
    }
  }

  const endHover = (): void => {
    if (!wasmPage) return
    for (const nodeId of [...activeHoverNodes]) {
      const raw = wasmPage.hover_config(nodeId)
      const cfg = raw && raw !== 'null' ? (JSON.parse(raw) as SkylineHoverConfig | null) : null
      const stayTime = cfg?.stayTime ?? 400
      clearHoverTimer(nodeId)
      const deactivate = (): void => {
        activeHoverNodes.delete(nodeId)
        if (!disposed && wasmPage && wasmPage.set_hover_active(nodeId, false)) paintNow()
      }
      if (stayTime <= 0) deactivate()
      else hoverTimers.set(nodeId, setTimeout(deactivate, stayTime))
    }
  }

  let activePointer: {
    pointerId: number
    startX: number
    startY: number
    targetHit: SkylineHitTestResult
    moved: boolean
    longpressed: boolean
    longpressTimer?: ReturnType<typeof setTimeout>
  } | null = null

  const runHitTest = (clientX: number, clientY: number): SkylineHitTestResult | null => {
    if (!wasmPage) return null
    const bounds = canvas.getBoundingClientRect()
    const x = clientX - bounds.left
    const y = clientY - bounds.top
    const raw = wasmPage.hit_test(x, y)
    if (!raw || raw === 'null') return null
    return JSON.parse(raw) as SkylineHitTestResult
  }

  const emitPointerEvent = (
    name: string,
    hit: SkylineHitTestResult,
    clientX: number,
    clientY: number,
    identifier: number,
  ): void => {
    if (!eventSink) return
    const bounds = canvas.getBoundingClientRect()
    const x = clientX - bounds.left
    const y = clientY - bounds.top
    const touchPoint = {
      identifier,
      pageX: x,
      pageY: y + (wasmPage?.scroll_top() ?? 0),
      clientX: x,
      clientY: y,
      x,
      y,
    }
    const geometry = {
      viewId: hit.targetId,
      id: hit.domId,
      offsetLeft: hit.rect.left,
      offsetTop: hit.rect.top,
      offsetWidth: hit.rect.width,
      offsetHeight: hit.rect.height,
    }
    eventSink({
      id: hit.targetId,
      targetId: hit.targetId,
      name,
      pageId,
      detail: { x, y },
      touches: name === 'touchend' || name === 'touchcancel' ? [] : [{ ...touchPoint }],
      changedTouches: [{ ...touchPoint }],
      target: { ...geometry },
      currentTarget: { ...geometry },
    })
  }

  const onPointerDown = (evt: PointerEvent): void => {
    if (evt.button !== 0 && evt.pointerType === 'mouse') return
    const hit = runHitTest(evt.clientX, evt.clientY)
    if (!hit) return
    if (activePointer?.longpressTimer) clearTimeout(activePointer.longpressTimer)
    const state = {
      pointerId: evt.pointerId,
      startX: evt.clientX,
      startY: evt.clientY,
      targetHit: hit,
      moved: false,
      longpressed: false,
      longpressTimer: setTimeout(() => {
        if (!activePointer || activePointer.pointerId !== evt.pointerId || activePointer.moved) return
        activePointer.longpressed = true
        emitPointerEvent('longpress', hit, evt.clientX, evt.clientY, evt.pointerId)
      }, LONGPRESS_MS),
    }
    activePointer = state
    startHoverForPath(hit.path)
    emitPointerEvent('touchstart', hit, evt.clientX, evt.clientY, evt.pointerId)
  }

  const onPointerMove = (evt: PointerEvent): void => {
    if (!activePointer || activePointer.pointerId !== evt.pointerId) return
    const dx = evt.clientX - activePointer.startX
    const dy = evt.clientY - activePointer.startY
    if (Math.hypot(dx, dy) > TAP_DRIFT_PX) {
      activePointer.moved = true
      if (activePointer.longpressTimer) {
        clearTimeout(activePointer.longpressTimer)
        activePointer.longpressTimer = undefined
      }
    }
    emitPointerEvent('touchmove', activePointer.targetHit, evt.clientX, evt.clientY, evt.pointerId)
  }

  const onPointerUp = (evt: PointerEvent): void => {
    if (!activePointer || activePointer.pointerId !== evt.pointerId) return
    const state = activePointer
    activePointer = null
    if (state.longpressTimer) clearTimeout(state.longpressTimer)
    endHover()
    emitPointerEvent('touchend', state.targetHit, evt.clientX, evt.clientY, evt.pointerId)
    if (!state.moved && !state.longpressed) {
      const releaseHit = runHitTest(evt.clientX, evt.clientY) ?? state.targetHit
      emitPointerEvent('tap', releaseHit, evt.clientX, evt.clientY, evt.pointerId)
    }
  }

  const onPointerCancel = (evt: PointerEvent): void => {
    if (!activePointer || activePointer.pointerId !== evt.pointerId) return
    const state = activePointer
    activePointer = null
    if (state.longpressTimer) clearTimeout(state.longpressTimer)
    endHover()
    emitPointerEvent('touchcancel', state.targetHit, evt.clientX, evt.clientY, evt.pointerId)
  }

  const onWheel = (evt: WheelEvent): void => {
    if (!wasmPage) return
    const next = wasmPage.scroll_top() + evt.deltaY
    wasmPage.set_scroll_top(next)
    schedulePaint()
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerCancel)
  canvas.addEventListener('wheel', onWheel, { passive: true })

  const handleResize = (): void => {
    if (!wasmPage || disposed) return
    wasmPage.set_viewport(JSON.stringify(readViewport()))
    schedulePaint()
  }

  let resizeObserver: ResizeObserver | undefined
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(container)
  }
  view?.addEventListener('resize', handleResize)

  // Expose read-only diagnostics handle on the render iframe for tests & DevTools.
  ;(globalThis as unknown as Record<string, unknown>).__tinySkylineDebug = {
    get canvas() {
      return canvas
    },
    get displayList() {
      return lastDisplayList
    },
    get pagePath() {
      return pagePath
    },
    inspectTree: () => (wasmPage ? JSON.parse(wasmPage.inspect_tree()) : null),
    hitTest: (x: number, y: number) => (wasmPage ? JSON.parse(wasmPage.hit_test(x, y)) : null),
    computedStyle: (id: string, props: string[]) => (
      wasmPage ? JSON.parse(wasmPage.get_computed_style(id, JSON.stringify(props))) : {}
    ),
  }

  // Kick off WASM instantiation immediately so it is ready by the time `tree.flow` arrives.
  void ensureWasmPage()

  return {
    setPagePath(nextPath: string) {
      pagePath = nextPath
    },
    setSkylineOptions(nextOptions: SkylineRendererOptions) {
      skylineOptions = nextOptions
      withPage((page) => {
        page.set_feature_flags(JSON.stringify(nextOptions))
      })
    },
    applySkylineStyles(styles: SkylineStyleSheetPayload[]) {
      withPage((page) => {
        page.clear_style_sheets()
        for (const sheet of styles) {
          page.append_style_sheet(JSON.stringify({
            path: sheet.path,
            content: sheet.content,
            scopeId: sheet.scopeId > 0 ? sheet.scopeId : null,
          }))
        }
        schedulePaint()
      })
    },
    mountServicePage(request: ServicePageMount & { nodeOps: NodeOperation[] }) {
      pageId = request.pageId
      pagePath = request.pagePath
      const ops = toSkylineOps(request.nodeOps)
      if (request.rootViewId) {
        ops.push({ op: 'setRoot', id: request.rootViewId })
      }
      withPage((page) => {
        page.set_viewport(JSON.stringify(readViewport()))
        page.apply_ops(JSON.stringify(ops))
        paintNow()
      })
    },
    applyNodeOperations(operations: NodeOperation[]) {
      const ops = toSkylineOps(operations)
      if (ops.length === 0) return
      withPage((page) => {
        page.apply_ops(JSON.stringify(ops))
        schedulePaint()
      })
    },
    whenRendered(): Promise<void> {
      if (wasmPage && !paintScheduled) {
        paintNow()
        return Promise.resolve()
      }
      return new Promise((resolve) => {
        renderWaiters.push(resolve)
        if (wasmPage) paintNow()
        else void ensureWasmPage().then(() => paintNow(), () => resolve())
      })
    },
    setEventSink(sink) {
      eventSink = sink
    },
    setDiagnosticSink(sink) {
      diagnosticSink = sink
    },
    measure(ids: string[]): Record<string, unknown> {
      if (!wasmPage || ids.length === 0) return {}
      try {
        return JSON.parse(wasmPage.measure(JSON.stringify(ids))) as Record<string, unknown>
      } catch {
        return {}
      }
    },
    query(selector: string, all: boolean): unknown[] {
      if (!wasmPage) return []
      try {
        const tree = JSON.parse(wasmPage.inspect_tree()) as SkylineInspectNode | null
        return queryInspectNodes(tree, selector, all)
      } catch {
        return []
      }
    },
    inspectTree(): unknown {
      if (!wasmPage) return null
      try {
        return JSON.parse(wasmPage.inspect_tree()) as SkylineInspectNode | null
      } catch {
        return null
      }
    },
    dispose() {
      disposed = true
      resizeObserver?.disconnect()
      view?.removeEventListener('resize', handleResize)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerCancel)
      canvas.removeEventListener('wheel', onWheel)
      for (const timer of hoverTimers.values()) clearTimeout(timer)
      hoverTimers.clear()
      if (activePointer?.longpressTimer) clearTimeout(activePointer.longpressTimer)
      activePointer = null
      wasmPage?.free?.()
      wasmPage = null
      canvas.remove()
      flushRenderWaiters()
    },
  }
}
