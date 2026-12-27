import * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { getSkylineSharedBehaviors } from '../../runtime/shared-behaviors'
import {
  createSkylineTemplate,
  findAncestorBuiltin,
  skylineBuiltinTag,
} from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'
import { triggerFormReset, triggerFormSubmit } from './form'

const BUTTON_OPEN_TYPE_EVENTS: Record<string, string> = {
  contact: 'contact',
  share: 'share',
  getPhoneNumber: 'getphonenumber',
  getRealtimePhoneNumber: 'getrealtimephonenumber',
  getUserInfo: 'getuserinfo',
  openSetting: 'opensetting',
  launchApp: 'launchapp',
  chooseAvatar: 'chooseavatar',
  agreePrivacyAuthorization: 'agreeprivacyauthorization',
  subscribe: 'subscribe',
  realnameAuth: 'realnameauth',
  getRealnameAuthInfo: 'getrealnameauthinfo',
  feedback: 'feedback',
}

type ButtonElement = glassEasel.GeneralComponent & {
  _buttonType?: string
  _buttonSize?: string
  _longTapFired?: boolean
  toggleNodeClass?: (classNames: string, force?: boolean, index?: number) => void
  setAttribute?: (name: string, value: unknown) => void
  removeAttribute?: (name: string) => void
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
  el.toggleNodeClass?.(className, force, glassEasel.StyleSegmentIndex.TEMP_EXTRA)
}

function mirrorBoolAttr(component: glassEasel.GeneralComponent, name: string, active: boolean): void {
  const el = component as ButtonElement
  if (active) el.setAttribute?.(name, 'true')
  else el.removeAttribute?.(name)
}

function syncButtonHoverAttrs(component: glassEasel.GeneralComponent): void {
  const el = component as ButtonElement
  const data = component.data as Record<string, unknown>
  const disabled = Boolean(data.disabled)
  const rawHoverClass = String(data.hoverClass ?? 'button-hover')
  el.setAttribute?.('hover-class', disabled ? 'none' : (rawHoverClass || 'button-hover'))
  el.setAttribute?.('hover-start-time', String(data.hoverStartTime ?? 20))
  el.setAttribute?.('hover-stay-time', String(data.hoverStayTime ?? 70))
  mirrorBoolAttr(component, 'hover-stop-propagation', Boolean(data.hoverStopPropagation))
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

/**
 * Ported from WeChat Skyline 3.17.5 WARenderContext E("button"): state is
 * expressed as wx-button-* classes (`StyleSegmentIndex.TEMP_EXTRA`), the
 * template is a pure `<slot/>`, and the loading spinner is rendered via
 * `button.wx-button-loading::before` + `@keyframes`.
 */
export function registerSkylineButtonComponent(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  const shared = getSkylineSharedBehaviors(space)
  register(
    'button',
    space
      .defineWithMethodCaller(skylineBuiltinTag('button'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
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
          const active = Boolean(nextVal)
          toggleButtonClass(this, 'wx-button-plain', active)
          mirrorBoolAttr(this, 'plain', active)
        },
      })
      .property('disabled', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          const active = Boolean(nextVal)
          toggleButtonClass(this, 'wx-button-disabled', active)
          mirrorBoolAttr(this, 'disabled', active)
          syncButtonHoverAttrs(this)
        },
      })
      .property('loading', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          const active = Boolean(nextVal)
          toggleButtonClass(this, 'wx-button-loading', active)
          mirrorBoolAttr(this, 'loading', active)
        },
      })
      .property('formType', { type: String, value: '' })
      .property('openType', { type: String, value: '' })
      .property('appParameter', { type: String, value: '' })
      .property('launchAppid', { type: String, value: '' })
      .property('withCredentials', { type: Boolean, value: true })
      .property('lang', { type: String, value: 'en' })
      .property('hoverClass', {
        type: String,
        value: 'button-hover',
        observer(this: glassEasel.GeneralComponent) {
          syncButtonHoverAttrs(this)
        },
      })
      .property('hoverStartTime', {
        type: Number,
        value: 20,
        observer(this: glassEasel.GeneralComponent) {
          syncButtonHoverAttrs(this)
        },
      })
      .property('hoverStayTime', {
        type: Number,
        value: 70,
        observer(this: glassEasel.GeneralComponent) {
          syncButtonHoverAttrs(this)
        },
      })
      .property('hoverStopPropagation', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent) {
          syncButtonHoverAttrs(this)
        },
      })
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
        mirrorBoolAttr(this, 'plain', Boolean(data.plain))
        mirrorBoolAttr(this, 'disabled', Boolean(data.disabled))
        mirrorBoolAttr(this, 'loading', Boolean(data.loading))
        syncButtonHoverAttrs(this)
        ;(this as unknown as { _setAria?: (role: string) => void })._setAria?.('button')
        this.addListener('tap', (event: glassEasel.ShadowedEvent<unknown>) => {
          const d = this.data as Record<string, unknown>
          if (d.disabled) {
            event?.stopPropagation?.()
            return
          }
          ;(this.getMethodCaller?.() as unknown as { _onTap?: (evt?: unknown) => void })?._onTap?.(event)
        })
        this.addListener('longpress', (event: glassEasel.ShadowedEvent<unknown>) => {
          const d = this.data as Record<string, unknown>
          if (d.disabled) return
          el._longTapFired = true
          const detail = (event?.detail ?? {}) as { x?: unknown; y?: unknown }
          this.triggerEvent(
            'longtap',
            { x: Number(detail.x ?? 0), y: Number(detail.y ?? 0) },
            { bubbles: true, composed: true },
          )
        })
      })
      .methods({
        _onTap(this: glassEasel.GeneralComponent) {
          const el = this as ButtonElement
          if (el._longTapFired) {
            el._longTapFired = false
            return
          }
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
          const openType = String(data.openType ?? '')
          if (openType !== '') {
            const errMsg = `${openType}:fail not supported by the Tiny runtime`
            const eventName = BUTTON_OPEN_TYPE_EVENTS[openType]
            if (eventName) {
              this.triggerEvent(eventName, { errMsg }, { bubbles: true, composed: true })
            }
            this.triggerEvent('error', { errMsg }, { bubbles: true, composed: true })
          }
        },
        handleLabelTap(this: glassEasel.GeneralComponent) {
          const data = this.data as Record<string, unknown>
          if (data.disabled) return
          ;(this.getMethodCaller?.() as unknown as { _onTap?: () => void })?._onTap?.()
          this.triggerEvent('tap', {}, { bubbles: true, composed: true })
        },
        _activateFromLabel(this: glassEasel.GeneralComponent) {
          ;(this.getMethodCaller?.() as unknown as { handleLabelTap?: () => void })?.handleLabelTap?.()
        },
      })
      .behavior(shared.base)
      .behavior(shared.labelAria)
      .behavior(shared.labelTarget)
      .registerComponent(),
  )
}
