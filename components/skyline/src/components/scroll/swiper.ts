import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag } from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'

type AttrHost = { setAttribute?: (k: string, v: string) => void }

function setHostAttr(comp: glassEasel.GeneralComponent, key: string, value: string): void {
  ;(comp as unknown as AttrHost).setAttribute?.(key, value)
}

export function registerSkylineSwiperComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  // Direct pass-through slot; Rust `skyline-core` lays out every slide to the
  // swiper's slide dimensions and Flutter `RenderNodeKind.swiper` paints & pages
  // them natively at 60/120fps.
  register(
    'swiper-item',
    space
      .defineWithMethodCaller(skylineBuiltinTag('swiper-item'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('itemId', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          setHostAttr(this, 'item-id', String(nextVal ?? ''))
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const itemId = String((this.data as Record<string, unknown>).itemId ?? '')
        if (itemId) setHostAttr(this, 'item-id', itemId)
      })
      .registerComponent(),
  )

  register(
    'swiper',
    space
      .defineWithMethodCaller(skylineBuiltinTag('swiper'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('current', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          setHostAttr(this, 'current', String(Math.max(0, Math.round(Number(nextVal) || 0))))
        },
      })
      .property('autoplay', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          setHostAttr(this, 'autoplay', nextVal ? 'true' : 'false')
        },
      })
      .property('interval', {
        type: Number,
        value: 5000,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          setHostAttr(this, 'interval', String(Math.max(200, Number(nextVal) || 5000)))
        },
      })
      .property('duration', {
        type: Number,
        value: 500,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          setHostAttr(this, 'duration', String(Math.max(0, Number(nextVal) || 500)))
        },
      })
      .property('circular', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          setHostAttr(this, 'circular', nextVal ? 'true' : 'false')
        },
      })
      .property('vertical', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          setHostAttr(this, 'vertical', nextVal ? 'true' : 'false')
        },
      })
      .property('indicatorDots', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          setHostAttr(this, 'indicator-dots', nextVal ? 'true' : 'false')
        },
      })
      .property('indicatorColor', {
        type: String,
        value: 'rgba(0, 0, 0, 0.3)',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          setHostAttr(this, 'indicator-color', String(nextVal || 'rgba(0, 0, 0, 0.3)'))
        },
      })
      .property('indicatorActiveColor', {
        type: String,
        value: '#000000',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          setHostAttr(this, 'indicator-active-color', String(nextVal || '#000000'))
        },
      })
      .property('previousMargin', {
        type: String,
        value: '0px',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          setHostAttr(this, 'previous-margin', String(nextVal || '0px'))
        },
      })
      .property('nextMargin', {
        type: String,
        value: '0px',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          setHostAttr(this, 'next-margin', String(nextVal || '0px'))
        },
      })
      .property('displayMultipleItems', {
        type: Number,
        value: 1,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          setHostAttr(this, 'display-multiple-items', String(Math.max(1, Math.round(Number(nextVal) || 1))))
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        setHostAttr(this, 'current', String(Math.max(0, Math.round(Number(d.current ?? 0) || 0))))
        setHostAttr(this, 'autoplay', d.autoplay ? 'true' : 'false')
        setHostAttr(this, 'interval', String(Math.max(200, Number(d.interval ?? 5000) || 5000)))
        setHostAttr(this, 'duration', String(Math.max(0, Number(d.duration ?? 500) || 500)))
        setHostAttr(this, 'circular', d.circular ? 'true' : 'false')
        setHostAttr(this, 'vertical', d.vertical ? 'true' : 'false')
        setHostAttr(this, 'indicator-dots', d.indicatorDots ? 'true' : 'false')
        setHostAttr(this, 'indicator-color', String(d.indicatorColor || 'rgba(0, 0, 0, 0.3)'))
        setHostAttr(this, 'indicator-active-color', String(d.indicatorActiveColor || '#000000'))
        setHostAttr(this, 'previous-margin', String(d.previousMargin || '0px'))
        setHostAttr(this, 'next-margin', String(d.nextMargin || '0px'))
        setHostAttr(
          this,
          'display-multiple-items',
          String(Math.max(1, Math.round(Number(d.displayMultipleItems ?? 1) || 1))),
        )
      })
      .registerComponent(),
  )
}
