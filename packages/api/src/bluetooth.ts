import type { ApiContext, ApiHost } from './context'
import { callHost, runApi } from './run-api'

/**
 * Classic Bluetooth adapter + BLE discovery (the connection/GATT half lives in
 * `bluetooth-ble.ts`).
 *
 * The host owns the platform adapter; this module only keeps WeChat's shapes:
 * `advertisData` crosses the bridge as base64 and is restored to an
 * `ArrayBuffer` here, and adapter/discovery events come from the global hub.
 */
function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

function normalizeDevice(raw: unknown): Record<string, unknown> {
  const device = { ...(raw as Record<string, unknown>) }
  if (typeof device.advertisData === 'string') {
    try {
      device.advertisData = base64ToArrayBuffer(device.advertisData)
    } catch {
      delete device.advertisData
    }
  }
  return device
}

function normalizeDevices(result: unknown): Record<string, unknown>[] {
  const devices = (result as { devices?: unknown } | undefined)?.devices
  return Array.isArray(devices) ? devices.map(normalizeDevice) : []
}

export function createBluetoothApi(context: ApiContext): ApiHost {
  const invoke = (method: string, params?: Record<string, unknown>): Promise<unknown> => (
    callHost(context, `bluetooth.${method}`, params)
  )

  return {
    openBluetoothAdapter: (params: unknown = {}) => runApi(params, 'openBluetoothAdapter', () => (
      invoke('openAdapter')
    )),
    closeBluetoothAdapter: (params: unknown = {}) => runApi(params, 'closeBluetoothAdapter', () => (
      invoke('closeAdapter')
    )),
    getBluetoothAdapterState: (params: unknown = {}) => runApi(
      params,
      'getBluetoothAdapterState',
      async () => ({ ...(await invoke('adapterState') as Record<string, unknown>) }),
    ),
    startBluetoothDevicesDiscovery: (params: unknown = {}) => runApi(
      params,
      'startBluetoothDevicesDiscovery',
      () => invoke('startDiscovery', params as Record<string, unknown>),
    ),
    stopBluetoothDevicesDiscovery: (params: unknown = {}) => runApi(
      params,
      'stopBluetoothDevicesDiscovery',
      () => invoke('stopDiscovery'),
    ),
    getBluetoothDevices: (params: unknown = {}) => runApi(
      params,
      'getBluetoothDevices',
      async () => ({ devices: normalizeDevices(await invoke('devices')) }),
    ),
    getConnectedBluetoothDevices: (params: unknown = {}) => runApi(
      params,
      'getConnectedBluetoothDevices',
      async () => ({
        devices: normalizeDevices(await invoke('connectedDevices', params as Record<string, unknown>)),
      }),
    ),
    openSystemBluetoothSetting: (params: unknown = {}) => runApi(
      params,
      'openSystemBluetoothSetting',
      () => invoke('openSettings'),
    ),
  }
}
