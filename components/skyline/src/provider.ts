import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import type { BuiltinComponentProvider } from '@tiny-devkit/runtime'
import { registerSkylineFeedbackComponents } from './components/feedback'
import { registerSkylineFormComponents } from './components/form'
import { registerSkylineGestureComponents } from './components/gesture'
import { registerSkylineMediaPlaceholders } from './components/media/placeholders'
import { registerSkylineMovableComponents } from './components/movable'
import { registerSkylineNavigationComponents } from './components/navigation'
import { registerSkylineOverlayComponents } from './components/overlay'
import { registerSkylineRichTextComponent } from './components/rich-text'
import { registerSkylinePickerViewComponents } from './components/scroll/picker-view'
import { registerSkylineSliverBuilders } from './components/scroll/sliver-builders'
import { registerSkylineSwiperComponents } from './components/scroll/swiper'
import { transformSkylineAttribute } from './runtime/asset-transform'
import {
  resolveDefaultWxApi,
  type SkylineComponentPorts,
  type SkylineCreateSelectorQueryFn,
  type SkylineHostRequestFn,
  type SkylineWxApiPort,
} from './runtime/types'
import { handleSkylineViewEvent } from './runtime/view-events'
import { registerNativeWorkletEventIfCompiled } from './runtime/worklet-events'
import { SKYLINE_BUILTIN_COMPONENT_STYLES } from './styles'

export type { SkylineHostRequestFn, SkylineWxApiPort }

export type SkylineBuiltinProviderOptions = {
  /** Shared host request transport (`showPicker` / `updatePicker` / `pollPicker`, etc.). */
  hostRequest?: SkylineHostRequestFn
  /** Optional `wx` API port override (defaults to `globalThis.wx`). */
  wxApi?: SkylineWxApiPort
}

type CachedSpace = {
  table: Map<string, glassEasel.GeneralComponentDefinition>
  hostRequestRef: { current?: SkylineHostRequestFn }
  wxApiRef: { current?: SkylineWxApiPort }
  createSelectorQueryRef: { current?: SkylineCreateSelectorQueryFn }
}

const spaceCache = new WeakMap<glassEasel.ComponentSpace, CachedSpace>()

function ensureSkylineBuiltins(
  componentSpace: glassEasel.ComponentSpace,
  options: SkylineBuiltinProviderOptions,
  createSelectorQuery?: SkylineCreateSelectorQueryFn,
): Map<string, glassEasel.GeneralComponentDefinition> {
  let cached = spaceCache.get(componentSpace)
  if (cached) {
    if (options.hostRequest !== undefined) cached.hostRequestRef.current = options.hostRequest
    if (options.wxApi !== undefined) cached.wxApiRef.current = options.wxApi
    if (createSelectorQuery !== undefined) cached.createSelectorQueryRef.current = createSelectorQuery
    return cached.table
  }
  const table = new Map<string, glassEasel.GeneralComponentDefinition>()
  const hostRequestRef: { current?: SkylineHostRequestFn } = { current: options.hostRequest }
  const wxApiRef: { current?: SkylineWxApiPort } = { current: options.wxApi }
  const createSelectorQueryRef: { current?: SkylineCreateSelectorQueryFn } = {
    current: createSelectorQuery,
  }
  const ports: SkylineComponentPorts = {
    getHostRequest: () => hostRequestRef.current,
    getWxApi: () => wxApiRef.current ?? resolveDefaultWxApi(),
    getCreateSelectorQuery: () => createSelectorQueryRef.current,
  }
  const register = (tag: string, definition: glassEasel.GeneralComponentDefinition): void => {
    table.set(tag, definition)
  }

  registerSkylineGestureComponents(componentSpace, register)
  registerSkylineSliverBuilders(componentSpace, register)
  registerSkylineSwiperComponents(componentSpace, register)
  registerSkylinePickerViewComponents(componentSpace, register, ports)
  registerSkylineFormComponents(componentSpace, register, ports)
  registerSkylineRichTextComponent(componentSpace, register)
  registerSkylineFeedbackComponents(componentSpace, register)
  registerSkylineMovableComponents(componentSpace, register, ports)
  registerSkylineNavigationComponents(componentSpace, register, ports)
  registerSkylineOverlayComponents(componentSpace, register)
  registerSkylineMediaPlaceholders(componentSpace, register)

  cached = { table, hostRequestRef, wxApiRef, createSelectorQueryRef }
  spaceCache.set(componentSpace, cached)
  return table
}

/**
 * Host/glue-layer Skyline built-in component provider injected into
 * `bootServiceThread({ builtinComponents })` by client host entries.
 */
export function createSkylineBuiltinComponentProvider(
  options: SkylineBuiltinProviderOptions = {},
): BuiltinComponentProvider {
  return {
    attach(componentSpace, using, context) {
      if (context.renderer !== 'skyline') return
      const table = ensureSkylineBuiltins(
        componentSpace,
        options,
        context.createSelectorQuery as SkylineCreateSelectorQueryFn | undefined,
      )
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
    transformAttribute: transformSkylineAttribute,
    onViewEvent: handleSkylineViewEvent,
    onWorkletAttribute(element, name, value) {
      const backend = element.getBackendElement?.() as {
        setAttribute?: (attr: string, val: unknown) => void
      } | null
      backend?.setAttribute?.(`worklet:${name}`, value)
      registerNativeWorkletEventIfCompiled(element, name, value)
    },
  }
}
