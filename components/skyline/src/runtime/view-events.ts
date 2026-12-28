import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import type { BuiltinComponentProvider } from '@tiny-devkit/runtime'

type ViewEventPayload = Parameters<NonNullable<BuiltinComponentProvider['onViewEvent']>>[0]

function syncNativeInputValue({
  name,
  tagName,
  attributes,
  element,
  detail,
  listenerReturn,
}: ViewEventPayload): void {
  if (
    name !== 'input'
    || (tagName !== 'input' && tagName !== 'textarea')
    || !detail
    || typeof detail !== 'object'
    || !('value' in (detail as Record<string, unknown>))
  ) {
    return
  }
  const incoming = String((detail as Record<string, unknown>).value ?? '')
  let nextValue = incoming
  let replaced = false
  if (typeof listenerReturn === 'string') {
    nextValue = listenerReturn
    replaced = nextValue !== incoming
  } else if (
    listenerReturn
    && typeof listenerReturn === 'object'
    && typeof (listenerReturn as Record<string, unknown>).value === 'string'
  ) {
    nextValue = (listenerReturn as Record<string, unknown>).value as string
    replaced = nextValue !== incoming
  }
  attributes.set('value', nextValue)
  if (replaced) {
    const backend = (element as unknown as {
      getBackendElement?: () => { setAttribute?: (k: string, v: unknown) => void } | null
    })?.getBackendElement?.()
    backend?.setAttribute?.('value', nextValue)
  }
}

function forwardSliverLifecycle({ name, element, detail }: ViewEventPayload): void {
  if (name !== 'slivermount' && name !== 'sliverunmount') return
  const comp = element as unknown as {
    triggerEvent?: (ev: string, detail?: unknown) => void
  }
  comp.triggerEvent?.(name === 'slivermount' ? 'itemmount' : 'itemunmount', detail)
}

function forwardNestedTextTap({ name, tagName, element, detail }: ViewEventPayload): void {
  if (name !== 'tap' || tagName !== 'text') return
  const hasTapListener = (el: unknown): boolean => {
    const backend = (el as { getBackendElement?: () => { listeners?: Array<{ type?: string }> } | null })
      ?.getBackendElement?.()
    return Array.isArray(backend?.listeners) && backend.listeners.some((l) => l?.type === 'tap')
  }
  if (hasTapListener(element)) return
  const findNestedTapText = (node: unknown): unknown => {
    const children = (node as { childNodes?: unknown[] })?.childNodes
    if (!Array.isArray(children)) return null
    for (const child of children) {
      if (hasTapListener(child)) return child
      const deeper = findNestedTapText(child)
      if (deeper) return deeper
    }
    return null
  }
  const nested = findNestedTapText(element) as {
    triggerEvent?: (ev: string, d?: unknown, opts?: Record<string, unknown>) => void
  } | null
  nested?.triggerEvent?.('tap', detail, { bubbles: false, composed: false })
}

function dispatchGestureWorkletFallback({ name, attributes, element, detail }: ViewEventPayload): void {
  if (name !== 'ongesture') return
  const handlerName = attributes.get('worklet:ongesture')
    ?? attributes.get('worklet:on-gesture-event')
    ?? attributes.get('on-gesture-event')
    ?? attributes.get('onGestureEvent')
  if (typeof handlerName !== 'string' || handlerName.length === 0) return
  const ownerHost = (element as unknown as {
    ownerShadowRoot?: { getHostNode?: () => glassEasel.GeneralComponent | null }
  }).ownerShadowRoot?.getHostNode?.()
  const caller = (ownerHost as unknown as {
    getMethodCaller?: () => Record<string, unknown>
  } | undefined)?.getMethodCaller?.()
  const fn = caller?.[handlerName]
  if (typeof fn === 'function') {
    ;(fn as (evt: unknown) => void).call(caller, detail)
  }
}

/** Dispatches Skyline-specific view event interceptors cleanly by responsibility. */
export function handleSkylineViewEvent(event: ViewEventPayload): void {
  syncNativeInputValue(event)
  forwardSliverLifecycle(event)
  forwardNestedTextTap(event)
  dispatchGestureWorkletFallback(event)
}
