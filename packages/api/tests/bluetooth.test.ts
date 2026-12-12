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

describe('bluetooth adapter and discovery', () => {
  test('open/get state/start discovery forward to the host', async () => {
    const { host, calls } = createHost({
      'bluetooth.openAdapter': () => ({ errMsg: 'openBluetoothAdapter:ok' }),
      'bluetooth.adapterState': () => ({ available: true, discovering: false, errMsg: 'getBluetoothAdapterState:ok' }),
      'bluetooth.startDiscovery': () => ({ errMsg: 'startBluetoothDevicesDiscovery:ok' }),
    })
    await host.openBluetoothAdapter({})
    await expect(host.getBluetoothAdapterState({})).resolves.toMatchObject({
      available: true,
      discovering: false,
    })
    await host.startBluetoothDevicesDiscovery({ services: ['0000FFF0-0000-1000-8000-00805F9B34FB'] })
    expect(calls.map((call) => call.method)).toEqual([
      'bluetooth.openAdapter',
      'bluetooth.adapterState',
      'bluetooth.startDiscovery',
    ])
    expect(calls[2].params).toMatchObject({ services: ['0000FFF0-0000-1000-8000-00805F9B34FB'] })
  })

  test('advertisData is restored to an ArrayBuffer', async () => {
    const { host } = createHost({
      'bluetooth.devices': () => ({
        devices: [{ deviceId: 'dev-1', name: 'sensor', advertisData: 'AQI=' }],
      }),
    })
    const result = await host.getBluetoothDevices({})
    expect(result.devices[0].deviceId).toBe('dev-1')
    const data = result.devices[0].advertisData as ArrayBuffer
    expect(data instanceof ArrayBuffer).toBe(true)
    expect([...new Uint8Array(data)]).toEqual([1, 2])
  })

  test('connected devices pass the service filter through', async () => {
    const { host, calls } = createHost({
      'bluetooth.connectedDevices': () => ({ devices: [{ deviceId: 'dev-2', name: 'watch' }] }),
    })
    await expect(host.getConnectedBluetoothDevices({ services: ['180D'] })).resolves.toMatchObject({
      devices: [{ deviceId: 'dev-2', name: 'watch' }],
    })
    expect(calls[0].params).toEqual({ services: ['180D'] })
  })

  test('device-found and adapter-state events come from the hub', () => {
    const { host, events } = createHost({})
    const found: unknown[] = []
    const states: unknown[] = []
    host.onBluetoothDeviceFound((payload: unknown) => found.push(payload))
    host.onBluetoothAdapterStateChange((payload: unknown) => states.push(payload))
    events.emit('bluetoothDeviceFound', { devices: [{ deviceId: 'dev-3' }] })
    events.emit('bluetoothAdapterStateChange', { available: true, discovering: true })
    expect(found).toEqual([{ devices: [{ deviceId: 'dev-3' }] }])
    expect(states).toEqual([{ available: true, discovering: true }])
  })
})
