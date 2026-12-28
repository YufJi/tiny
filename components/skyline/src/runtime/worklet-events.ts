import {
  getGlobalNativeWorkletHost,
  serializeWorkletClosure,
  type CompiledWorkletFn,
} from '@tiny-devkit/manifest'
import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'

/**
 * Bind/unbind a compiled `worklet:*` event callback on the native UI-thread
 * Worklet runtime when a native host is registered.
 */
export function registerNativeWorkletEventIfCompiled(
  element: glassEasel.GeneralComponent,
  eventName: string,
  value: unknown,
): void {
  const host = getGlobalNativeWorkletHost()
  if (!host?.registerEventBinding) return
  const backend = element.getBackendElement?.() as { viewId?: string; pageId?: string } | null
  if (!backend?.viewId) return
  const normalized = eventName.replace(/^on-/, 'on').replace(/-/g, '').toLowerCase()
  const canonicalEvent = normalized.includes('gesture') ? 'ongesture' : normalized
  const fn = value as CompiledWorkletFn | null
  const pageId = backend.pageId ?? 'page-1'
  if (fn && typeof fn === 'function' && fn.__worklet && typeof fn.asString === 'string') {
    host.registerEventBinding({
      pageId,
      nodeId: backend.viewId,
      eventName: canonicalEvent,
      workletHash: fn.__workletHash ?? 0,
      asString: fn.asString,
      closureJson: serializeWorkletClosure(fn._closure),
    })
  } else if (value == null) {
    host.unregisterEventBinding?.({
      pageId,
      nodeId: backend.viewId,
      eventName: canonicalEvent,
    })
  }
}
