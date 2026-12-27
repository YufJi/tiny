import type { NativeWorkletHost } from '@tiny-devkit/manifest'
import type { SkylineNativeBackend } from '@tiny-devkit/runtime'
import type { HostGlobal } from './transport'

/** Map a service `pageId` string (e.g. `"page-2"`) consistently to a numeric Rust page ID. */
function parseIosNumericPageId(pageId: string): number {
  const digits = String(pageId).replace(/\D+/g, '')
  const parsed = Number(digits)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1
}

export function createIosNativeWorkletHost(host: HostGlobal): NativeWorkletHost | undefined {
  if (typeof host.__tinyWorkletCreateShared !== 'function') return undefined
  return {
    createShared(initialValue) {
      return Number(host.__tinyWorkletCreateShared?.(JSON.stringify(initialValue ?? 0)) ?? 0)
    },
    getShared(sharedId) {
      const raw = host.__tinyWorkletGetShared?.(sharedId)
      if (!raw) return 0
      try {
        return JSON.parse(raw)
      } catch {
        return 0
      }
    },
    setShared(sharedId, value) {
      host.__tinyWorkletSetShared?.(sharedId, JSON.stringify(value ?? null))
    },
    startAnimation(sharedId, spec) {
      host.__tinyWorkletStartAnim?.(sharedId, JSON.stringify(spec))
    },
    cancelAnimation(sharedId) {
      host.__tinyWorkletCancelAnim?.(sharedId)
    },
    registerStyleMapper(params) {
      return Number(host.__tinyWorkletRegisterMapper?.(
        parseIosNumericPageId(params.pageId),
        params.nodeId,
        params.deps,
        params.workletHash,
        params.asString,
        params.closureJson,
      ) ?? 0)
    },
    unregisterStyleMapper(mapperId) {
      host.__tinyWorkletUnregisterMapper?.(mapperId)
    },
    registerEventBinding(params) {
      host.__tinyWorkletRegisterEventBinding?.(
        parseIosNumericPageId(params.pageId),
        params.nodeId,
        params.eventName,
        params.workletHash,
        params.asString,
        params.closureJson,
      )
    },
    unregisterEventBinding(params) {
      host.__tinyWorkletUnregisterEventBinding?.(
        parseIosNumericPageId(params.pageId),
        params.nodeId,
        params.eventName,
      )
    },
  }
}

export function createIosSkylineNativeBackend(host: HostGlobal): SkylineNativeBackend | undefined {
  if (typeof host.__tinySkylineApplyOps !== 'function') return undefined
  return {
    ensurePage() {},
    destroyPage() {},
    clearStyleSheets(pageId) {
      host.__tinySkylineClearStyles?.(pageId)
    },
    appendSourceStylesheet(pageId, stylePath, content, scopeId = 0) {
      host.__tinySkylineAppendStyle?.(pageId, stylePath, content, scopeId)
    },
    applyOperations(pageId, ops) {
      host.__tinySkylineApplyOps?.(pageId, JSON.stringify(ops))
    },
    flush(pageId) {
      host.__tinySkylineFlush?.(pageId)
    },
  }
}
