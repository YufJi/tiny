import type { HostApiHandlers, StorageValues, SyncApiHandlers, SystemInfo } from '@tiny-devkit/api'
import {
  createAudioHandlers,
  createDeviceHandlers,
  createEnvHandlers,
  createFileSystemHandlers,
  createKeyboardHandlers,
  createMediaHandlers,
  createNetworkHandlers,
  createPageIntrospectionHandlers,
  createRecorderHandlers,
  createScanHandlers,
  createSensorHandlers,
  createSocketHandlers,
  createTempFileRegistry,
  createWorkerHandlers,
  pickFiles,
} from '@tiny-devkit/host-web'
import { createTinyWebOverlay } from './overlay'
import type { TinyWebIdentity } from './types'

export type TinyWebHandlerOptions = {
  appId: string
  container: HTMLElement
  storage: StorageValues
  onStorageChange: () => void
  getSystemInfo: () => SystemInfo
  emitGlobalEvent: (name: string, payload?: unknown) => void
  scrollActivePage: (scrollTop: number, behavior: 'auto' | 'smooth') => boolean
  resolveWorkerUrl: (workerPath: string) => string
  identity?: TinyWebIdentity
  onNavigationTitle?: (title: string) => void
}

export type TinyWebHandlers = {
  apiHandlers: HostApiHandlers
  syncApiHandlers: SyncApiHandlers
  dispose: () => void
}

/**
 * Batteries-included Web host APIs.
 *
 * The map mirrors the handlers the engine advertises: every key present here
 * becomes a capability, and a host override replaces rather than augments it.
 * APIs the SDK cannot honestly provide (page chrome, share UI) are deliberately
 * absent instead of returning a fake `ok`.
 */
export function createTinyWebHandlers(options: TinyWebHandlerOptions): TinyWebHandlers {
  const identity = options.identity ?? {}
  const authSetting: Record<string, boolean> = { ...identity.authSetting }
  const tempFiles = createTempFileRegistry()
  const fileSystem = createFileSystemHandlers({ registry: tempFiles })
  const env = createEnvHandlers()
  const overlay = createTinyWebOverlay(options.container)
  const emitGlobalEvent = options.emitGlobalEvent
  const storageHandlers = createStorageHandlers(options.storage, options.onStorageChange)
  const userInfo = {
    nickName: 'Tiny User',
    avatarUrl: '',
    gender: 0,
    country: '',
    province: '',
    city: '',
    language: 'zh_CN',
    ...identity.userInfo,
  }

  const apiHandlers: HostApiHandlers = {
    'keyboard.hide': () => ({ errMsg: 'hideKeyboard:ok' }),
    'system.info': () => options.getSystemInfo(),
    'network.request': (params) => request(params),
    'network.type': () => ({ networkType: networkType(), errMsg: 'getNetworkType:ok' }),
    'battery.get': () => batteryInfo(),
    'clipboard.set': (params) => setClipboard(String(params.data ?? '')),
    'clipboard.get': () => getClipboard(),
    'device.vibrate': (params) => vibrate(Number(params.duration ?? 15)),
    'page.scrollTo': (params) => {
      if (params.selector !== undefined) {
        return { errMsg: 'pageScrollTo:fail selector is not supported by the web host' }
      }
      const scrollTop = Number(params.scrollTop ?? 0)
      if (!Number.isFinite(scrollTop)) {
        return { errMsg: 'pageScrollTo:fail invalid scrollTop' }
      }
      const smooth = Number(params.duration ?? 0) > 0
      return options.scrollActivePage(Math.max(0, scrollTop), smooth ? 'smooth' : 'auto')
        ? { errMsg: 'pageScrollTo:ok' }
        : { errMsg: 'pageScrollTo:fail no active page' }
    },
    ...createMediaHandlers({ registry: tempFiles, pick: pickFiles }),
    ...createNetworkHandlers({ registry: tempFiles }),
    ...fileSystem,
    ...env,
    ...createPageIntrospectionHandlers(),
    ...createKeyboardHandlers({ emit: emitGlobalEvent }),
    ...createScanHandlers(),
    ...createSensorHandlers({ emit: emitGlobalEvent }),
    ...createDeviceHandlers({ emit: emitGlobalEvent }),
    ...createAudioHandlers({ emit: emitGlobalEvent }),
    ...createSocketHandlers({ emit: emitGlobalEvent }),
    ...createRecorderHandlers({ emit: emitGlobalEvent, registry: tempFiles }),
    ...createWorkerHandlers({
      resolveWorkerUrl: options.resolveWorkerUrl,
      emit: emitGlobalEvent,
    }),
    'system.setting': () => ({
      bluetoothEnabled: false,
      locationEnabled: typeof navigator !== 'undefined' && 'geolocation' in navigator,
      wifiEnabled: false,
      errMsg: 'getSystemSetting:ok',
    }),
    'update.check': () => ({ hasUpdate: false, errMsg: 'checkForUpdate:ok' }),
    'identity.checkSession': () => ({ errMsg: 'checkSession:ok' }),
    'identity.authorize': (params) => {
      const scope = String(params.scope ?? '')
      if (!scope) return { errMsg: 'authorize:fail invalid scope' }
      authSetting[scope] = true
      return { errMsg: 'authorize:ok' }
    },
    'settings.get': () => ({ authSetting: { ...authSetting }, errMsg: 'getSetting:ok' }),
    'settings.open': () => ({ authSetting: { ...authSetting }, errMsg: 'openSetting:ok' }),
    'login': () => ({ code: identity.code ?? createLoginCode(), errMsg: 'login:ok' }),
    'profile.get': () => ({
      userInfo: { ...userInfo },
      rawData: JSON.stringify(userInfo),
      signature: 'mock-signature',
      encryptedData: '',
      iv: '',
      errMsg: 'getUserProfile:ok',
    }),
    'toast.show': (params) => overlay.showToast(params),
    'ui.toast': (params) => overlay.showToast(params),
    'ui.hideToast': () => overlay.hideToast(),
    'ui.loading': (params) => overlay.showLoading(params),
    'ui.hideLoading': () => overlay.hideLoading(),
    'ui.modal': (params) => overlay.showModal(params),
    'ui.actionSheet': (params) => overlay.showActionSheet(params),
    ...(options.onNavigationTitle
      ? {
          'navigation.title': (params: Record<string, unknown>) => {
            options.onNavigationTitle?.(String(params.title ?? ''))
            return { errMsg: 'setNavigationBarTitle:ok' }
          },
        }
      : {}),
    ...storageHandlers,
  }

  const syncApiHandlers: SyncApiHandlers = {
    'system.info': () => options.getSystemInfo(),
    'account.info': () => ({
      miniProgram: {
        appId: options.appId,
        envVersion: identity.envVersion ?? 'develop',
        version: '0.0.0',
      },
      plugin: {},
    }),
    ...storageHandlers,
    ...fileSystem,
    ...env,
  }

  return {
    apiHandlers,
    syncApiHandlers,
    dispose() {
      overlay.dispose()
    },
  }
}

async function request(params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const url = String(params.url ?? '')
  if (!url) throw new Error('request:fail url is required')
  const method = String(params.method ?? 'GET').toUpperCase()
  const headers = (params.header ?? {}) as Record<string, string>
  const timeout = Number(params.timeout ?? 60_000)
  const controller = typeof AbortController === 'undefined' ? undefined : new AbortController()
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : undefined
  try {
    let requestUrl = url
    let body: BodyInit | undefined
    if (method === 'GET' && params.data && typeof params.data === 'object') {
      const query = new URLSearchParams()
      for (const [key, value] of Object.entries(params.data as Record<string, unknown>)) {
        query.set(key, String(value))
      }
      requestUrl += (requestUrl.includes('?') ? '&' : '?') + query.toString()
    } else if (params.data !== undefined) {
      body = typeof params.data === 'string' ? params.data : JSON.stringify(params.data)
      if (!headers['content-type'] && !headers['Content-Type']) headers['content-type'] = 'application/json'
    }
    const response = await fetch(requestUrl, {
      method,
      headers,
      body,
      signal: controller?.signal,
    })
    const contentType = response.headers.get('content-type') ?? ''
    const dataType = String(params.dataType ?? 'json')
    let data: unknown
    if (params.responseType === 'arraybuffer') {
      data = Array.from(new Uint8Array(await response.arrayBuffer()))
    } else if (dataType === 'json' || contentType.includes('application/json')) {
      const text = await response.text()
      try {
        data = text ? JSON.parse(text) : null
      } catch {
        data = text
      }
    } else {
      data = await response.text()
    }
    const header: Record<string, string> = {}
    response.headers.forEach((value, key) => { header[key] = value })
    return {
      statusCode: response.status,
      header,
      data,
      errMsg: 'request:ok',
    }
  } catch (error) {
    const message = error instanceof Error && error.name === 'AbortError'
      ? 'request:fail timeout'
      : `request:fail ${error instanceof Error ? error.message : String(error)}`
    throw new Error(message)
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function networkType(): string {
  if (typeof navigator === 'undefined' || navigator.onLine === false) return 'none'
  const connection = (navigator as Navigator & { connection?: { type?: string; effectiveType?: string } }).connection
  const raw = connection?.type ?? connection?.effectiveType ?? 'wifi'
  if (raw === 'none' || raw === 'offline') return 'none'
  if (raw === 'wifi' || raw === 'ethernet') return 'wifi'
  if (raw.includes('4g')) return '4g'
  if (raw.includes('3g')) return '3g'
  if (raw.includes('2g')) return '2g'
  return 'wifi'
}

async function batteryInfo(): Promise<Record<string, unknown>> {
  const getBattery = (navigator as Navigator & {
    getBattery?: () => Promise<{ level: number; charging: boolean }>
  } | undefined)?.getBattery
  if (typeof getBattery === 'function') {
    const battery = await getBattery.call(navigator)
    return {
      level: Math.round(battery.level * 100),
      isCharging: battery.charging,
      errMsg: 'getBatteryInfo:ok',
    }
  }
  return { level: 100, isCharging: true, errMsg: 'getBatteryInfo:ok' }
}

async function setClipboard(data: string): Promise<Record<string, unknown>> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(data)
  } else if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea')
    textarea.value = data
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    document.execCommand('copy')
    textarea.remove()
  }
  return { errMsg: 'setClipboardData:ok' }
}

async function getClipboard(): Promise<Record<string, unknown>> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
    throw new Error('getClipboardData:fail clipboard unavailable')
  }
  return { data: await navigator.clipboard.readText(), errMsg: 'getClipboardData:ok' }
}

function vibrate(duration: number): Record<string, unknown> {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(Math.max(1, duration))
  }
  return { errMsg: 'vibrateShort:ok' }
}

function createLoginCode(): string {
  return `tiny-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function createStorageHandlers(
  storage: StorageValues,
  onChange: () => void,
): Record<string, (params: Record<string, unknown>) => unknown> {
  const keyList = (params: Record<string, unknown>): string[] => (
    Array.isArray(params.keyList) ? params.keyList.map(String) : []
  )
  const kvList = (params: Record<string, unknown>): Array<{ key: string; value: unknown }> => (
    Array.isArray(params.kvList)
      ? params.kvList.map((entry) => {
        const item = (entry ?? {}) as { key?: unknown; value?: unknown }
        return { key: String(item.key), value: item.value }
      })
      : []
  )
  return {
    'storage.get': (params) => ({ value: storage[String(params.key)] }),
    'storage.set': (params) => {
      storage[String(params.key)] = params.value
      onChange()
      return { errMsg: 'setStorageSync:ok' }
    },
    'storage.remove': (params) => {
      delete storage[String(params.key)]
      onChange()
      return { errMsg: 'removeStorageSync:ok' }
    },
    'storage.clear': () => {
      for (const key of Object.keys(storage)) delete storage[key]
      onChange()
      return { errMsg: 'clearStorageSync:ok' }
    },
    'storage.info': () => ({
      keys: Object.keys(storage),
      currentSize: JSON.stringify(storage).length,
      limitSize: 10240,
    }),
    'storage.batchGet': (params) => ({
      dataList: keyList(params).map((key) => storage[key]),
      errMsg: 'batchGetStorage:ok',
    }),
    'storage.batchSet': (params) => {
      for (const { key, value } of kvList(params)) storage[key] = value
      onChange()
      return { errMsg: 'batchSetStorage:ok' }
    },
  }
}
