import type { BridgeConnection } from '@tiny-devkit/bridge'
import type { PageBehaviorConfig } from '@tiny-devkit/manifest'
import type { RenderHostEventSource } from './host-events'

export type WebViewPageBehavior = Partial<PageBehaviorConfig> & {
  /** True when the native host owns the pull-down refresh gesture and spinner UI. */
  nativePullDownRefresh?: boolean
}

export type PageBehaviorSource = () => WebViewPageBehavior

/**
 * Translate the render document's real scroll position into mini-program page
 * lifecycle events. The devtool gives every page its own iframe, so this is
 * the page's WebView: `onPageScroll` and `onReachBottom` come from the same
 * scroll container the user manipulates.
 */
export function installPageLifecycleBridge(
  connection: BridgeConnection,
  getBehavior: PageBehaviorSource = () => ({}),
  hostEvents?: RenderHostEventSource,
): () => void {
  let frame = 0
  let scrollAnimFrame = 0
  let lastScrollTop = -1
  let bottomLatched = false
  let pullStartY: number | undefined
  let pulledDown = false
  const pullThreshold = 50

  const readScroll = () => {
    const scrolling = document.scrollingElement as HTMLElement | null
    return {
      scrollTop: Math.max(0, scrolling?.scrollTop ?? window.scrollY ?? 0),
      scrollLeft: Math.max(0, scrolling?.scrollLeft ?? window.scrollX ?? 0),
      scrollHeight: scrolling?.scrollHeight ?? document.documentElement.scrollHeight,
      clientHeight: window.innerHeight,
    }
  }

  const applyDisableScroll = (disabled: boolean) => {
    if (typeof document === 'undefined') return
    const html = document.documentElement
    const body = document.body
    if (disabled) {
      if (html?.style) {
        html.style.overflowY = 'hidden'
        html.style.overscrollBehaviorY = 'none'
      }
      if (body?.style) {
        body.style.overflowY = 'hidden'
        body.style.overscrollBehaviorY = 'none'
      }
    } else {
      if (html?.style) {
        html.style.removeProperty?.('overflow-y')
        html.style.removeProperty?.('overscroll-behavior-y')
      }
      if (body?.style) {
        body.style.removeProperty?.('overflow-y')
        body.style.removeProperty?.('overscroll-behavior-y')
      }
    }
  }

  const queryElementDeep = (rawSelector: string): HTMLElement | null => {
    if (typeof document === 'undefined') return null
    const trimmed = rawSelector.trim()
    if (!trimmed) return null
    if (trimmed.includes('>>>')) {
      const parts = trimmed.split('>>>').map((p) => p.trim()).filter(Boolean)
      let current: ParentNode | null = document
      for (const part of parts) {
        if (!current) return null
        const found: Element | null = current.querySelector(part)
        if (!found) return null
        current = (found as HTMLElement).shadowRoot ?? found
      }
      return current instanceof HTMLElement ? current : null
    }
    const direct = document.querySelector(trimmed)
    if (direct instanceof HTMLElement) return direct
    if (trimmed.startsWith('#') && /^#[A-Za-z_][\w-]*$/.test(trimmed)) {
      const byId = document.getElementById(trimmed.slice(1))
      if (byId instanceof HTMLElement) return byId
    }
    return null
  }

  const resolveScrollTarget = (payload: {
    scrollTop?: unknown
    selector?: unknown
    offsetTop?: unknown
  }): number => {
    const offsetTop = typeof payload.offsetTop === 'number' && Number.isFinite(payload.offsetTop)
      ? payload.offsetTop
      : 0
    if (typeof payload.selector === 'string' && payload.selector.trim().length > 0 && typeof document !== 'undefined') {
      try {
        const el = queryElementDeep(payload.selector)
        if (el) {
          const rect = el.getBoundingClientRect()
          return Math.max(0, readScroll().scrollTop + rect.top + offsetTop)
        }
      } catch {
        // Invalid CSS selector falls back to scrollTop.
      }
    }
    const rawTop = Number(payload.scrollTop ?? 0)
    return Math.max(0, Number.isFinite(rawTop) ? rawTop : 0)
  }

  const cancelScrollAnim = () => {
    if (scrollAnimFrame) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(scrollAnimFrame)
      else clearTimeout(scrollAnimFrame)
      scrollAnimFrame = 0
    }
  }

  const performPageScrollTo = (payload: {
    scrollTop?: unknown
    duration?: unknown
    selector?: unknown
    offsetTop?: unknown
  }) => {
    if (typeof window === 'undefined') return
    cancelScrollAnim()
    const targetTop = resolveScrollTarget(payload)
    const rawDuration = payload.duration === undefined ? 300 : Number(payload.duration)
    const duration = Number.isFinite(rawDuration) ? Math.max(0, rawDuration) : 300
    const startTop = readScroll().scrollTop
    if (duration <= 0 || Math.abs(targetTop - startTop) < 0.5 || typeof requestAnimationFrame !== 'function') {
      window.scrollTo({ top: targetTop, behavior: 'auto' })
      return
    }
    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const step = (now: number) => {
      const elapsed = now - startTime
      const t = Math.min(1, elapsed / duration)
      const eased = 1 - (1 - t) * (1 - t)
      window.scrollTo({ top: startTop + (targetTop - startTop) * eased, behavior: 'auto' })
      if (t < 1) {
        scrollAnimFrame = requestAnimationFrame(step)
      } else {
        scrollAnimFrame = 0
      }
    }
    scrollAnimFrame = requestAnimationFrame(step)
  }

  const initialBehavior = getBehavior()
  if (initialBehavior.disableScroll) applyDisableScroll(true)

  const flush = () => {
    frame = 0
    const bottomThreshold = getBehavior().onReachBottomDistance ?? 50
    const state = readScroll()
    if (state.scrollTop === lastScrollTop) return
    lastScrollTop = state.scrollTop
    connection.sendEvent('page', 'scroll', {
      scrollTop: state.scrollTop,
      scrollLeft: state.scrollLeft,
    })

    const maxScroll = Math.max(0, state.scrollHeight - state.clientHeight)
    const atBottom = maxScroll > 0 && state.scrollTop >= maxScroll - bottomThreshold
    if (atBottom && !bottomLatched) {
      bottomLatched = true
      connection.sendEvent('page', 'reachBottom', {
        scrollTop: state.scrollTop,
        scrollHeight: state.scrollHeight,
      })
    } else if (!atBottom && state.scrollTop < maxScroll - bottomThreshold * 2) {
      bottomLatched = false
    }
  }

  const onScroll = () => {
    if (frame) return
    frame = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(flush)
      : window.setTimeout(flush, 16)
  }

  // A pull-down gesture is the browser/desktop host's visual affordance for
  // onPullDownRefresh. Native mobile hosts own pull-down refresh directly and set
  // `nativePullDownRefresh: true` so the gesture never double-fires.
  const canStartPullDown = (target: EventTarget | null): boolean => {
    const behavior = getBehavior()
    if (behavior.nativePullDownRefresh === true) return false
    if (behavior.enablePullDownRefresh !== true || behavior.disableScroll === true) return false
    if (readScroll().scrollTop > 0) return false
    if (target instanceof HTMLElement) {
      const tag = target.tagName.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable) {
        return false
      }
    }
    return true
  }

  const applyPullOffset = (dy: number) => {
    if (typeof document === 'undefined' || !document.body?.style) return
    if (dy > 0) {
      document.body.style.transition = 'none'
      document.body.style.transform = `translate3d(0, ${Math.round(dy)}px, 0)`
    } else {
      document.body.style.transition = 'transform 180ms ease-out'
      document.body.style.transform = ''
    }
  }

  let mousePullActive = false
  let mousePullDy = 0

  const onTouchStart = (event: TouchEvent) => {
    cancelScrollAnim()
    pulledDown = false
    pullStartY = undefined
    if (event.touches.length !== 1 || !canStartPullDown(event.target)) return
    pullStartY = event.touches[0]!.clientY
  }
  const onTouchMove = (event: TouchEvent) => {
    if (pullStartY === undefined || event.touches.length !== 1) return
    const delta = event.touches[0]!.clientY - pullStartY
    if (delta <= 0 || readScroll().scrollTop > 0) {
      applyPullOffset(0)
      return
    }
    applyPullOffset(Math.min(72, delta * 0.45))
    if (!pulledDown && delta >= pullThreshold) {
      pulledDown = true
      connection.sendEvent('page', 'pullDownRefresh', { distance: delta })
    }
  }
  const onTouchEnd = () => {
    if (pullStartY !== undefined) applyPullOffset(0)
    pullStartY = undefined
  }

  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0) return
    cancelScrollAnim()
    pulledDown = false
    mousePullActive = false
    mousePullDy = 0
    if (!canStartPullDown(event.target)) return
    pullStartY = event.clientY
    mousePullActive = true
  }
  const onMouseMove = (event: MouseEvent) => {
    if (!mousePullActive || pullStartY === undefined) return
    if ((event.buttons & 1) === 0) {
      onMouseUp()
      return
    }
    const delta = event.clientY - pullStartY
    if (delta <= 0 || readScroll().scrollTop > 0) {
      if (mousePullDy > 0) {
        mousePullDy = 0
        applyPullOffset(0)
      }
      return
    }
    mousePullDy = Math.min(72, delta * 0.45)
    applyPullOffset(mousePullDy)
  }
  const onMouseUp = () => {
    if (!mousePullActive) return
    const delta = mousePullDy / 0.45
    mousePullActive = false
    mousePullDy = 0
    pullStartY = undefined
    applyPullOffset(0)
    if (!pulledDown && delta >= pullThreshold && readScroll().scrollTop <= 0) {
      pulledDown = true
      connection.sendEvent('page', 'pullDownRefresh', { distance: delta })
    }
  }

  const unsubHostEvents: Array<() => void> = []
  if (hostEvents) {
    unsubHostEvents.push(
      hostEvents.subscribe('pageScrollTo', (payload) => {
        if (payload && typeof payload === 'object') {
          performPageScrollTo(payload as Record<string, unknown>)
        }
      }),
      hostEvents.subscribe('pageBehavior', (payload) => {
        if (payload && typeof payload === 'object') {
          const data = payload as Record<string, unknown>
          if (typeof data.disableScroll === 'boolean') {
            applyDisableScroll(data.disableScroll)
          }
        }
      }),
    )
  }

  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('touchstart', onTouchStart, { passive: true })
  window.addEventListener('touchmove', onTouchMove, { passive: true })
  window.addEventListener('touchend', onTouchEnd, { passive: true })
  window.addEventListener('touchcancel', onTouchEnd, { passive: true })
  window.addEventListener('mousedown', onMouseDown, { passive: true })
  window.addEventListener('mousemove', onMouseMove, { passive: true })
  window.addEventListener('mouseup', onMouseUp, { passive: true })
  window.addEventListener('mouseleave', onMouseUp, { passive: true })
  return () => {
    cancelScrollAnim()
    applyPullOffset(0)
    for (const unsub of unsubHostEvents) unsub()
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('touchstart', onTouchStart)
    window.removeEventListener('touchmove', onTouchMove)
    window.removeEventListener('touchend', onTouchEnd)
    window.removeEventListener('touchcancel', onTouchEnd)
    window.removeEventListener('mousedown', onMouseDown)
    window.removeEventListener('mousemove', onMouseMove)
    window.removeEventListener('mouseup', onMouseUp)
    window.removeEventListener('mouseleave', onMouseUp)
    if (frame) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
      else clearTimeout(frame)
    }
  }
}

/**
 * Forward `<page-meta><navigation-bar>` DOM updates (`tiny:navigation-bar`)
 * over `tree.hostRequest` so browser, Android, and iOS hosts all update their
 * native navigation bar title, loading spinner, and colors (with animation)
 * consistently.
 */
export function installNavigationBarBridge(connection: BridgeConnection): () => void {
  if (typeof window === 'undefined') return () => {}
  let lastTitle: string | undefined
  let lastLoading: boolean | undefined
  let lastColorKey: string | undefined
  const onNavigationBar = (event: Event): void => {
    const detail = (event as CustomEvent<{
      title?: string
      loading?: boolean
      frontColor?: string
      backgroundColor?: string
      colorAnimationDuration?: number
      colorAnimationTimingFunc?: string
    }>).detail
    if (!detail) return
    if (detail.title && detail.title !== lastTitle) {
      lastTitle = detail.title
      void connection.call('tree', 'hostRequest', {
        method: 'navigation.title',
        payload: { title: detail.title },
      }).catch(() => undefined)
    }
    if (typeof detail.loading === 'boolean' && detail.loading !== lastLoading) {
      lastLoading = detail.loading
      void connection.call('tree', 'hostRequest', {
        method: 'navigation.loading',
        payload: { loading: detail.loading },
      }).catch(() => undefined)
    }
    if (detail.frontColor || detail.backgroundColor) {
      const colorKey = `${detail.frontColor ?? ''}|${detail.backgroundColor ?? ''}`
      if (lastColorKey !== undefined && colorKey !== lastColorKey) {
        const duration = Number(detail.colorAnimationDuration) || 0
        const timingFunc = detail.colorAnimationTimingFunc || 'linear'
        void connection.call('tree', 'hostRequest', {
          method: 'navigation.color',
          payload: {
            frontColor: detail.frontColor ?? '',
            backgroundColor: detail.backgroundColor ?? '',
            ...(duration > 0 ? { animation: { duration, timingFunc } } : {}),
          },
        }).catch(() => undefined)
      }
      lastColorKey = colorKey
    }
  }
  window.addEventListener('tiny:navigation-bar', onNavigationBar)
  return () => {
    window.removeEventListener('tiny:navigation-bar', onNavigationBar)
  }
}

/**
 * Forward `<page-meta>` background/textStyle/orientation updates (`tiny:page-meta`)
 * over `tree.hostRequest` so native iOS/Android hosts synchronize scrollView
 * background colors, refresh indicator text style, and screen orientation.
 */
export function installPageMetaBridge(connection: BridgeConnection): () => void {
  if (typeof window === 'undefined') return () => {}
  let lastBgKey: string | undefined
  let lastTextStyle: string | undefined
  let lastOrientation: string | undefined
  const onPageMeta = (event: Event): void => {
    const detail = (event as CustomEvent<{
      backgroundColor?: string
      backgroundColorTop?: string
      backgroundColorBottom?: string
      backgroundTextStyle?: string
      pageOrientation?: string
    }>).detail
    if (!detail) return
    if (detail.backgroundColor || detail.backgroundColorTop || detail.backgroundColorBottom) {
      const bgKey = `${detail.backgroundColor ?? ''}|${detail.backgroundColorTop ?? ''}|${detail.backgroundColorBottom ?? ''}`
      if (bgKey !== lastBgKey) {
        lastBgKey = bgKey
        void connection.call('tree', 'hostRequest', {
          method: 'page.backgroundColor',
          payload: {
            ...(detail.backgroundColor ? { backgroundColor: detail.backgroundColor } : {}),
            ...(detail.backgroundColorTop ? { backgroundColorTop: detail.backgroundColorTop } : {}),
            ...(detail.backgroundColorBottom ? { backgroundColorBottom: detail.backgroundColorBottom } : {}),
          },
        }).catch(() => undefined)
      }
    }
    if (detail.backgroundTextStyle && detail.backgroundTextStyle !== lastTextStyle) {
      lastTextStyle = detail.backgroundTextStyle
      void connection.call('tree', 'hostRequest', {
        method: 'page.backgroundTextStyle',
        payload: { textStyle: detail.backgroundTextStyle },
      }).catch(() => undefined)
    }
    if (detail.pageOrientation && detail.pageOrientation !== lastOrientation) {
      lastOrientation = detail.pageOrientation
      void connection.call('tree', 'hostRequest', {
        method: 'page.orientation',
        payload: { orientation: detail.pageOrientation },
      }).catch(() => undefined)
    }
  }
  window.addEventListener('tiny:page-meta', onPageMeta)
  return () => {
    window.removeEventListener('tiny:page-meta', onPageMeta)
  }
}
