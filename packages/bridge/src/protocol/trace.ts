import { ProtocolError } from './errors';

export type TraceLane = 'service' | 'host-core' | 'render-webview' | 'skyline-core' | 'skyline-flutter';

export type TracePhase = 'B' | 'E' | 'X' | 'i' | 's' | 't' | 'f';

/**
 * Lightweight causal trace context optionally attached to a `ProtocolMessage`.
 * Omitted when tracing is disabled so production messages incur zero overhead.
 */
export type TraceContext = {
  traceId: number;
  spanId: number;
  parentSpanId?: number;
  tsUs: number;
};

/**
 * Host-independent trace span reported into `HostCore`'s `TraceCollector`.
 * Exported by `HostCore` as Chrome Trace Event JSON (Perfetto-compatible).
 */
export type TraceSpan = {
  name: string;
  cat: string;
  ph: TracePhase;
  tsUs: number;
  durUs?: number;
  lane?: TraceLane;
  flowId?: string;
  pageId?: string;
  args?: Record<string, unknown>;
};

export type TraceControlPayload = {
  enabled: boolean;
  categories?: string[];
  maxEvents?: number;
};

export type TraceSpansBatchPayload = {
  lane: TraceLane;
  spans: TraceSpan[];
};

export function validateTraceContext(value: unknown): TraceContext {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ProtocolError('INVALID_ENVELOPE', 'trace must be an object when present');
  }
  const trace = value as Record<string, unknown>;
  if (typeof trace.traceId !== 'number' || !Number.isInteger(trace.traceId) || trace.traceId < 0) {
    throw new ProtocolError('INVALID_ENVELOPE', 'trace.traceId must be a non-negative integer');
  }
  if (typeof trace.spanId !== 'number' || !Number.isInteger(trace.spanId) || trace.spanId < 0) {
    throw new ProtocolError('INVALID_ENVELOPE', 'trace.spanId must be a non-negative integer');
  }
  if (
    trace.parentSpanId !== undefined &&
    (typeof trace.parentSpanId !== 'number' || !Number.isInteger(trace.parentSpanId) || trace.parentSpanId < 0)
  ) {
    throw new ProtocolError('INVALID_ENVELOPE', 'trace.parentSpanId must be a non-negative integer when present');
  }
  if (typeof trace.tsUs !== 'number' || !Number.isFinite(trace.tsUs) || trace.tsUs < 0) {
    throw new ProtocolError('INVALID_ENVELOPE', 'trace.tsUs must be a non-negative finite number');
  }
  return value as TraceContext;
}
