import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag } from '../../runtime/template'
import type { RegisterFn, SkylineComponentPorts } from '../../runtime/types'

export function registerSkylineNavigationComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
  ports: SkylineComponentPorts,
): void {
  register(
    'navigator',
    space
      .defineWithMethodCaller(skylineBuiltinTag('navigator'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('url', { type: String, value: '' })
      .property('openType', { type: String, value: 'navigate' })
      .property('delta', { type: Number, value: 1 })
      .property('hoverClass', {
        type: String,
        value: 'navigator-hover',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('hover-class', String(nextVal || 'navigator-hover'))
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
          .setAttribute?.('hover-class', String(d.hoverClass || 'navigator-hover'))
        this.addListener('tap', () => {
          ;(this.getMethodCaller?.() as unknown as { _onNavigate?: () => void })?._onNavigate?.()
        })
      })
      .methods({
        _onNavigate(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          const url = String(d.url ?? '')
          const openType = String(d.openType || 'navigate')
          const delta = Math.max(1, Number(d.delta ?? 1))
          const wxApi = ports.getWxApi()
          if (!wxApi) return
          if (openType === 'navigateBack') {
            wxApi.navigateBack?.({ delta })
          } else if (url) {
            if (openType === 'redirect') wxApi.redirectTo?.({ url })
            else if (openType === 'switchTab') wxApi.switchTab?.({ url })
            else if (openType === 'reLaunch') wxApi.reLaunch?.({ url })
            else wxApi.navigateTo?.({ url })
          }
        },
      })
      .registerComponent(),
  )

  register(
    'page-meta',
    space
      .defineWithMethodCaller(skylineBuiltinTag('page-meta'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .registerComponent(),
  )

  const syncNavBarColor = (comp: glassEasel.GeneralComponent): void => {
    const d = comp.data as Record<string, unknown>
    if (d.frontColor && d.backgroundColor) {
      ports.getWxApi()?.setNavigationBarColor?.({
        frontColor: String(d.frontColor),
        backgroundColor: String(d.backgroundColor),
      })
    }
  }

  register(
    'navigation-bar',
    space
      .defineWithMethodCaller(skylineBuiltinTag('navigation-bar'))
      .template(createSkylineTemplate(() => {}) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('title', {
        type: String,
        value: '',
        observer(title: string) {
          if (title) ports.getWxApi()?.setNavigationBarTitle?.({ title })
        },
      })
      .property('loading', {
        type: Boolean,
        value: false,
        observer(loading: boolean) {
          const wxApi = ports.getWxApi()
          if (loading) wxApi?.showNavigationBarLoading?.()
          else wxApi?.hideNavigationBarLoading?.()
        },
      })
      .property('frontColor', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent) {
          syncNavBarColor(this)
        },
      })
      .property('backgroundColor', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent) {
          syncNavBarColor(this)
        },
      })
      .registerComponent(),
  )

  register(
    'match-media',
    space
      .defineWithMethodCaller(skylineBuiltinTag('match-media'))
      .template(
        createSkylineTemplate((ctx, d) => {
          ctx.if(d._matched !== false ? 1 : 0, (mc) => {
            if (d._matched !== false) mc.slot()
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _matched: true }))
      .property('minWidth', { type: Number, value: 0 })
      .property('maxWidth', { type: Number, value: 0 })
      .property('width', { type: Number, value: 0 })
      .property('minHeight', { type: Number, value: 0 })
      .property('maxHeight', { type: Number, value: 0 })
      .property('height', { type: Number, value: 0 })
      .property('orientation', { type: String, value: '' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        const info = ports.getWxApi()?.getSystemInfoSync?.()
        const w = Number(info?.windowWidth ?? 375)
        const h = Number(info?.windowHeight ?? 667)
        let ok = true
        if (Number(d.minWidth) > 0 && w < Number(d.minWidth)) ok = false
        if (Number(d.maxWidth) > 0 && w > Number(d.maxWidth)) ok = false
        if (Number(d.width) > 0 && Math.abs(w - Number(d.width)) > 1) ok = false
        if (Number(d.minHeight) > 0 && h < Number(d.minHeight)) ok = false
        if (Number(d.maxHeight) > 0 && h > Number(d.maxHeight)) ok = false
        if (Number(d.height) > 0 && Math.abs(h - Number(d.height)) > 1) ok = false
        const orient = String(d.orientation || '')
        if (orient === 'landscape' && w <= h) ok = false
        if (orient === 'portrait' && w > h) ok = false
        this.setData({ _matched: ok })
      })
      .registerComponent(),
  )
}
