import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag } from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'

export function registerSkylineSliverBuilders(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  for (const tag of ['list-builder', 'grid-builder'] as const) {
    register(
      tag,
      space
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
}
