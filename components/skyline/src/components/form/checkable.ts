import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import {
  collectDescendantBuiltins,
  createSkylineTemplate,
  findAncestorBuiltin,
  skylineBuiltinTag,
} from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'

export function registerSkylineCheckableComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  register(
    'checkbox-group',
    space
      .defineWithMethodCaller(skylineBuiltinTag('checkbox-group'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('name', { type: String, value: '' })
      .methods({
        _notifyCheckboxChange(this: glassEasel.GeneralComponent) {
          const boxes = collectDescendantBuiltins(this, new Set(['checkbox']))
          const values = boxes
            .filter((b) => Boolean((b.data as Record<string, unknown>)._checked))
            .map((b) => String((b.data as Record<string, unknown>).value ?? ''))
          this.triggerEvent('change', { value: values })
        },
        _resetField(this: glassEasel.GeneralComponent) {
          const boxes = collectDescendantBuiltins(this, new Set(['checkbox']))
          for (const b of boxes) b.setData({ _checked: false })
        },
      })
      .registerComponent(),
  )

  register(
    'checkbox',
    space
      .defineWithMethodCaller(skylineBuiltinTag('checkbox'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const checked = Boolean(d._checked)
          const disabled = Boolean(d.disabled)
          const color = String(d.color || '#09bb07')
          ctx.el('view', { class: 'sky-check-wrap', catch: { tap: '_toggle' } }, (c) => {
            c.el(
              'view',
              {
                class: checked ? 'sky-check-box sky-check-box-checked' : 'sky-check-box',
                style: disabled ? 'background-color: #e1e1e1;' : '',
              },
              (inner) => {
                inner.if(checked ? 1 : 0, (cc) => {
                  if (checked) {
                    cc.el(
                      'text',
                      { style: `font-family: weui; color: ${disabled ? '#adadad' : color}; font-size: 16px; line-height: 1;` },
                      (t) => t.text('\uEA08'),
                    )
                  }
                })
              },
            )
            c.slot()
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _checked: false }))
      .property('value', { type: String, value: '' })
      .property('checked', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          this.setData({ _checked: Boolean(nextVal) })
        },
      })
      .property('disabled', { type: Boolean, value: false })
      .property('color', { type: String, value: '#09bb07' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        this.setData({ _checked: Boolean((this.data as Record<string, unknown>).checked) })
      })
      .methods({
        _toggle(this: glassEasel.GeneralComponent) {
          const data = this.data as Record<string, unknown>
          if (data.disabled) return
          const next = !Boolean(data._checked)
          this.setData({ _checked: next })
          const group = findAncestorBuiltin(this, 'checkbox-group')
          ;(group?.getMethodCaller?.() as unknown as { _notifyCheckboxChange?: () => void } | undefined)
            ?._notifyCheckboxChange?.()
        },
        _activateFromLabel(this: glassEasel.GeneralComponent) {
          ;(this.getMethodCaller?.() as unknown as { _toggle?: () => void })?._toggle?.()
        },
      })
      .registerComponent(),
  )

  register(
    'radio-group',
    space
      .defineWithMethodCaller(skylineBuiltinTag('radio-group'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('name', { type: String, value: '' })
      .methods({
        _selectRadio(this: glassEasel.GeneralComponent, selected: glassEasel.GeneralComponent) {
          const radios = collectDescendantBuiltins(this, new Set(['radio']))
          for (const radio of radios) {
            radio.setData({ _checked: radio === selected })
          }
          const value = String((selected.data as Record<string, unknown>).value ?? '')
          this.triggerEvent('change', { value })
        },
        _resetField(this: glassEasel.GeneralComponent) {
          const radios = collectDescendantBuiltins(this, new Set(['radio']))
          for (const radio of radios) radio.setData({ _checked: false })
        },
      })
      .registerComponent(),
  )

  register(
    'radio',
    space
      .defineWithMethodCaller(skylineBuiltinTag('radio'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const checked = Boolean(d._checked)
          const disabled = Boolean(d.disabled)
          const color = String(d.color || '#09bb07')
          ctx.el('view', { class: 'sky-check-wrap', catch: { tap: '_select' } }, (c) => {
            c.el(
              'view',
              {
                class: checked ? 'sky-radio-box sky-radio-box-checked' : 'sky-radio-box',
                style: disabled
                  ? 'background-color: #e1e1e1; border-color: #d1d1d1;'
                  : (checked ? `background-color: ${color}; border-color: ${color};` : ''),
              },
              (inner) => {
                inner.if(checked ? 1 : 0, (cc) => {
                  if (checked) {
                    cc.el(
                      'text',
                      { style: `font-family: weui; color: ${disabled ? '#adadad' : '#ffffff'}; font-size: 14px; line-height: 1;` },
                      (t) => t.text('\uEA08'),
                    )
                  }
                })
              },
            )
            c.slot()
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _checked: false }))
      .property('value', { type: String, value: '' })
      .property('checked', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          this.setData({ _checked: Boolean(nextVal) })
        },
      })
      .property('disabled', { type: Boolean, value: false })
      .property('color', { type: String, value: '#09bb07' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        this.setData({ _checked: Boolean((this.data as Record<string, unknown>).checked) })
      })
      .methods({
        _select(this: glassEasel.GeneralComponent) {
          const data = this.data as Record<string, unknown>
          if (data.disabled) return
          const group = findAncestorBuiltin(this, 'radio-group')
          if (group) {
            ;(group.getMethodCaller?.() as unknown as {
              _selectRadio?: (r: glassEasel.GeneralComponent) => void
            } | undefined)?._selectRadio?.(this)
          } else {
            this.setData({ _checked: true })
          }
        },
        _activateFromLabel(this: glassEasel.GeneralComponent) {
          ;(this.getMethodCaller?.() as unknown as { _select?: () => void })?._select?.()
        },
      })
      .registerComponent(),
  )
}
