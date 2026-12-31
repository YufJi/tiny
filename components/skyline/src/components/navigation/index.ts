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

  const parsePageMetaSizePx = (raw: unknown): number => {
    const str = String(raw ?? '').trim()
    if (!str) return 0
    const rpxMatch = /^(-?\d*\.?\d+)rpx$/i.exec(str)
    if (rpxMatch) {
      const info = ports.getWxApi()?.getSystemInfoSync?.()
      const width = Number(info?.windowWidth ?? 375)
      return (Number(rpxMatch[1]) * width) / 750
    }
    const pxMatch = /^(-?\d*\.?\d+)(px)?$/i.exec(str)
    if (pxMatch) return Number(pxMatch[1])
    return 0
  }

  const syncPageMetaBackground = (comp: glassEasel.GeneralComponent): void => {
    const d = comp.data as Record<string, unknown>
    const bg = String(d.backgroundColor ?? '').trim()
    const top = String(d.backgroundColorTop ?? '').trim()
    const bottom = String(d.backgroundColorBottom ?? '').trim()
    if (bg || top || bottom) {
      ports.getWxApi()?.setBackgroundColor?.({
        ...(bg ? { backgroundColor: bg } : {}),
        ...(top ? { backgroundColorTop: top } : {}),
        ...(bottom ? { backgroundColorBottom: bottom } : {}),
      })
    }
  }

  register(
    'page-meta',
    space
      .defineWithMethodCaller(skylineBuiltinTag('page-meta'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('backgroundTextStyle', {
        type: String,
        value: '',
        observer(style: string) {
          if (style === 'dark' || style === 'light') {
            ports.getWxApi()?.setBackgroundTextStyle?.({ textStyle: style })
          }
        },
      })
      .property('backgroundColor', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent) {
          syncPageMetaBackground(this)
        },
      })
      .property('backgroundColorTop', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent) {
          syncPageMetaBackground(this)
        },
      })
      .property('backgroundColorBottom', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent) {
          syncPageMetaBackground(this)
        },
      })
      .property('rootBackgroundColor', {
        type: String,
        value: '',
        observer(color: string) {
          const trimmed = String(color ?? '').trim()
          if (trimmed) {
            ports.getWxApi()?.setBackgroundColor?.({ backgroundColor: trimmed })
          }
        },
      })
      .property('scrollTop', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          const str = String(nextVal ?? '').trim()
          if (!str) return
          const d = this.data as Record<string, unknown>
          const top = Math.max(0, parsePageMetaSizePx(str))
          const duration = Math.max(0, Number(d.scrollDuration ?? 300) || 0)
          ports.getWxApi()?.pageScrollTo?.({ scrollTop: top, duration })
          const self = this as unknown as {
            _scrollDoneTimer?: ReturnType<typeof setTimeout>
            triggerEvent: (name: string, detail?: Record<string, unknown>) => void
          }
          if (self._scrollDoneTimer) clearTimeout(self._scrollDoneTimer)
          self._scrollDoneTimer = setTimeout(() => {
            self._scrollDoneTimer = undefined
            self.triggerEvent('scrolldone', {})
          }, duration)
        },
      })
      .property('scrollDuration', { type: Number, value: 300 })
      .property('pageStyle', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent, nextStyle: string) {
          const root = (this as unknown as { getOwnerShadowRoot?: () => { getHostNode?: () => { setNodeStyle?: (s: string) => void } } }).getOwnerShadowRoot?.()?.getHostNode?.()
          root?.setNodeStyle?.(String(nextStyle ?? ''))
        },
      })
      .property('rootFontSize', { type: String, value: '' })
      .property('pageFontSize', { type: String, value: '' })
      .property('pageOrientation', {
        type: String,
        value: '',
        observer(orientation: string) {
          const val = String(orientation ?? '').trim()
          if (val === 'portrait' || val === 'landscape' || val === 'auto') {
            void ports.getHostRequest()?.('page.orientation', { orientation: val })?.catch(() => undefined)
          }
        },
      })
      .pageLifetime('resize', function (this: glassEasel.GeneralComponent, size: unknown) {
        const event = (size && typeof size === 'object' && 'size' in (size as Record<string, unknown>))
          ? (size as Record<string, unknown>)
          : { size }
        this.triggerEvent('resize', event)
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        syncPageMetaBackground(this)
        const textStyle = String(d.backgroundTextStyle ?? '')
        if (textStyle === 'dark' || textStyle === 'light') {
          ports.getWxApi()?.setBackgroundTextStyle?.({ textStyle })
        }
        const style = String(d.pageStyle ?? '')
        if (style) {
          const root = (this as unknown as { getOwnerShadowRoot?: () => { getHostNode?: () => { setNodeStyle?: (s: string) => void } } }).getOwnerShadowRoot?.()?.getHostNode?.()
          root?.setNodeStyle?.(style)
        }
      })
      .lifetime('detached', function (this: glassEasel.GeneralComponent) {
        const self = this as unknown as { _scrollDoneTimer?: ReturnType<typeof setTimeout> }
        if (self._scrollDoneTimer) {
          clearTimeout(self._scrollDoneTimer)
          self._scrollDoneTimer = undefined
        }
      })
      .registerComponent(),
  )

  const syncNavBarColor = (comp: glassEasel.GeneralComponent): void => {
    const d = comp.data as Record<string, unknown>
    if (d.frontColor && d.backgroundColor) {
      const duration = Math.max(0, Number(d.colorAnimationDuration ?? 0) || 0)
      const timingFunc = String(d.colorAnimationTimingFunc || 'linear')
      ports.getWxApi()?.setNavigationBarColor?.({
        frontColor: String(d.frontColor),
        backgroundColor: String(d.backgroundColor),
        ...(duration > 0 ? { animation: { duration, timingFunc } } : {}),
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
      .property('colorAnimationDuration', { type: Number, value: 0 })
      .property('colorAnimationTimingFunc', { type: String, value: 'linear' })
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
