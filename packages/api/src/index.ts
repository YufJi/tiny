import type { ApiContext, ApiHost } from './context'
import { createBasicsApi } from './basics'
import { createBeaconApi } from './beacon'
import { createPhoneApi } from './phone'
import { createTcpApi } from './tcp'
import { createVideoContext } from './video-context'
import { createBluetoothApi } from './bluetooth'
import { createBluetoothBleApi } from './bluetooth-ble'
import { createCanvasApi } from './canvas'
import { describeApi } from './catalog'
import { createWorkletApi } from './worklet'
import { createAnalyticsApi } from './analytics'
import { createBackgroundAudioApi } from './background-audio'
import { createInnerAudioApi } from './inner-audio'
import { createRecorderApi } from './recorder'
import { createSocketApi } from './socket'
import { createLocationApi } from './location'
import { createMapContext } from './map-context'
import { createMediaPickerApi } from './media-picker'
import { createSensorApi } from './sensors'
import { createVoiceApi } from './voice'
import { createWorkerApi } from './worker'
import { createCompatStubs } from './compat-stubs'
import { createDeviceApi } from './device'
import { createEncodingApi } from './encoding'
import { createFileSystemApi } from './filesystem'
import { createNavigationApi } from './navigation'
import { createNetworkApi } from './network'
import { createQueryApi } from './query'
import { createShareApi } from './share'
import { createStorageApi } from './storage'
import { createSystemApi } from './system'
import { createGlobalEventApi } from './global-events'
import { createTabBarApi } from './tabbar'
import { createUiApi } from './ui'

export type { ApiCallbacks } from './run-api'
export type { GlobalEventListener, GlobalEventHub } from './global-events'
export { createGlobalEventHub } from './global-events'
export { createEventChannelPair } from './event-channel'
export type { EventChannel, EventChannelHandler, EventChannelPair } from './event-channel'
export type {
  HostApiHandler,
  HostApiHandlers,
  HostApiParams,
  StorageValues,
  SyncApiHandlers,
  SystemInfo,
} from './host'
export type { AssetUrlResolver } from '@tiny-devkit/manifest'
export { animationToStyle } from './animation'
export type { AnimationAction, AnimationExport, AnimationStyle } from './animation'
export type {
  CanvasMeasurement,
  CanvasNodeHandle,
  CanvasNodeOptions,
  CanvasNodeRequest,
  LegacyCanvasRequest,
  NativeWorkletHost,
  QueryNodeSnapshot,
  ServiceCanvasAdapter,
  TabBarApi,
  ApiContext,
  ApiHost,
} from './context'

/**
 * Build the WeChat-compatible `wx` table for one service thread.
 *
 * The host entry owns this call: it creates the bridge connection, composes the
 * context from host facts and late-bound runtime accessors, and passes the
 * resulting table to `bootServiceThread`. The runtime installs whatever it
 * receives and reports unknown `wx.*` names through `UNSUPPORTED_API`.
 *
 * `extensions` keeps host-specific APIs in the same table so `canIUse` sees
 * them; each domain lives in its own module so growing the surface never
 * touches the runtime.
 */
export function createApiHost(
  context: ApiContext,
  extensions: ApiHost = {},
): ApiHost {
  const available = new Set<string>()
  // Inherit (not spread) so late-bound accessors the host defined as getters
  // (`pageId`, `tabBar`, ...) stay live after the runtime boots.
  const apiContext: ApiContext = Object.create(context)
  apiContext.hasApi = (name) => available.has(name)
  const table: ApiHost = {
    ...createSystemApi(apiContext),
    ...createBasicsApi(apiContext),
    ...createBeaconApi(apiContext),
    ...createPhoneApi(apiContext),
    ...createTcpApi(apiContext),
    ...createBluetoothApi(apiContext),
    ...createBluetoothBleApi(apiContext),
    ...createGlobalEventApi(apiContext),
    ...createStorageApi(apiContext),
    ...createNavigationApi(apiContext),
    ...createUiApi(apiContext),
    ...createTabBarApi(apiContext),
    ...createNetworkApi(apiContext),
    ...createSocketApi(apiContext),
    ...createLocationApi(apiContext),
    createMapContext: (mapId: unknown) => createMapContext(apiContext, String(mapId ?? '')),
    createVideoContext: (videoId: unknown) => createVideoContext(apiContext, String(videoId ?? '')),
    ...createSensorApi(apiContext),
    ...createDeviceApi(apiContext),
    ...createEncodingApi(apiContext),
    ...createShareApi(apiContext),
    ...createCanvasApi(apiContext),
    ...createWorkletApi(apiContext.nativeWorklet),
    ...createAnalyticsApi(),
    ...createMediaPickerApi(apiContext),
    ...createBackgroundAudioApi(apiContext),
    ...createVoiceApi(apiContext),
    ...createInnerAudioApi(apiContext),
    ...createRecorderApi(apiContext),
    ...createWorkerApi(apiContext),
    ...createCompatStubs(),
    ...createQueryApi(apiContext),
    ...createFileSystemApi(apiContext),
    ...extensions,
  }
  for (const name of Object.keys(table)) {
    const descriptor = describeApi(name)
    // A host that declares its capabilities only advertises APIs it can run;
    // a host that does not declare any keeps the engine-wide answer.
    const host = descriptor?.host
    const runnable = descriptor
      ? host
        // A host that declares capabilities decides for host-backed entries,
        // including ones the reference host only stubs.
        ? !apiContext.hostCapabilities || apiContext.hostCapabilities.has(host)
        : descriptor.status !== 'stub'
      : true
    if (runnable) available.add(name)
  }
  return table
}
