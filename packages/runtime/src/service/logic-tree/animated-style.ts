import * as glassEasel from 'glass-easel'
import {
  WORKLET_SYMBOLS,
  getGlobalNativeWorkletHost,
  getGlobalWorkletTrackReads,
  serializeWorkletClosure,
  type CompiledWorkletFn,
  type WorkletTrackedDep,
} from '@tiny-devkit/manifest'
import { ComposedLogicBackendElement } from './composed-backend'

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
  nativeMapperIds?: number[]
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

    const tracker = getGlobalWorkletTrackReads()
    const tracked = tracker
      ? tracker(() => updater())
      : { result: updater(), deps: new Set<WorkletTrackedDep>() }

    applyToNodes(styleObjectToCssText(tracked.result))
    onUpdate(pageId)

    const unsubscribes: Array<() => void> = []
    const nativeMapperIds: number[] = []
    const nativeHost = getGlobalNativeWorkletHost()
    const compiled = updater as CompiledWorkletFn
    const nativeDepIds = [...tracked.deps]
      .map((d) => d.__tinySharedId)
      .filter((id): id is number => typeof id === 'number' && id > 0)

    if (
      nativeHost
      && compiled.__worklet
      && typeof compiled.asString === 'string'
      && nativeDepIds.length > 0
    ) {
      const closureJson = serializeWorkletClosure(compiled._closure)
      for (const el of matched) {
        const backend = el.getBackendElement?.()
        if (backend instanceof ComposedLogicBackendElement && backend.viewId) {
          const mapperId = nativeHost.registerStyleMapper({
            pageId,
            nodeId: backend.viewId,
            deps: nativeDepIds,
            workletHash: compiled.__workletHash ?? 0,
            asString: compiled.asString,
            closureJson,
          })
          if (mapperId > 0) nativeMapperIds.push(mapperId)
        }
      }
    }

    const rerun = (): void => {
      const next = updater()
      applyToNodes(styleObjectToCssText(next))
      onUpdate(pageId)
    }
    if (nativeMapperIds.length === 0) {
      for (const dep of tracked.deps) {
        const sub = dep[WORKLET_SYMBOLS.subscribe]
        if (typeof sub === 'function') {
          unsubscribes.push(sub(rerun))
        }
      }
    }

    const list = this.bindingsByPage.get(pageId) ?? []
    list.push({
      pageId,
      selector,
      elements: matched,
      unsubscribes,
      ...(nativeMapperIds.length > 0 ? { nativeMapperIds } : {}),
    })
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
      const nativeHost = getGlobalNativeWorkletHost()
      for (const binding of list) {
        if (binding.selector === selector && (!properties || properties.length === 0)) {
          for (const unsub of binding.unsubscribes) unsub()
          for (const mid of binding.nativeMapperIds ?? []) {
            nativeHost?.unregisterStyleMapper(mid)
          }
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
    const nativeHost = getGlobalNativeWorkletHost()
    for (const binding of list) {
      for (const unsub of binding.unsubscribes) unsub()
      for (const mid of binding.nativeMapperIds ?? []) {
        nativeHost?.unregisterStyleMapper(mid)
      }
    }
  }
}
