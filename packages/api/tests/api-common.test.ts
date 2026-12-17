import { describe, expect, test } from 'vitest'
import type { ApiContext } from '../src'
import { createApiHost } from '../src'

function createContext(apiNamespaces: string[] = ['wx']) {
  const storage: Record<string, unknown> = {}
  const calls: Array<{ domain: string; method: string; params: Record<string, unknown> }> = []
  const handlers: Record<string, (params: Record<string, unknown>) => unknown> = {
    'system.info': () => ({ pixelRatio: 1, windowWidth: 0, windowHeight: 0 }),
    'storage.get': (params) => ({ value: storage[String(params.key)] }),
    'storage.set': (params) => {
      storage[String(params.key)] = params.value
      return { errMsg: 'setStorageSync:ok' }
    },
    'storage.remove': (params) => {
      delete storage[String(params.key)]
      return { errMsg: 'removeStorageSync:ok' }
    },
    'storage.clear': () => {
      for (const key of Object.keys(storage)) delete storage[key]
      return { errMsg: 'clearStorageSync:ok' }
    },
    'storage.info': () => ({ keys: Object.keys(storage), currentSize: 0, limitSize: 10240 }),
    'network.request': () => ({ statusCode: 200, data: { ok: true }, header: {}, errMsg: 'request:ok' }),
    'network.type': () => ({ networkType: 'wifi', errMsg: 'getNetworkType:ok' }),
    'ui.modal': () => ({ confirm: true, cancel: false, errMsg: 'showModal:ok' }),
    'toast.show': () => ({ errMsg: 'showToast:ok' }),
  }
  const connection = {
    sendDiagnostic: () => undefined,
    call: (domain: string, method: string, params: Record<string, unknown> = {}) => {
      calls.push({ domain, method, params })
      return Promise.resolve(handlers[method]?.(params))
    },
    callSync: (domain: string, method: string, params: Record<string, unknown> = {}) => {
      calls.push({ domain, method, params })
      const handler = handlers[method]
      if (!handler) throw new Error(`unsupported sync host API: ${method}`)
      return handler(params)
    },
  }
  const context = {
    connection,
    apiName: 'wx',
    apiNamespaces,
    launchOptions: { path: 'pages/index/index', query: {}, scene: 1001 },
    getCurrentPagePath: () => 'pages/index/index',
    pageId: 'page-1',
  } as unknown as ApiContext
  return { context, storage, calls }
}

describe('common host APIs', () => {
  test('storage async/sync and storage info', async () => {
    const { context, calls } = createContext()
    const host = createApiHost(context) as Record<string, (...args: unknown[]) => unknown>
    await host.setStorage({ key: 'token', data: 'abc' })
    expect(host.getStorageSync('token')).toBe('abc')
    await host.getStorage({ key: 'token', success: (value: unknown) => {
      expect(value).toEqual({ data: 'abc', errMsg: 'getStorage:ok' })
    } })
    expect(host.getStorageInfoSync()).toMatchObject({ keys: ['token'], limitSize: 10240 })
    // The engine's earlier `value` spelling stays accepted.
    await host.setStorage({ key: 'legacy', value: 'kept' })
    expect(host.getStorageSync('legacy')).toBe('kept')
    await host.removeStorage({ key: 'legacy' })
    await host.removeStorage({ key: 'token' })
    expect(host.getStorageSync('token')).toBeUndefined()
    await host.clearStorage()
    expect(calls.some((call) => call.method === 'storage.set')).toBe(true)
  })

  test('request and simple device/UI APIs use host handlers', async () => {
    const { context, calls } = createContext()
    const host = createApiHost(context) as Record<string, (...args: unknown[]) => unknown>
    // The callback form returns a RequestTask; the promise form resolves with
    // the response (WeChat behaviour).
    const request = await host.request({ url: 'https://example.test/api', method: 'POST', data: { a: 1 } })
    expect(request).toMatchObject({ statusCode: 200 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls.find((call) => call.method === 'network.request')?.params).toMatchObject({ url: 'https://example.test/api' })

    let networkType = ''
    await host.getNetworkType({ success: (value: unknown) => { networkType = String((value as { networkType?: string }).networkType) } })
    expect(networkType).toBe('wifi')

    let modal: unknown
    await host.showModal({ title: 't', content: 'c', success: (value: unknown) => { modal = value } })
    expect(modal).toMatchObject({ confirm: true, cancel: false })

    expect(host.canIUse('wx.request')).toBe(true)
    expect(host.canIUse('wx.notImplemented')).toBe(false)
    const alias = createContext(['my', 'wx'])
    const aliasHost = createApiHost(alias.context) as Record<string, (...args: unknown[]) => unknown>
    expect(aliasHost.canIUse('my.request')).toBe(true)
    expect(aliasHost.canIUse('my.notImplemented')).toBe(false)
    expect(aliasHost.canIUse('other.request')).toBe(false)
    expect(host.getLaunchOptionsSync()).toMatchObject({ path: 'pages/index/index', scene: 1001 })
  })
})
