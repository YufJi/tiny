import { describe, expect, test } from 'vitest'
import type { ApiContext } from '../src'
import { createApiHost } from '../src'

function createHost(handlers: Record<string, (params: Record<string, unknown>) => unknown> = {}) {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = []
  const connection = {
    sendDiagnostic: () => undefined,
    call: (domain: string, method: string, params: Record<string, unknown> = {}) => {
      calls.push({ method, params })
      return Promise.resolve(handlers[method]?.(params) ?? { errMsg: `${method}:ok` })
    },
    callSync: () => undefined,
  }
  const context = {
    connection,
    apiName: 'wx',
    apiNamespaces: ['wx'],
    launchOptions: {},
    getCurrentPagePath: () => 'pages/index/index',
    pageId: 'page-1',
  } as unknown as ApiContext
  return {
    host: createApiHost(context) as unknown as Record<string, (...args: unknown[]) => any>,
    calls,
  }
}

describe('native media editing and Maps', () => {
  test('compressVideo forwards the source and quality', async () => {
    const { host, calls } = createHost({
      'media.compressVideo': () => ({ tempFilePath: 'wxfile://usr/c.mp4', size: 10, errMsg: 'compressVideo:ok' }),
    })
    await expect(host.compressVideo({ src: 'wxfile://usr/a.mp4', quality: 'low' })).resolves.toMatchObject({
      tempFilePath: 'wxfile://usr/c.mp4',
    })
    expect(calls[0].method).toBe('media.compressVideo')
    expect(calls[0].params).toMatchObject({ quality: 'low' })
  })

  test('openVideoEditor forwards the file', async () => {
    const { host, calls } = createHost()
    await host.openVideoEditor({ filePath: 'wxfile://usr/a.mp4' })
    expect(calls[0]).toMatchObject({
      method: 'media.openVideoEditor',
      params: { filePath: 'wxfile://usr/a.mp4' },
    })
  })

  test('openLocation forwards the coordinate and name', async () => {
    const { host, calls } = createHost()
    await host.openLocation({ latitude: 31.23, longitude: 121.47, name: 'Shanghai' })
    expect(calls[0]).toMatchObject({
      method: 'location.open',
      params: { latitude: 31.23, longitude: 121.47, name: 'Shanghai' },
    })
  })

  test('exitMiniProgram and restartMiniProgram forward to the host', async () => {
    const { host, calls } = createHost()
    await host.exitMiniProgram({})
    await host.restartMiniProgram({})
    expect(calls.map((call) => call.method)).toEqual([
      'device.exitMiniProgram',
      'device.restartMiniProgram',
    ])
  })
})
