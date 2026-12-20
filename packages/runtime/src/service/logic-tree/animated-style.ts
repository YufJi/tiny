import * as glassEasel from 'glass-easel'
import { ComposedLogicBackendElement } from './composed-backend'

const WORKLET_TRACK_SYMBOL = Symbol.for('tiny.worklet.trackReads')
const WORKLET_SUBSCRIBE_SYMBOL = Symbol.for('tiny.worklet.subscribe')

type TrackedDep = {
  [WORKLET_SUBSCRIBE_SYMBOL]?: (listener: () => void) => () => void
}

type TrackReadsFn = <T>(fn: () => T) => { result: T; deps: Set<TrackedDep> }

/** Convert a camelCase or kebab-case style object into CSS inline declarations. */
export function styleObjectToCssText(styleObj: unknown): string {
  if (typeof styleObj === 'string') return styleObj
  if (!styleObj || typeof styleObj !== 'object') return ''
  const parts: string[] = []
  for (const [key, value] of Object.entries(styleObj as Record<string, unknown>)) {
    if (value === undefined || value === null) continue
    const cssKey = key.startsWith('--')
      ? key
      : key.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)
    parts.push(`${cssKey}: ${String(value)}`)
  }
  return parts.length > 0 ? `${parts.join('; ')};` : ''
}

type ActiveBinding = {
  pageId: string
  selector: string
  elements: glassEasel.Element[]
  unsubscribes: Array<() => void>
}

/**
 * Tracks reactive `applyAnimatedStyle` bindings per page.
 *
 * Mirrors WeChat Skyline's `proxyCreateAnimatedStyle` + `addAnimatedStyle` on
 * Composed pages and `createAnimatedStyleForWeb` on WebView pages.
 */
export class AnimatedStyleController {
  private readonly bindingsByPage = new Map<string, ActiveBinding[]>()

  apply(options: {
    pageId: string
    component: glassEasel.GeneralComponent
    selector: string
    updater: () => unknown
    onUpdate: (pageId: string) => void
    beginPageUpdate?: (pageId: string) => void
    endPageUpdate?: (pageId: string) => void
    callback?: () => void
  }): boolean {
    const {
      pageId,
      component,
      selector,
      updater,
      onUpdate,
      beginPageUpdate,
      endPageUpdate,
      callback,
    } = options
    if (typeof selector !== 'string' || selector.length === 0 || typeof updater !== 'function') {
      return false
    }
    const shadowRoot = component.getShadowRoot?.()
    if (!shadowRoot) return false
    const matched = shadowRoot
      .querySelectorAll(selector)
      .filter((el) => !(el instanceof glassEasel.VirtualNode))
    if (matched.length === 0) {
      callback?.()
      return false
    }

    const applyToNodes = (cssText: string): void => {
      beginPageUpdate?.(pageId)
      try {
        for (const el of matched) {
          const backend = el.getBackendElement?.()
          if (backend instanceof ComposedLogicBackendElement) {
            backend.setAnimatedStyle(cssText)
          } else {
            el.setNodeStyle(cssText, glassEasel.StyleSegmentIndex.ANIMATION_EXTRA)
          }
        }
      } finally {
        endPageUpdate?.(pageId)
      }
    }

    const tracker = (globalThis as Record<symbol, unknown>)[WORKLET_TRACK_SYMBOL] as
      | TrackReadsFn
      | undefined
    const tracked = tracker
      ? tracker(() => updater())
      : { result: updater(), deps: new Set<TrackedDep>() }

    applyToNodes(styleObjectToCssText(tracked.result))
    onUpdate(pageId)

    const unsubscribes: Array<() => void> = []
    const rerun = (): void => {
      const next = updater()
      applyToNodes(styleObjectToCssText(next))
      onUpdate(pageId)
    }
    for (const dep of tracked.deps) {
      const sub = dep[WORKLET_SUBSCRIBE_SYMBOL]
      if (typeof sub === 'function') {
        unsubscribes.push(sub(rerun))
      }
    }

    const list = this.bindingsByPage.get(pageId) ?? []
    list.push({ pageId, selector, elements: matched, unsubscribes })
    this.bindingsByPage.set(pageId, list)
    callback?.()
    return true
  }

  clear(options: {
    pageId: string
    component: glassEasel.GeneralComponent
    selector: string
    properties?: string[]
    onUpdate: (pageId: string) => void
    beginPageUpdate?: (pageId: string) => void
    endPageUpdate?: (pageId: string) => void
    callback?: () => void
  }): boolean {
    const {
      pageId,
      component,
      selector,
      properties,
      onUpdate,
      beginPageUpdate,
      endPageUpdate,
      callback,
    } = options
    const list = this.bindingsByPage.get(pageId)
    if (list) {
      const keep: ActiveBinding[] = []
      for (const binding of list) {
        if (binding.selector === selector && (!properties || properties.length === 0)) {
          for (const unsub of binding.unsubscribes) unsub()
        } else {
          keep.push(binding)
        }
      }
      if (keep.length > 0) this.bindingsByPage.set(pageId, keep)
      else this.bindingsByPage.delete(pageId)
    }

    const shadowRoot = component.getShadowRoot?.()
    if (!shadowRoot) {
      callback?.()
      return false
    }
    const matched = shadowRoot
      .querySelectorAll(selector)
      .filter((el) => !(el instanceof glassEasel.VirtualNode))
    beginPageUpdate?.(pageId)
    try {
      for (const el of matched) {
        const backend = el.getBackendElement?.()
        if (backend instanceof ComposedLogicBackendElement) {
          backend.clearAnimatedStyle(properties)
        } else {
          el.setNodeStyle('', glassEasel.StyleSegmentIndex.ANIMATION_EXTRA)
        }
      }
    } finally {
      endPageUpdate?.(pageId)
    }
    onUpdate(pageId)
    callback?.()
    return matched.length > 0
  }

  releasePage(pageId: string): void {
    const list = this.bindingsByPage.get(pageId)
    if (!list) return
    this.bindingsByPage.delete(pageId)
    for (const binding of list) {
      for (const unsub of binding.unsubscribes) unsub()
    }
  }
}
