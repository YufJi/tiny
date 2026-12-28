import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import {
  collectDescendantBuiltins,
  createSkylineTemplate,
  skylineBuiltinTag,
} from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'

export function registerSkylineLabelComponent(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  register(
    'label',
    space
      .defineWithMethodCaller(skylineBuiltinTag('label'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('for', { type: String, value: '' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        this.addListener('tap', () => {
          ;(this.getMethodCaller?.() as unknown as { _onTap?: () => void })?._onTap?.()
        })
      })
      .methods({
        _onTap(this: glassEasel.GeneralComponent) {
          const targetId = String((this.data as Record<string, unknown>).for ?? '')
          const controls = new Set(['button', 'checkbox', 'radio', 'switch'])
          let target: glassEasel.GeneralComponent | undefined
          if (targetId) {
            const ownerRoot = this.ownerShadowRoot
            const el = ownerRoot?.getElementById?.(targetId)
            const asComp = (el as unknown as {
              asGeneralComponent?: () => glassEasel.GeneralComponent | null
            } | undefined)?.asGeneralComponent?.()
            if (asComp) target = asComp
          }
          if (!target) {
            target = collectDescendantBuiltins(this, controls)[0]
          }
          ;(target?.getMethodCaller?.() as unknown as { _activateFromLabel?: () => void } | undefined)
            ?._activateFromLabel?.()
        },
      })
      .registerComponent(),
  )
}
