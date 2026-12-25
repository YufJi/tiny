import type * as glassEasel from '@tiny/runtime/glass-easel'
import { resolveAssetReference } from '@tiny/manifest'
import type { BuiltinComponentProvider } from '@tiny/runtime'
import { registerSkylineCoreComponents } from './components'
import { registerSkylineFormControlComponents } from './form-controls'
import { SKYLINE_BUILTIN_COMPONENT_STYLES } from './styles'
import { createSkylineTemplate, skylineBuiltinTag } from './template'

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

function camelToKebab(name: string): string {
  return name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)
}

const spaceCache = new WeakMap<
  glassEasel.ComponentSpace,
  Map<string, glassEasel.GeneralComponentDefinition>
>()

function ensureSkylineBuiltins(
  componentSpace: glassEasel.ComponentSpace,
): Map<string, glassEasel.GeneralComponentDefinition> {
  let table = spaceCache.get(componentSpace)
  if (table) return table
  table = new Map<string, glassEasel.GeneralComponentDefinition>()
  const register = (tag: string, definition: glassEasel.GeneralComponentDefinition): void => {
    table!.set(tag, definition)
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
    })
    register(tag, builder.registerComponent() as glassEasel.GeneralComponentDefinition)
  }

  registerSkylineFormControlComponents(componentSpace, register)
  registerSkylineCoreComponents(componentSpace, register)
  spaceCache.set(componentSpace, table)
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
export function createSkylineBuiltinComponentProvider(): BuiltinComponentProvider {
  return {
    attach(componentSpace, using, context) {
      if (context.renderer !== 'skyline') return
      const table = ensureSkylineBuiltins(componentSpace)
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
        tagName === 'image'
        && name === 'src'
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
    onViewEvent({ name, tagName, attributes, element, detail }) {
      // 1. Keep live typed `<input>` / `<textarea>` value synced for `<form>` submit.
      if (
        name === 'input'
        && (tagName === 'input' || tagName === 'textarea')
        && detail
        && typeof detail === 'object'
        && 'value' in (detail as Record<string, unknown>)
      ) {
        attributes.set('value', (detail as Record<string, unknown>).value)
      }
      // 2. Invoke Skyline `worklet:ongesture` / `on-gesture-event` handlers on gesture nodes.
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
