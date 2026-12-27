/**
 * Shared Worklet bridge symbols, host contracts, and closure serialization
 * shared by `@tiny-devkit/api`, `@tiny-devkit/runtime`, `@tiny-devkit/components-skyline`, and native hosts.
 *
 * Kept in `@tiny-devkit/manifest` so `@tiny-devkit/api` never depends on `@tiny-devkit/runtime` and
 * symbols/interfaces never drift across packages.
 */

declare const WORKLET_TRACK_BRAND: unique symbol
declare const WORKLET_SUBSCRIBE_BRAND: unique symbol
declare const WORKLET_ANIMATION_BRAND: unique symbol
declare const WORKLET_NATIVE_HOST_BRAND: unique symbol
declare const WORKLET_NATIVE_SPEC_BRAND: unique symbol

export const WORKLET_SYMBOLS = Object.freeze({
  trackReads: Symbol.for('tiny.worklet.trackReads') as typeof WORKLET_TRACK_BRAND,
  subscribe: Symbol.for('tiny.worklet.subscribe') as typeof WORKLET_SUBSCRIBE_BRAND,
  animation: Symbol.for('tiny.worklet.animation') as typeof WORKLET_ANIMATION_BRAND,
  nativeHost: Symbol.for('tiny.worklet.nativeHost') as typeof WORKLET_NATIVE_HOST_BRAND,
  nativeSpec: Symbol.for('tiny.worklet.nativeSpec') as typeof WORKLET_NATIVE_SPEC_BRAND,
} as const)

export type WorkletTrackedDep = {
  [WORKLET_SYMBOLS.subscribe]?: (listener: (nextValue?: unknown) => void) => () => void
  __tinySharedId?: number
}

export type WorkletTrackReadsFn = <T>(
  fn: () => T,
) => { result: T; deps: Set<WorkletTrackedDep> }

export type CompiledWorkletFn = ((...args: unknown[]) => unknown) & {
  __worklet?: boolean
  __workletHash?: number
  asString?: string
  _closure?: Record<string, unknown>
}

export type WorkletStyleMapperParams = {
  pageId: string
  nodeId: string
  deps: number[]
  workletHash: number
  asString: string
  closureJson: string
}

export type WorkletEventBindingParams = {
  pageId: string
  nodeId: string
  eventName: string
  workletHash: number
  asString: string
  closureJson: string
}

/** Pure native UI-thread Worklet host contract (ADR-0036 Phase 3). */
export type NativeWorkletHost = {
  createShared(initialValue: unknown): number
  getShared(sharedId: number): unknown
  setShared(sharedId: number, value: unknown): void
  startAnimation(sharedId: number, spec: Record<string, unknown>): void
  cancelAnimation(sharedId: number): void
  registerStyleMapper(params: WorkletStyleMapperParams): number
  unregisterStyleMapper(mapperId: number): void
  registerEventBinding?(params: WorkletEventBindingParams): void
  unregisterEventBinding?(params: {
    pageId: string
    nodeId: string
    eventName: string
  }): void
}

/**
 * Serialize a compiled worklet's `_closure` object for UI-thread evaluation.
 * Reactive `shared()` references are encoded as `{ __tinySharedId }` handles
 * while non-serializable function values are omitted.
 */
export function serializeWorkletClosure(
  closure: Record<string, unknown> | undefined,
): string {
  if (!closure) return '{}'
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(closure)) {
    if (v && typeof v === 'object' && typeof (v as WorkletTrackedDep).__tinySharedId === 'number') {
      out[k] = { __tinySharedId: (v as WorkletTrackedDep).__tinySharedId }
    } else if (typeof v !== 'function') {
      out[k] = v
    }
  }
  return JSON.stringify(out)
}

export function getGlobalNativeWorkletHost(): NativeWorkletHost | undefined {
  return (globalThis as Record<symbol, unknown>)[WORKLET_SYMBOLS.nativeHost] as
    | NativeWorkletHost
    | undefined
}

export function setGlobalNativeWorkletHost(host: NativeWorkletHost | undefined): void {
  const g = globalThis as Record<symbol, unknown>
  if (host) {
    g[WORKLET_SYMBOLS.nativeHost] = host
  } else {
    delete g[WORKLET_SYMBOLS.nativeHost]
  }
}

export function getGlobalWorkletTrackReads(): WorkletTrackReadsFn | undefined {
  return (globalThis as Record<symbol, unknown>)[WORKLET_SYMBOLS.trackReads] as
    | WorkletTrackReadsFn
    | undefined
}

export function setGlobalWorkletTrackReads(fn: WorkletTrackReadsFn): void {
  const g = globalThis as Record<symbol, unknown>
  if (!g[WORKLET_SYMBOLS.trackReads]) {
    g[WORKLET_SYMBOLS.trackReads] = fn
  }
}
