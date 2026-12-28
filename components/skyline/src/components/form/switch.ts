import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag } from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'

export function registerSkylineSwitchComponent(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  register(
    'switch',
    space
      .defineWithMethodCaller(skylineBuiltinTag('switch'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const checked = Boolean(d._checked)
          const disabled = Boolean(d.disabled)
          const isCheckbox = String(d.type || 'switch') === 'checkbox'
          const color = String(d.color || (isCheckbox ? '#09bb07' : '#04be02'))
          ctx.if(isCheckbox ? 1 : 0, (bc) => {
            if (isCheckbox) {
              bc.el(
                'view',
                {
                  class: checked ? 'sky-check-box sky-check-box-checked' : 'sky-check-box',
                  style: disabled ? 'background-color: #e1e1e1;' : '',
                  catch: { tap: '_toggle' },
                },
                (c) => {
                  c.if(checked ? 1 : 0, (cc) => {
                    if (checked) {
                      cc.el(
                        'text',
                        { style: `color: ${disabled ? '#adadad' : color}; font-size: 18px; line-height: 1; font-weight: 700;` },
                        (t) => t.text('✓'),
                      )
                    }
                  })
                },
              )
            } else {
              bc.el('view', { class: 'sky-switch-wrapper' }, (wrap) => {
                wrap.el(
                  'view',
                  {
                    class: checked
                      ? 'sky-switch-input sky-switch-input-checked'
                      : 'sky-switch-input',
                    style: `${checked ? `background-color: ${color}; border-color: ${color};` : ''}${disabled ? ' opacity: 0.3;' : ''}`.trim(),
                    catch: { tap: '_toggle' },
                  },
                  (track) => {
                    track.if(checked ? 0 : 1, (pc) => {
                      if (!checked) pc.el('view', { class: 'sky-switch-pocket' })
                    })
                    track.el('view', {
                      class: checked
                        ? 'sky-switch-thumb sky-switch-thumb-checked'
                        : 'sky-switch-thumb',
                    })
                  },
                )
              })
            }
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _checked: false, _initial: false }))
      .property('checked', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          this.setData({ _checked: Boolean(nextVal) })
        },
      })
      .property('disabled', { type: Boolean, value: false })
      .property('type', { type: String, value: 'switch' })
      .property('color', { type: String, value: '' })
      .property('name', { type: String, value: '' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const init = Boolean((this.data as Record<string, unknown>).checked)
        this.setData({ _checked: init, _initial: init })
      })
      .methods({
        _toggle(this: glassEasel.GeneralComponent) {
          const data = this.data as Record<string, unknown>
          if (data.disabled) return
          const next = !Boolean(data._checked)
          this.setData({ _checked: next })
          this.triggerEvent('change', { value: next })
        },
        _resetField(this: glassEasel.GeneralComponent) {
          this.setData({ _checked: false })
        },
        _activateFromLabel(this: glassEasel.GeneralComponent) {
          ;(this.getMethodCaller?.() as unknown as { _toggle?: () => void })?._toggle?.()
        },
      })
      .registerComponent(),
  )
}
