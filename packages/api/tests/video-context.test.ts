import { describe, expect, test } from 'vitest'
import type { ApiContext } from '../src'
import { createApiHost } from '../src'

function createHost(command: (payload: Record<string, unknown>) => unknown) {
  const calls: Array<{ domain: string; method: string; payload: Record<string, unknown> }> = []
  const connection = {
    sendDiagnostic: () => undefined,
    call: (domain: string, method: string, payload: Record<string, unknown> = {}) => {
      calls.push({ domain, method, payload })
      return Promise.resolve(command(payload))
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

describe('createVideoContext', () => {
  test('playback commands address the component by id', async () => {
    const { host, calls } = createHost(() => ({ status: 'ok', value: {} }))
    const video = host.createVideoContext('v1')
    await video.play()
    await video.pause()
    await video.seek(12)
    await video.playbackRate(1.5)
    await video.requestFullScreen({ direction: 90 })

    expect(calls.map((call) => call.payload.method)).toEqual([
      'play',
      'pause',
      'seek',
      'playbackRate',
      'requestFullScreen',
    ])
    expect(calls[0]).toMatchObject({ domain: 'component', method: 'invoke' })
    expect(calls[0].payload).toMatchObject({ selector: '#v1' })
    expect(calls[2].payload).toMatchObject({ args: { position: 12 } })
    expect(calls[3].payload).toMatchObject({ args: { rate: 1.5 } })
    expect(calls[4].payload).toMatchObject({ args: { direction: 90 } })
  })

  test('a missing component fails through the callback contract', async () => {
    const { host } = createHost(() => ({ status: 'not-found' }))
    const video = host.createVideoContext('missing')
    const failures: Array<{ errMsg: string }> = []
    await video.play({ fail: (error: { errMsg: string }) => failures.push(error) })
    expect(failures).toEqual([{ errMsg: 'videoContext.play:fail component not found' }])
  })
})
