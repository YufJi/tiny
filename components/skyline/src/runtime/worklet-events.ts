import {
  getGlobalNativeWorkletHost,
  serializeWorkletClosure,
  type CompiledWorkletFn,
} from '@tiny-devkit/manifest'
import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'

function resolveCompiledWorklet(
  element: glassEasel.Element,
  value: unknown,
): CompiledWorkletFn | null {
  if (value && typeof value === 'function') {
    const fn = value as CompiledWorkletFn
    if (fn.__worklet && typeof fn.asString === 'string') return fn
    return null
  }
  if (typeof value !== 'string' || value.length === 0) return null
  const ownerHost = (element as unknown as {
    ownerShadowRoot?: { getHostNode?: () => glassEasel.GeneralComponent | null }
  }).ownerShadowRoot?.getHostNode?.()
  const caller = (ownerHost as unknown as {
    getMethodCaller?: () => Record<string, unknown>
  } | undefined)?.getMethodCaller?.() ?? (ownerHost as unknown as Record<string, unknown> | null)
  if (!caller) return null

  const factoryName = `_${value}_worklet_factory_`
  const factory = caller[factoryName]
  if (typeof factory === 'function') {
    const created = (factory as () => unknown).call(caller) as CompiledWorkletFn | null
    if (created && typeof created === 'function' && created.__worklet && typeof created.asString === 'string') {
      return created
    }
  }
  const direct = caller[value] as CompiledWorkletFn | null
  if (direct && typeof direct === 'function' && direct.__worklet && typeof direct.asString === 'string') {
    return direct
  }
  return null
}

/**
 * Bind/unbind a compiled `worklet:*` event callback on the native UI-thread
 * Worklet runtime when a native host is registered.
 *
 * WXML `worklet:onscrollupdate="handleScroll"` and `worklet:ongesture="handleDrag"`
 * deliver the string handler name during template creation, before the initial
 * TSNO batch creates nodes in Rust and before `onLoad`/`attached` initializes
 * `shared()` handles. Deferring string-named bindings to a microtask guarantees
 * both the Rust node ID and captured `shared()` closure exist when registered.
 */
export function registerNativeWorkletEventIfCompiled(
  element: glassEasel.Element,
  eventName: string,
  value: unknown,
): void {
  const host = getGlobalNativeWorkletHost()
  if (!host?.registerEventBinding) return
  const normalized = eventName.replace(/^on-/, 'on').replace(/-/g, '').toLowerCase()
  const canonicalEvent = normalized.includes('gesture') ? 'ongesture' : normalized

  const bindNow = (): void => {
    const activeHost = getGlobalNativeWorkletHost()
    if (!activeHost?.registerEventBinding) return
    const backend = element.getBackendElement?.() as { viewId?: string; pageId?: string } | null
    if (!backend?.viewId) return
    const pageId = backend.pageId ?? 'page-1'
    const fn = resolveCompiledWorklet(element, value)
    if (fn) {
      activeHost.registerEventBinding({
        pageId,
        nodeId: backend.viewId,
        eventName: canonicalEvent,
        workletHash: fn.__workletHash ?? 0,
        asString: fn.asString!,
        closureJson: serializeWorkletClosure(fn._closure),
      })
    } else if (value == null || value === '') {
      activeHost.unregisterEventBinding?.({
        pageId,
        nodeId: backend.viewId,
        eventName: canonicalEvent,
      })
    }
  }

  if (typeof value === 'string' && value.length > 0) {
    Promise.resolve().then(bindNow)
  } else {
    bindNow()
  }
}
