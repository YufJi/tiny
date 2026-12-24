import type * as glassEasel from '@tiny/runtime/glass-easel'
import { getSkylineSharedBehaviors } from './shared'
import {
  collectDescendantBuiltins,
  collectDescendantNativeElements,
  createSkylineTemplate,
  findAncestorBuiltin,
  skylineBuiltinTag,
} from './template'

type RegisterFn = (tag: string, definition: glassEasel.GeneralComponentDefinition) => void

const FORM_FIELD_TAGS = new Set([
  'switch',
  'slider',
  'checkbox-group',
  'radio-group',
  'picker',
  'picker-view',
])

const NATIVE_FORM_INPUT_TAGS = new Set(['input', 'textarea'])

function triggerFormSubmit(formComp: glassEasel.GeneralComponent): void {
  const values: Record<string, unknown> = {}
  const fields = collectDescendantBuiltins(formComp, FORM_FIELD_TAGS, 'form')
  for (const field of fields) {
    const data = field.data as Record<string, unknown>
    const name = String(data.name ?? '')
    if (!name) continue
    if (field.is === skylineBuiltinTag('switch')) {
      values[name] = Boolean(data._checked)
    } else if (field.is === skylineBuiltinTag('slider')) {
      values[name] = Number(data._value ?? 0)
    } else if (field.is === skylineBuiltinTag('checkbox-group')) {
      const boxes = collectDescendantBuiltins(field, new Set(['checkbox']))
      values[name] = boxes
        .filter((b) => Boolean((b.data as Record<string, unknown>)._checked))
        .map((b) => String((b.data as Record<string, unknown>).value ?? ''))
    } else if (field.is === skylineBuiltinTag('radio-group')) {
      const radios = collectDescendantBuiltins(field, new Set(['radio']))
      const active = radios.find((r) => Boolean((r.data as Record<string, unknown>)._checked))
      values[name] = active ? String((active.data as Record<string, unknown>).value ?? '') : ''
    } else if (field.is === skylineBuiltinTag('picker')) {
      values[name] = data._value ?? data.value ?? ''
    } else if (field.is === skylineBuiltinTag('picker-view')) {
      values[name] = data._value ?? data.value ?? []
    }
  }
  const nativeInputs = collectDescendantNativeElements(formComp, NATIVE_FORM_INPUT_TAGS, 'form')
  for (const el of nativeInputs) {
    const backend = el.getBackendElement?.() as { attributes?: Map<string, unknown> } | null
    const name = String(backend?.attributes?.get('name') ?? '')
    if (!name) continue
    values[name] = String(backend?.attributes?.get('value') ?? '')
  }
  formComp.triggerEvent('submit', { value: values, formId: '' })
}

function triggerFormReset(formComp: glassEasel.GeneralComponent): void {
  const fields = collectDescendantBuiltins(formComp, FORM_FIELD_TAGS, 'form')
  for (const field of fields) {
    const caller = field.getMethodCaller?.() as unknown as { _resetField?: () => void } | undefined
    caller?._resetField?.()
  }
  const nativeInputs = collectDescendantNativeElements(formComp, NATIVE_FORM_INPUT_TAGS, 'form')
  for (const el of nativeInputs) {
    const backend = el.getBackendElement?.() as {
      setAttribute?: (k: string, v: unknown) => void
    } | null
    backend?.setAttribute?.('value', '')
  }
  formComp.triggerEvent('reset', {})
}

const TEMP_EXTRA_STYLE_SEGMENT = 3

type ButtonElement = glassEasel.GeneralComponent & {
  _buttonType?: string
  _buttonSize?: string
  toggleNodeClass?: (classNames: string, force?: boolean, index?: number) => void
}

function buttonTypeClass(type: string): string {
  switch (type) {
    case 'primary': return 'wx-button-type-primary'
    case 'warn': return 'wx-button-type-warn'
    case 'default': return 'wx-button-type-default'
    default: return 'wx-button-type-none'
  }
}

function toggleButtonClass(component: glassEasel.GeneralComponent, className: string, force: boolean): void {
  const el = component as ButtonElement
  el.toggleNodeClass?.(className, force, TEMP_EXTRA_STYLE_SEGMENT)
}

function replaceButtonClass(
  component: glassEasel.GeneralComponent,
  field: '_buttonType' | '_buttonSize',
  nextClass: string,
): void {
  const el = component as ButtonElement
  const prev = el[field]
  if (prev && prev !== nextClass) toggleButtonClass(component, prev, false)
  el[field] = nextClass
  toggleButtonClass(component, nextClass, true)
}

export function registerSkylineFormControlComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  // --- button ---
  // Ported from WeChat Skyline 3.17.5 WARenderContext E("button"): the state is
  // expressed as wx-button-* classes (StyleSegmentIndex.TEMP_EXTRA) toggled by
  // property observers, the template is the slot only, and the UA CSS lives in
  // styles.ts verbatim. Tiny still wraps the slot in .sky-btn-inner because the
  // style engine has no ::before/pseudo-element or background-image support
  // (WeChat draws the loading spinner with button.wx-button-loading::before).
  register(
    'button',
    space
      .defineWithMethodCaller(skylineBuiltinTag('button'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const disabled = Boolean(d.disabled)
          ctx.el(
            'view',
            {
              class: 'sky-btn-inner',
              on: { tap: '_onTap' },
            },
            (c) => {
              c.if(d.loading ? 1 : 0, (lc) => {
                if (d.loading) lc.el('view', { class: 'sky-btn-spinner' })
              })
              c.slot()
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('type', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          replaceButtonClass(this, '_buttonType', buttonTypeClass(String(nextVal ?? '')))
        },
      })
      .property('size', {
        type: String,
        value: 'default',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          replaceButtonClass(
            this,
            '_buttonSize',
            String(nextVal ?? '') === 'mini' ? 'wx-button-size-mini' : 'wx-button-size-normal',
          )
        },
      })
      .property('plain', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          toggleButtonClass(this, 'wx-button-plain', Boolean(nextVal))
        },
      })
      .property('disabled', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          toggleButtonClass(this, 'wx-button-disabled', Boolean(nextVal))
        },
      })
      .property('loading', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          toggleButtonClass(this, 'wx-button-loading', Boolean(nextVal))
        },
      })
      .property('formType', { type: String, value: '' })
      .property('openType', { type: String, value: '' })
      .property('appParameter', { type: String, value: '' })
      .property('launchAppid', { type: String, value: '' })
      .property('withCredentials', { type: Boolean, value: true })
      .property('lang', { type: String, value: 'en' })
      .property('hoverClass', { type: String, value: 'button-hover' })
      .property('hoverStartTime', { type: Number, value: 20 })
      .property('hoverStayTime', { type: Number, value: 70 })
      .property('sessionFrom', { type: String, value: 'wxapp' })
      .property('businessId', { type: String, value: '' })
      .property('sendMessageTitle', { type: String, value: '' })
      .property('sendMessagePath', { type: String, value: '' })
      .property('sendMessageImg', { type: String, value: '' })
      .property('showMessageCard', { type: Boolean, value: false })
      .property('categoryId', { type: Array, value: [] })
      .property('needPhoneNumber', { type: Boolean, value: false })
      .property('activityType', { type: Number, value: 0 })
      .property('phoneNumberNoQuotaToast', { type: Boolean, value: true })
      .property('needShowEntrance', { type: Boolean, value: true })
      .property('entrancePath', { type: String, value: '' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const el = this as ButtonElement
        const data = this.data as Record<string, unknown>
        if (!el._buttonType) el._buttonType = buttonTypeClass(String(data.type ?? ''))
        if (!el._buttonSize) {
          el._buttonSize = String(data.size ?? '') === 'mini' ? 'wx-button-size-mini' : 'wx-button-size-normal'
        }
        toggleButtonClass(this, el._buttonType, true)
        toggleButtonClass(this, el._buttonSize, true)
        // WeChat's button hover behavior lives on the <button> host (hover-class is
        // button-hover by default); the .button-hover.wx-button-* CSS needs both
        // classes on the same node. Put the hover attrs on the host, not the wrapper.
        const anyThis = this as unknown as { setAttribute?: (name: string, value: unknown) => void }
        anyThis.setAttribute?.('hover-class', String(data.hoverClass ?? 'button-hover'))
        anyThis.setAttribute?.('hover-start-time', String(data.hoverStartTime ?? 20))
        anyThis.setAttribute?.('hover-stay-time', String(data.hoverStayTime ?? 70))
      })
      .methods({
        _onTap(this: glassEasel.GeneralComponent) {
          const data = this.data as Record<string, unknown>
          if (data.disabled) return
          const formType = String(data.formType ?? '')
          if (formType === 'submit' || formType === 'reset') {
            const form = findAncestorBuiltin(this, 'form')
            if (form) {
              if (formType === 'submit') triggerFormSubmit(form)
              else triggerFormReset(form)
            }
          }
        },
        _activateFromLabel(this: glassEasel.GeneralComponent) {
          ;(this.getMethodCaller?.() as unknown as { _onTap?: () => void })?._onTap?.()
          this.triggerEvent('tap', {})
        },
      })
      // Shared WeChat-style behaviors (same factories WebView built-ins use):
      // base = hidden/aria/tabindex surface, labelAria = _setAria/_setRelatedLabelAria,
      // labelTarget = labelTap listener contract. Skyline-specific state classes
      // stay in the component definition below.
      .behavior(getSkylineSharedBehaviors(space).base)
      .behavior(getSkylineSharedBehaviors(space).labelAria)
      .behavior(getSkylineSharedBehaviors(space).labelTarget)
      .registerComponent(),
  )

  // --- switch ---
  register(
    'switch',
    space
      .defineWithMethodCaller(skylineBuiltinTag('switch'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const checked = Boolean(d._checked)
          const disabled = Boolean(d.disabled)
          const color = String(d.color || '#04be02')
          const isCheckbox = String(d.type || 'switch') === 'checkbox'
          ctx.if(isCheckbox ? 1 : 0, (bc) => {
            if (isCheckbox) {
              bc.el(
                'view',
                {
                  class: checked ? 'sky-check-box sky-check-box-checked' : 'sky-check-box',
                  on: { tap: '_toggle' },
                },
                (c) => {
                  c.if(checked ? 1 : 0, (cc) => {
                    if (checked) {
                      cc.el('text', { style: `color: ${color}; font-size: 18px; line-height: 1; font-weight: 700;` }, (t) => t.text('✓'))
                    }
                  })
                },
              )
            } else {
              bc.el(
                'view',
                { class: 'sky-switch-wrapper' },
                (wrap) => {
                  wrap.el(
                    'view',
                    {
                      class: checked
                        ? 'sky-switch-input sky-switch-input-checked'
                        : 'sky-switch-input',
                      style: checked
                        ? `background-color: ${color}; border-color: ${color};`
                        : (disabled ? 'opacity: 0.45;' : ''),
                      on: { tap: '_toggle' },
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
                },
              )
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
      .property('color', { type: String, value: '#07c160' })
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

  // --- checkbox-group ---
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

  // --- checkbox ---
  register(
    'checkbox',
    space
      .defineWithMethodCaller(skylineBuiltinTag('checkbox'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const checked = Boolean(d._checked)
          const disabled = Boolean(d.disabled)
          const color = String(d.color || '#09bb07')
          ctx.el(
            'view',
            {
              class: 'sky-check-wrap',
              on: { tap: '_toggle' },
            },
            (c) => {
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
                        { style: `color: ${disabled ? '#adadad' : color}; font-size: 18px; line-height: 1; font-weight: 700;` },
                        (t) => t.text('✓'),
                      )
                    }
                  })
                },
              )
              c.slot()
            },
          )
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

  // --- radio-group ---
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

  // --- radio ---
  register(
    'radio',
    space
      .defineWithMethodCaller(skylineBuiltinTag('radio'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const checked = Boolean(d._checked)
          const disabled = Boolean(d.disabled)
          const color = String(d.color || '#09bb07')
          ctx.el(
            'view',
            {
              class: 'sky-check-wrap',
              on: { tap: '_select' },
            },
            (c) => {
              c.el(
                'view',
                {
                  class: checked ? 'sky-radio-box sky-radio-box-checked' : 'sky-radio-box',
                  style: checked
                    ? `background-color: ${color}; border-color: ${color};`
                    : (disabled ? 'background-color: #e1e1e1;' : ''),
                },
                (inner) => {
                  inner.if(checked ? 1 : 0, (cc) => {
                    if (checked) {
                      cc.el(
                        'text',
                        { style: 'color: #ffffff; font-size: 16px; line-height: 1; font-weight: 700;' },
                        (t) => t.text('✓'),
                      )
                    }
                  })
                },
              )
              c.slot()
            },
          )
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
      .property('color', { type: String, value: '#07c160' })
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

  // --- slider ---
  register(
    'slider',
    space
      .defineWithMethodCaller(skylineBuiltinTag('slider'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const min = Number(d.min ?? 0)
          const max = Math.max(min + 1, Number(d.max ?? 100))
          const val = Math.max(min, Math.min(max, Number(d._value ?? d.value ?? min)))
          const ratio = (val - min) / (max - min)
          const pct = `${(ratio * 100).toFixed(2)}%`
          const activeColor = String(d.activeColor || d.selectedColor || '#1aad19')
          const bgColor = String(d.backgroundColor || d.color || '#e9e9e9')
          const blockSize = Math.max(12, Math.min(28, Number(d.blockSize ?? 28)))
          const blockColor = String(d.blockColor || '#ffffff')
          const disabled = Boolean(d.disabled)

          ctx.el(
            'view',
            {
              class: 'sky-slider-wrap',
              style: disabled ? 'opacity: 0.45;' : '',
            },
            (wrap) => {
              wrap.el(
                'horizontal-drag-gesture-handler',
                {
                  style: 'flex: 1;',
                  attrs: { tag: 'sky-slider-drag', 'on-gesture-event': '_onDrag' },
                },
                (gh) => {
                  gh.el(
                    'view',
                    {
                      class: 'sky-slider-rail',
                      style: `background-color: ${bgColor}; height: 2px; margin: 10px 0;`,
                      on: { tap: '_onTrackTap' },
                    },
                    (rail) => {
                      rail.el('view', {
                        style: `width: ${pct}; height: 2px; border-radius: 6px; background-color: ${activeColor};`,
                      })
                      rail.el('view', {
                        class: 'sky-slider-thumb',
                        style: `left: ${pct}; width: ${blockSize}px; height: ${blockSize}px; margin-left: -${blockSize / 2}px; top: 50%; margin-top: -${blockSize / 2}px; background-color: ${blockColor};`,
                      })
                    },
                  )
                },
              )
              wrap.if(d.showValue ? 1 : 0, (sc) => {
                if (d.showValue) {
                  sc.el('text', { class: 'sky-slider-value' }, (t) => {
                    t.text(String(val))
                  })
                }
              })
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _value: 0, _dragStartValue: 0 }))
      .property('min', { type: Number, value: 0 })
      .property('max', { type: Number, value: 100 })
      .property('step', { type: Number, value: 1 })
      .property('disabled', { type: Boolean, value: false })
      .property('value', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          this.setData({ _value: Number(nextVal) || 0 })
        },
      })
      .property('color', { type: String, value: '#e9e9e9' })
      .property('selectedColor', { type: String, value: '#1aad19' })
      .property('activeColor', { type: String, value: '' })
      .property('backgroundColor', { type: String, value: '' })
      .property('blockSize', { type: Number, value: 28 })
      .property('blockColor', { type: String, value: '#ffffff' })
      .property('showValue', { type: Boolean, value: false })
      .property('name', { type: String, value: '' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const data = this.data as Record<string, unknown>
        this.setData({ _value: Number(data.value ?? data.min ?? 0) })
      })
      .methods({
        _snap(this: glassEasel.GeneralComponent, raw: number): number {
          const d = this.data as Record<string, unknown>
          const min = Number(d.min ?? 0)
          const max = Math.max(min + 1, Number(d.max ?? 100))
          const step = Math.max(0.0001, Number(d.step ?? 1))
          const clamped = Math.max(min, Math.min(max, raw))
          const steps = Math.round((clamped - min) / step)
          return Math.min(max, Number((min + steps * step).toFixed(4)))
        },
        _onTrackTap(
          this: glassEasel.GeneralComponent,
          evt: { detail?: { x?: number }; currentTarget?: { offsetLeft?: number; offsetWidth?: number } },
        ) {
          const d = this.data as Record<string, unknown>
          if (d.disabled) return
          const min = Number(d.min ?? 0)
          const max = Math.max(min + 1, Number(d.max ?? 100))
          const left = Number(evt?.currentTarget?.offsetLeft ?? 0)
          const width = Math.max(1, Number(evt?.currentTarget?.offsetWidth ?? 200))
          const x = Number(evt?.detail?.x ?? left)
          const ratio = Math.max(0, Math.min(1, (x - left) / width))
          const caller = this.getMethodCaller?.() as unknown as { _snap: (n: number) => number }
          const next = caller._snap(min + ratio * (max - min))
          this.setData({ _value: next })
          this.triggerEvent('change', { value: next })
        },
        _onDrag(this: glassEasel.GeneralComponent, detail: { state?: number; translationX?: number }) {
          const d = this.data as Record<string, unknown>
          if (d.disabled) return
          const min = Number(d.min ?? 0)
          const max = Math.max(min + 1, Number(d.max ?? 100))
          if (detail?.state === 1) {
            this.setData({ _dragStartValue: Number(d._value ?? min) })
            return
          }
          const start = Number(d._dragStartValue ?? d._value ?? min)
          const dx = Number(detail?.translationX ?? 0)
          const ratioDelta = dx / 240
          const caller = this.getMethodCaller?.() as unknown as { _snap: (n: number) => number }
          const next = caller._snap(start + ratioDelta * (max - min))
          this.setData({ _value: next })
          if (detail?.state === 2) {
            this.triggerEvent('changing', { value: next })
          } else if (detail?.state === 3) {
            this.triggerEvent('change', { value: next })
          }
        },
        _resetField(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          this.setData({ _value: Number(d.min ?? 0) })
        },
      })
      .registerComponent(),
  )

  // --- form ---
  register(
    'form',
    space
      .defineWithMethodCaller(skylineBuiltinTag('form'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .registerComponent(),
  )

  // --- label ---
  register(
    'label',
    space
      .defineWithMethodCaller(skylineBuiltinTag('label'))
      .template(
        createSkylineTemplate((ctx) => {
          ctx.el(
            'view',
            {
              style: 'display: flex; flex-direction: row; align-items: center; gap: 6px; width: 100%;',
              on: { tap: '_onTap' },
            },
            (c) => c.slot(),
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('for', { type: String, value: '' })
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
