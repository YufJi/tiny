import type {
  BridgeConnection,
  TraceControlPayload,
  TraceLane,
  TracePhase,
  TraceSpan,
} from '@tiny-devkit/bridge'

export type RuntimeTracerOptions = {
  lane: TraceLane
  connection: BridgeConnection
  /** Optional host-injected monotonic microsecond clock; defaults to `Date.now() * 1000`. */
  nowUs?: () => number
  /** Auto-flush threshold in buffered spans. Defaults to 64. */
  flushThreshold?: number
}

export type TraceSpanMeta = {
  pageId?: string
  flowId?: string
  args?: Record<string, unknown>
}

const DEFAULT_FLUSH_THRESHOLD = 64

/**
 * Host-independent span recorder for Service and Render threads (ADR-0037 Phase 1).
 *
 * Disabled by default: every recording method short-circuits on a single boolean
 * check with zero allocations. Listens for `runtime.traceControl` from HostCore
 * to toggle recording and automatically flushes buffered spans via
 * `diagnostic.traceSpans`.
 */
export class RuntimeTracer {
  private readonly lane: TraceLane
  private readonly connection: BridgeConnection
  private readonly clockUs: () => number
  private readonly flushThreshold: number
  private readonly unsubscribe: () => void
  private enabled = false
  private categories: Set<string> | null = null
  private traceId = 1
  private nextSpanId = 0
  private buffer: TraceSpan[] = []

  constructor(options: RuntimeTracerOptions) {
    this.lane = options.lane
    this.connection = options.connection
    this.clockUs = options.nowUs ?? (() => Date.now() * 1000)
    this.flushThreshold = Math.max(1, options.flushThreshold ?? DEFAULT_FLUSH_THRESHOLD)
    this.unsubscribe = this.connection.onEvent('runtime', 'traceControl', (message) => {
      const payload = (message.payload ?? {}) as Partial<TraceControlPayload>
      this.applyControl(payload)
    })
  }

  isEnabled(): boolean {
    return this.enabled
  }

  nowUs(): number {
    return this.clockUs()
  }

  applyControl(control: Partial<TraceControlPayload>): void {
    const nextEnabled = control.enabled === true
    if (nextEnabled) {
      this.enabled = true
      this.traceId += 1
      this.nextSpanId = 0
      this.buffer = []
      const cats = Array.isArray(control.categories)
        ? control.categories.filter((c): c is string => typeof c === 'string' && c.length > 0)
        : []
      this.categories = cats.length > 0 ? new Set(cats) : null
      this.connection.setTraceProvider(() => ({
        traceId: this.traceId,
        spanId: ++this.nextSpanId,
        tsUs: this.clockUs(),
      }))
      return
    }

    if (this.enabled) {
      this.enabled = false
      this.connection.setTraceProvider(null)
      this.flush(true)
    }
  }

  span<T>(name: string, cat: string, fn: () => T, meta?: TraceSpanMeta): T {
    if (!this.enabled || (this.categories && !this.categories.has(cat))) {
      return fn()
    }
    const startUs = this.clockUs()
    try {
      return fn()
    } finally {
      this.push({
        name,
        cat,
        ph: 'X',
        tsUs: startUs,
        durUs: Math.max(0, this.clockUs() - startUs),
        lane: this.lane,
        ...(meta?.flowId ? { flowId: meta.flowId } : {}),
        ...(meta?.pageId ? { pageId: meta.pageId } : {}),
        ...(meta?.args ? { args: meta.args } : {}),
      })
    }
  }

  recordComplete(name: string, cat: string, startUs: number, meta?: TraceSpanMeta): void {
    if (!this.enabled || (this.categories && !this.categories.has(cat))) return
    this.push({
      name,
      cat,
      ph: 'X',
      tsUs: startUs,
      durUs: Math.max(0, this.clockUs() - startUs),
      lane: this.lane,
      ...(meta?.flowId ? { flowId: meta.flowId } : {}),
      ...(meta?.pageId ? { pageId: meta.pageId } : {}),
      ...(meta?.args ? { args: meta.args } : {}),
    })
  }

  recordInstant(name: string, cat: string, meta?: TraceSpanMeta): void {
    if (!this.enabled || (this.categories && !this.categories.has(cat))) return
    this.push({
      name,
      cat,
      ph: 'i',
      tsUs: this.clockUs(),
      lane: this.lane,
      ...(meta?.flowId ? { flowId: meta.flowId } : {}),
      ...(meta?.pageId ? { pageId: meta.pageId } : {}),
      ...(meta?.args ? { args: meta.args } : {}),
    })
  }

  recordFlow(
    name: string,
    cat: string,
    ph: Extract<TracePhase, 's' | 't' | 'f'>,
    flowId: string,
    meta?: Omit<TraceSpanMeta, 'flowId'>,
  ): void {
    if (!this.enabled || (this.categories && !this.categories.has(cat))) return
    this.push({
      name,
      cat,
      ph,
      tsUs: this.clockUs(),
      lane: this.lane,
      flowId,
      ...(meta?.pageId ? { pageId: meta.pageId } : {}),
      ...(meta?.args ? { args: meta.args } : {}),
    })
  }

  flush(finalFlush = false): void {
    if (this.buffer.length === 0) return
    const spans = this.buffer
    this.buffer = []
    this.connection.sendDiagnostic('traceSpans', {
      lane: this.lane,
      spans,
      ...(finalFlush ? { finalFlush: true } : {}),
    })
  }

  dispose(): void {
    this.flush(true)
    this.enabled = false
    this.connection.setTraceProvider(null)
    this.unsubscribe()
  }

  private push(span: TraceSpan): void {
    this.buffer.push(span)
    if (this.buffer.length >= this.flushThreshold) {
      this.flush(false)
    }
  }
}
