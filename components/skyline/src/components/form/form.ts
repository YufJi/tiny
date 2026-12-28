import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import {
  collectDescendantBuiltins,
  collectDescendantNativeElements,
  createSkylineTemplate,
  skylineBuiltinTag,
} from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'

const FORM_FIELD_TAGS = new Set([
  'switch',
  'slider',
  'checkbox-group',
  'radio-group',
  'picker',
  'picker-view',
])

const NATIVE_FORM_INPUT_TAGS = new Set(['input', 'textarea'])

export function triggerFormSubmit(formComp: glassEasel.GeneralComponent): void {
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

export function triggerFormReset(formComp: glassEasel.GeneralComponent): void {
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

export function registerSkylineFormComponent(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  register(
    'form',
    space
      .defineWithMethodCaller(skylineBuiltinTag('form'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .registerComponent(),
  )
}
