import { describe, expect, test } from 'vitest'
import type { ApiContext } from '../src'
import { createApiHost, createGlobalEventHub } from '../src'

function createHost(handlers: Record<string, (params: Record<string, unknown>) => unknown>) {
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

describe('beacon discovery', () => {
  test('start passes the uuids and getBeacons returns the ranged list', async () => {
    const { host, calls } = createHost({
      'beacon.start': () => ({ errMsg: 'startBeaconDiscovery:ok' }),
      'beacon.list': () => ({
        beacons: [{ uuid: 'E2C56DB5-DFFB-48D2-B060-D0F5A71096E0', major: 1, minor: 2, proximity: 2, accuracy: 1.5, rssi: -60 }],
      }),
    })
    await host.startBeaconDiscovery({ uuids: ['E2C56DB5-DFFB-48D2-B060-D0F5A71096E0'] })
    const result = await host.getBeacons({})
    expect(calls[0].params).toEqual({ uuids: ['E2C56DB5-DFFB-48D2-B060-D0F5A71096E0'] })
    expect(result.beacons).toHaveLength(1)
    expect(result.beacons[0]).toMatchObject({ major: 1, minor: 2, proximity: 2, rssi: -60 })
  })

  test('stop forwards to the host', async () => {
    const { host, calls } = createHost({})
    await host.stopBeaconDiscovery({})
    expect(calls[0].method).toBe('beacon.stop')
  })

  test('beacon events fan out through the hub', () => {
    const { host, events } = createHost({})
    const updates: unknown[] = []
    const services: unknown[] = []
    host.onBeaconUpdate((payload: unknown) => updates.push(payload))
    host.onBeaconServiceChange((payload: unknown) => services.push(payload))
    events.emit('beaconUpdate', { beacons: [{ uuid: 'u' }] })
    events.emit('beaconServiceChange', { available: true, discovering: true })
    expect(updates).toEqual([{ beacons: [{ uuid: 'u' }] }])
    expect(services).toEqual([{ available: true, discovering: true }])
  })
})
