import { describe, expect, test } from 'vitest'
import type { ApiContext } from '../src'
import { createApiHost, createGlobalEventHub } from '../src'

function createHost(handlers: Record<string, (params: Record<string, unknown>) => unknown> = {}) {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = []
  const events = createGlobalEventHub()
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
    events,
    apiName: 'wx',
    apiNamespaces: ['wx'],
    launchOptions: {},
    getCurrentPagePath: () => 'pages/index/index',
    pageId: 'page-1',
  } as unknown as ApiContext
  return {
    host: createApiHost(context) as unknown as Record<string, (...args: unknown[]) => any>,
    calls,
    events,
  }
}

describe('native probes and audio interruption', () => {
  test('screen recording, accessibility and debug flags reach the host', async () => {
    const { host, calls } = createHost({
      'device.screenRecording': () => ({ state: 'on', errMsg: 'getScreenRecordingState:ok' }),
      'device.accessibility': () => ({ open: true, errMsg: 'checkIsOpenAccessibility:ok' }),
      'device.debugMode': () => ({ errMsg: 'setEnableDebug:ok' }),
    })
    await expect(host.getScreenRecordingState({})).resolves.toMatchObject({ state: 'on' })
    await expect(host.checkIsOpenAccessibility({})).resolves.toMatchObject({ open: true })
    await host.setEnableDebug({ enableDebug: true })
    expect(calls[2]).toMatchObject({ method: 'device.debugMode', params: { enableDebug: true } })
  })

  test('setInnerAudioOption stores the flags on the host', async () => {
    const { host, calls } = createHost()
    await host.setInnerAudioOption({ mixWithOther: true, obeyMuteSwitch: false })
    expect(calls[0]).toMatchObject({
      method: 'audio.setOption',
      params: { mixWithOther: true, obeyMuteSwitch: false },
    })
  })

  test('recording and audio interruption events fan out', () => {
    const { host, events } = createHost()
    const recording: unknown[] = []
    const began: unknown[] = []
    const ended: unknown[] = []
    host.onScreenRecordingStateChanged((payload: unknown) => recording.push(payload))
    host.onAudioInterruptionBegin((payload: unknown) => began.push(payload))
    host.onAudioInterruptionEnd((payload: unknown) => ended.push(payload))
    events.emit('screenRecordingStateChanged', { state: 'off' })
    events.emit('audioInterruptionBegin', {})
    events.emit('audioInterruptionEnd', {})
    expect(recording).toEqual([{ state: 'off' }])
    expect(began).toEqual([{}])
    expect(ended).toEqual([{}])
  })
})
