import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag } from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'
import { registerNativeWorkletEventIfCompiled } from '../../runtime/worklet-events'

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

export function registerSkylineGestureComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  for (const tag of SKYLINE_GESTURE_TAGS) {
    let builder: any = space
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
}
