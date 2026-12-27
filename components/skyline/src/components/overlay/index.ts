import * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag } from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'

function syncRootPortalHost(comp: glassEasel.GeneralComponent, enabled: boolean): void {
  const el = comp as unknown as {
    setAttribute?: (k: string, v: string) => void
    toggleNodeClass?: (cls: string, force?: boolean, segment?: number) => void
  }
  el.setAttribute?.('enable', enabled ? 'true' : 'false')
  el.toggleNodeClass?.('wx-root-portal-enabled', enabled, glassEasel.StyleSegmentIndex.TEMP_EXTRA)
}

export function registerSkylineOverlayComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  register(
    'page-container',
    space
      .defineWithMethodCaller(skylineBuiltinTag('page-container'))
      .template(
        createSkylineTemplate((ctx, d) => {
          ctx.if(d.show ? 1 : 0, (sc) => {
            if (!d.show) return
            const pos = String(d.position || 'bottom')
            const round = Boolean(d.round)
            const overlay = d.overlay !== false
            const isRight = pos === 'right'
            const isCenter = pos === 'center'
            const isTop = pos === 'top'
            const dir = isRight ? 'row' : 'column'
            const justify = isTop ? 'flex-start' : (isCenter ? 'center' : 'flex-end')
            const align = isCenter ? 'center' : 'stretch'
            const radius = round
              ? (pos === 'bottom'
                ? '16px 16px 0 0'
                : (isTop ? '0 0 16px 16px' : (isRight ? '16px 0 0 16px' : '16px')))
              : '0'
            const overlayCss = overlay
              ? (String(d.overlayStyle || '').trim() || 'background-color: rgba(0, 0, 0, 0.5);')
              : 'background-color: transparent;'
            const panelStyle = isRight
              ? 'width: 80%; height: 100%; padding: 48px 16px 34px 16px;'
              : isCenter
                ? 'width: 82%; max-width: 320px; padding: 20px 16px;'
                : isTop
                  ? 'width: 100%; padding: 48px 16px 16px 16px;'
                  : 'width: 100%; padding: 16px 16px 34px 16px;'
            const customStyle = String(d.customStyle || '').trim()
            sc.el(
              'view',
              {
                class: 'sky-page-container-mask',
                style: `display: flex; flex-direction: ${dir}; justify-content: ${justify}; align-items: ${align}; ${overlayCss}`,
                on: { tap: '_onOverlayTap' },
              },
              (mask) => {
                mask.el(
                  'view',
                  {
                    style: `background-color: #ffffff; border-radius: ${radius}; box-sizing: border-box; ${panelStyle} ${customStyle}`,
                    catch: { tap: '_noop' },
                  },
                  (panel) => panel.slot(),
                )
              },
            )
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('show', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          if (nextVal) {
            this.triggerEvent('beforeenter', {})
            this.triggerEvent('enter', {})
            this.triggerEvent('afterenter', {})
          } else {
            this.triggerEvent('beforeleave', {})
            this.triggerEvent('leave', {})
            this.triggerEvent('afterleave', {})
          }
        },
      })
      .property('position', { type: String, value: 'bottom' })
      .property('round', { type: Boolean, value: false })
      .property('overlay', { type: Boolean, value: true })
      .property('overlayStyle', { type: String, value: '' })
      .property('customStyle', { type: String, value: '' })
      .methods({
        _onOverlayTap(this: glassEasel.GeneralComponent) {
          this.triggerEvent('clickoverlay', {})
        },
        _noop() {},
      })
      .registerComponent(),
  )

  register(
    'root-portal',
    space
      .defineWithMethodCaller(skylineBuiltinTag('root-portal'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const enable = d.enable !== false
          ctx.if(enable ? 1 : 0, (bc) => {
            if (enable) {
              bc.el(
                'view',
                {
                  attrs: { 'data-portal-content': '1' },
                  style: 'position: fixed; left: 0; top: 0; right: 0; bottom: 0; z-index: 9999;',
                },
                (c) => c.slot(),
              )
            } else {
              bc.slot()
            }
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('enable', {
        type: Boolean,
        value: true,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          syncRootPortalHost(this, nextVal !== false)
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const enable = (this.data as Record<string, unknown>).enable !== false
        syncRootPortalHost(this, enable)
      })
      .registerComponent(),
  )

  register(
    'cover-view',
    space
      .defineWithMethodCaller(skylineBuiltinTag('cover-view'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .registerComponent(),
  )

  register(
    'cover-image',
    space
      .defineWithMethodCaller(skylineBuiltinTag('cover-image'))
      .template(
        createSkylineTemplate((ctx, d) => {
          ctx.el('image', {
            attrs: { src: String(d.src ?? ''), mode: 'scaleToFill' },
            style: 'width: 100%; height: 100%; min-width: 0; min-height: 0;',
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('src', { type: String, value: '' })
      .registerComponent(),
  )
}
