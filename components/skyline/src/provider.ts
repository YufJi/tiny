import type * as glassEasel from '@tiny/runtime/glass-easel'
import { resolveAssetReference } from '@tiny/manifest'
import type { BuiltinComponentProvider } from '@tiny/runtime'
import { registerSkylineCoreComponents, type SkylineHostRequestFn } from './components'
import { registerSkylineFormControlComponents } from './form-controls'
import { SKYLINE_BUILTIN_COMPONENT_STYLES } from './styles'
import { createSkylineTemplate, skylineBuiltinTag } from './template'

export type { SkylineHostRequestFn }

export type SkylineBuiltinProviderOptions = {
  /** Shared host request transport (`showPicker` / `updatePicker` / `pollPicker`, etc.). */
  hostRequest?: SkylineHostRequestFn
}

const SKYLINE_GESTURE_TAGS = [
  'tap-gesture-handler',
  'double-tap-gesture-handler',
  'long-press-gesture-handler',
  'pan-gesture-handler',
  'horizontal-drag-gesture-handler',
  'vertical-drag-gesture-handler',
  'scale-gesture-handler',
  'force-press-gesture-handler',
] as const

const SKYLINE_GESTURE_PROPS = [
  'tag',
  'nativeView',
  'simultaneousHandlers',
  'waitFor',
  'onGestureEvent',
  'shouldAcceptGesture',
  'shouldResponseOnMove',
  'maxDuration',
  'minDistance',
  'pointers',
  'maxDelay',
  'maxDelta',
  'force',
] as const

const WORKLET_NATIVE_HOST_SYMBOL = Symbol.for('tiny.worklet.nativeHost')

type NativeWorkletEventHost = {
  registerEventBinding?(params: {
    pageId: string
    nodeId: string
    eventName: string
    workletHash: number
    asString: string
    closureJson: string
  }): void
  unregisterEventBinding?(params: {
    pageId: string
    nodeId: string
    eventName: string
  }): void
}

function serializeWorkletEventClosure(closure: Record<string, unknown> | undefined): string {
  if (!closure) return '{}'
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(closure)) {
    if (v && typeof v === 'object' && typeof (v as { __tinySharedId?: unknown }).__tinySharedId === 'number') {
      out[k] = { __tinySharedId: (v as { __tinySharedId: number }).__tinySharedId }
    } else if (typeof v !== 'function') {
      out[k] = v
    }
  }
  return JSON.stringify(out)
}

function registerNativeWorkletEventIfCompiled(
  element: glassEasel.GeneralComponent,
  eventName: string,
  value: unknown,
): void {
  const host = (globalThis as Record<symbol, unknown>)[WORKLET_NATIVE_HOST_SYMBOL] as
    | NativeWorkletEventHost
    | undefined
  if (!host?.registerEventBinding) return
  const backend = element.getBackendElement?.() as { viewId?: string; pageId?: string } | null
  if (!backend?.viewId) return
  const normalized = eventName.replace(/^on-/, 'on').replace(/-/g, '').toLowerCase()
  const canonicalEvent = normalized.includes('gesture') ? 'ongesture' : normalized
  const fn = value as (((...args: unknown[]) => unknown) & {
    __worklet?: boolean
    __workletHash?: number
    asString?: string
    _closure?: Record<string, unknown>
  }) | null
  const pageId = backend.pageId ?? 'page-1'
  if (fn && typeof fn === 'function' && fn.__worklet && typeof fn.asString === 'string') {
    host.registerEventBinding({
      pageId,
      nodeId: backend.viewId,
      eventName: canonicalEvent,
      workletHash: fn.__workletHash ?? 0,
      asString: fn.asString,
      closureJson: serializeWorkletEventClosure(fn._closure),
    })
  } else if (value == null) {
    host.unregisterEventBinding?.({
      pageId,
      nodeId: backend.viewId,
      eventName: canonicalEvent,
    })
  }
}

function camelToKebab(name: string): string {
  return name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)
}

const spaceCache = new WeakMap<
  glassEasel.ComponentSpace,
  {
    table: Map<string, glassEasel.GeneralComponentDefinition>
    hostRequestRef: { current?: SkylineHostRequestFn }
  }
>()

function ensureSkylineBuiltins(
  componentSpace: glassEasel.ComponentSpace,
  hostRequest?: SkylineHostRequestFn,
): Map<string, glassEasel.GeneralComponentDefinition> {
  let cached = spaceCache.get(componentSpace)
  if (cached) {
    if (hostRequest !== undefined) cached.hostRequestRef.current = hostRequest
    return cached.table
  }
  const table = new Map<string, glassEasel.GeneralComponentDefinition>()
  const hostRequestRef: { current?: SkylineHostRequestFn } = { current: hostRequest }
  const register = (tag: string, definition: glassEasel.GeneralComponentDefinition): void => {
    table.set(tag, definition)
  }

  for (const tag of SKYLINE_GESTURE_TAGS) {
    let builder: any = componentSpace
      .defineWithMethodCaller(skylineBuiltinTag(tag))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
    for (const prop of SKYLINE_GESTURE_PROPS) {
      const attrName = camelToKebab(prop)
      builder = builder.property(prop, {
        type: null,
        observer(this: glassEasel.GeneralComponent, nextValue: unknown) {
          const backend = this.getBackendElement?.() as {
            setAttribute?: (name: string, val: unknown) => void
          } | null
          backend?.setAttribute?.(attrName, nextValue)
        },
      })
    }
    builder = builder.lifetime('workletChange', function (
      this: glassEasel.GeneralComponent,
      name: string,
      value: unknown,
    ) {
      const backend = this.getBackendElement?.() as {
        setAttribute?: (attr: string, val: unknown) => void
      } | null
      backend?.setAttribute?.(`worklet:${name}`, value)
      registerNativeWorkletEventIfCompiled(this, name, value)
    })
    register(tag, builder.registerComponent() as glassEasel.GeneralComponentDefinition)
  }

  for (const tag of ['list-builder', 'grid-builder'] as const) {
    register(
      tag,
      componentSpace
        .defineWithMethodCaller(skylineBuiltinTag(tag))
        .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
        .options({ multipleSlots: false, writeIdToDOM: true })
        .property('list', { type: Array, value: [] })
        .property('childCount', {
          type: Number,
          value: 0,
          observer(this: glassEasel.GeneralComponent, v: number) {
            const backend = this.getBackendElement?.() as {
              setAttribute?: (k: string, val: unknown) => void
            } | null
            backend?.setAttribute?.('child-count', v)
          },
        })
        .property('childHeight', {
          type: Number,
          value: 64,
          observer(this: glassEasel.GeneralComponent, v: number) {
            const backend = this.getBackendElement?.() as {
              setAttribute?: (k: string, val: unknown) => void
            } | null
            backend?.setAttribute?.('child-height', v)
          },
        })
        .registerComponent() as glassEasel.GeneralComponentDefinition,
    )
  }

  registerSkylineFormControlComponents(componentSpace, register)
  registerSkylineCoreComponents(componentSpace, register, {
    getHostRequest: () => hostRequestRef.current,
  })
  cached = { table, hostRequestRef }
  spaceCache.set(componentSpace, cached)
  return table
}

/**
 * Host/glue-layer Skyline built-in component provider injected into
 * `bootServiceThread({ builtinComponents })` by Web & iOS host entries.
 *
 * Keeps `@tiny/runtime` completely free of concrete UI component implementations
 * while sharing one cross-platform component library across Web Canvas2D and iOS
 * native `SkylineRenderSurface`.
 */
export function createSkylineBuiltinComponentProvider(
  options: SkylineBuiltinProviderOptions = {},
): BuiltinComponentProvider {
  return {
    attach(componentSpace, using, context) {
      if (context.renderer !== 'skyline') return
      const table = ensureSkylineBuiltins(componentSpace, options.hostRequest)
      for (const [tag, definition] of table) {
        if (!using[tag]) using[tag] = definition
      }
    },
    defaultStyles(context) {
      if (context.renderer !== 'skyline') return []
      return [
        {
          path: '__tiny_skyline_builtin__.wxss',
          content: SKYLINE_BUILTIN_COMPONENT_STYLES,
          scopeId: 0,
        },
      ]
    },
    transformAttribute(tagName, name, value, ctx) {
      if (
        ((tagName === 'image' && name === 'src')
          || ((tagName === 'video' || tagName === 'audio') && name === 'poster')
          || (tagName === 'cover-image' && name === 'src'))
        && typeof value === 'string'
        && value.length > 0
        && ctx.resolveAssetUrl
        && ctx.sourcePath.length > 0
      ) {
        const reference = resolveAssetReference(ctx.sourcePath, value)
        if (reference) {
          const resolved = ctx.resolveAssetUrl(reference.path, { sourcePath: ctx.sourcePath })
          if (resolved) return resolved + reference.suffix
        }
      }
      return value
    },
    onViewEvent({ name, tagName, attributes, element, detail, listenerReturn }) {
      // 1. Keep live typed `<input>` / `<textarea>` value synced for `<form>` submit,
      // and honor WeChat's `bindinput` return-value replacement (string or `{ value }`).
      if (
        name === 'input'
        && (tagName === 'input' || tagName === 'textarea')
        && detail
        && typeof detail === 'object'
        && 'value' in (detail as Record<string, unknown>)
      ) {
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
      // 2. Forward `<list-builder>` / `<grid-builder>` Sliver mount/unmount callbacks.
      if (name === 'slivermount' || name === 'sliverunmount') {
        const comp = element as unknown as {
          triggerEvent?: (ev: string, detail?: unknown) => void
        }
        const evName = name === 'slivermount' ? 'itemmount' : 'itemunmount'
        comp.triggerEvent?.(evName, detail)
      }
      // 3. Forward tap on a rich `<text>` block to a nested `<text bindtap>` child
      // when the outer `<text>` itself has no tap listener (Skyline flattens nested
      // `<text>` runs into one paragraph box).
      if (name === 'tap' && tagName === 'text') {
        const hasTapListener = (el: unknown): boolean => {
          const backend = (el as { getBackendElement?: () => { listeners?: Array<{ type?: string }> } | null })
            ?.getBackendElement?.()
          return Array.isArray(backend?.listeners) && backend.listeners.some((l) => l?.type === 'tap')
        }
        if (!hasTapListener(element)) {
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
      }
      // 4. Invoke Skyline `worklet:ongesture` / `on-gesture-event` handlers on gesture nodes.
      if (name === 'ongesture') {
        const handlerName = attributes.get('worklet:ongesture')
          ?? attributes.get('worklet:on-gesture-event')
          ?? attributes.get('on-gesture-event')
          ?? attributes.get('onGestureEvent')
        if (typeof handlerName === 'string' && handlerName.length > 0) {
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
      }
    },
  }
}
