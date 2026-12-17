import type { ApiContext, ApiHost } from './context'
import { callHost, runApi } from './run-api'

/**
 * BLE connections, GATT discovery and characteristic I/O.
 *
 * The host owns `CBPeripheral`; this module keeps WeChat's shapes: `value`
 * crosses the bridge as base64 and is restored to an `ArrayBuffer` on read,
 * and writes convert the caller's `ArrayBuffer` back to base64.
 */
function bytesOf(value: unknown): Uint8Array | undefined {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  return undefined
}

function toBase64(value: unknown): string {
  const bytes = bytesOf(value)
  if (!bytes) return ''
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(base64: string): ArrayBuffer {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

function withValue(result: unknown): Record<string, unknown> {
  const record = { ...(result as Record<string, unknown>) }
  if (typeof record.value === 'string') {
    try {
      record.value = fromBase64(record.value)
    } catch {
      delete record.value
    }
  }
  return record
}

function listOf(result: unknown, key: string): Record<string, unknown>[] {
  const list = (result as Record<string, unknown> | undefined)?.[key]
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : []
}

export function createBluetoothBleApi(context: ApiContext): ApiHost {
  const invoke = (method: string, params?: Record<string, unknown>): Promise<unknown> => (
    callHost(context, `bluetooth.${method}`, params)
  )
  const withIds = (params: unknown): Record<string, unknown> => {
    const options = (params ?? {}) as Record<string, unknown>
    return {
      deviceId: String(options.deviceId ?? ''),
      serviceId: String(options.serviceId ?? ''),
      characteristicId: String(options.characteristicId ?? ''),
    }
  }

  return {
    createBLEConnection: (params: unknown = {}) => runApi(params, 'createBLEConnection', () => (
      invoke('bleConnect', { deviceId: String((params as { deviceId?: unknown }).deviceId ?? '') })
    )),
    closeBLEConnection: (params: unknown = {}) => runApi(params, 'closeBLEConnection', () => (
      invoke('bleDisconnect', { deviceId: String((params as { deviceId?: unknown }).deviceId ?? '') })
    )),
    getBLEDeviceServices: (params: unknown = {}) => runApi(params, 'getBLEDeviceServices', async () => ({
      services: listOf(await invoke('bleServices', { deviceId: withIds(params).deviceId }), 'services'),
    })),
    getBLEDeviceCharacteristics: (params: unknown = {}) => runApi(
      params,
      'getBLEDeviceCharacteristics',
      async () => ({
        characteristics: listOf(await invoke('bleCharacteristics', withIds(params)), 'characteristics'),
      }),
    ),
    getBLEDeviceRSSI: (params: unknown = {}) => runApi(params, 'getBLEDeviceRSSI', async () => ({
      ...(await invoke('bleRssi', { deviceId: withIds(params).deviceId }) as Record<string, unknown>),
    })),
    readBLECharacteristicValue: (params: unknown = {}) => runApi(
      params,
      'readBLECharacteristicValue',
      async () => withValue(await invoke('bleRead', withIds(params))),
    ),
    writeBLECharacteristicValue: (params: unknown = {}) => runApi(
      params,
      'writeBLECharacteristicValue',
      () => invoke('bleWrite', {
        ...withIds(params),
        value: toBase64((params as { value?: unknown }).value),
      }),
    ),
    notifyBLECharacteristicValueChange: (params: unknown = {}) => runApi(
      params,
      'notifyBLECharacteristicValueChange',
      () => invoke('bleNotify', {
        ...withIds(params),
        state: (params as { state?: unknown }).state !== false,
      }),
    ),
    getBLEMTU: (params: unknown = {}) => runApi(params, 'getBLEMTU', async () => ({
      ...(await invoke('bleMtu', { deviceId: withIds(params).deviceId }) as Record<string, unknown>),
    })),
  }
}
