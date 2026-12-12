import type { ApiContext, ApiHost } from './context'
import { callHost, runApi } from './run-api'

/**
 * iBeacon discovery (`wx.startBeaconDiscovery` family).
 *
 * The host owns `CLBeaconRegion` ranging; this module keeps WeChat's shapes and
 * lets the global hub carry `beaconUpdate` / `beaconServiceChange`.
 */
export function createBeaconApi(context: ApiContext): ApiHost {
  const invoke = (method: string, params?: Record<string, unknown>): Promise<unknown> => (
    callHost(context, `beacon.${method}`, params)
  )

  return {
    startBeaconDiscovery: (params: unknown = {}) => runApi(params, 'startBeaconDiscovery', () => (
      invoke('start', { uuids: (params as { uuids?: unknown }).uuids ?? [] })
    )),
    stopBeaconDiscovery: (params: unknown = {}) => runApi(params, 'stopBeaconDiscovery', () => (
      invoke('stop')
    )),
    getBeacons: (params: unknown = {}) => runApi(params, 'getBeacons', async () => {
      const result = await invoke('list') as { beacons?: unknown }
      return { beacons: Array.isArray(result?.beacons) ? result.beacons : [] }
    }),
  }
}
