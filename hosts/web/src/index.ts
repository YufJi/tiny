/**
 * Web host entry.
 *
 * This package is the platform glue for web/WebView hosts: browser iframes and
 * message ports, the DOM render tree, canvas handoff, and the wasm HostCore
 * adapter. Host API implementations are supplied by the application, not this
 * package.
 */
export {
  WasmBrowserHost,
  type WasmHostCoreFactory,
  type WasmHostCoreLike,
  type WasmHostOptions,
  type RenderUrlContext,
} from './wasm-host'
export {
  bootServiceEntry,
  type ServiceEntryOptions,
} from './service-entry'
export {
  bootRenderEntry,
  type RenderEntryOptions,
} from './render-entry'
export {
  bootSkylineRenderEntry,
  type SkylineRenderEntryOptions,
} from './skyline-entry'
export {
  createSkylineCanvasRenderer,
  type SkylineCanvasRendererOptions,
} from './skyline/renderer'
export {
  createCanvasTextMeasurer,
  paintSkylineDisplayList,
  wrapTextLines,
} from './skyline/canvas-painter'
export { SkylineImageCache } from './skyline/image-cache'
export {
  SKYLINE_GESTURE_STATE,
  SkylineGestureArena,
  type SkylineGestureEventDetail,
} from './skyline/gesture-arena'
export { createSkylineBuiltinComponentProvider } from './skyline/components/provider'
export { SKYLINE_BUILTIN_COMPONENT_STYLES } from './skyline/components/styles'
export type {
  SkylineBorderSide,
  SkylineDisplayList,
  SkylineGestureTarget,
  SkylineGradientStop,
  SkylineHitTestResult,
  SkylineHoverConfig,
  SkylineInspectNode,
  SkylineNodeRect,
  SkylinePaintBorders,
  SkylinePaintCommand,
  SkylinePaintFill,
  SkylineRgba,
  SkylineRichTextRun,
  SkylineScrollChangeEvent,
  SkylineTextMeasureRequest,
  WasmSkylinePageFactory,
  WasmSkylinePageLike,
} from './skyline/types'
export { installPageLifecycleBridge } from './page-lifecycle'
export {
  createMediaHandlers,
  createTempFileRegistry,
  loadImageElement,
  pickFiles,
  type MediaHandlerOptions,
  type PickFilesOptions,
  type TempFile,
  type TempFileRegistry,
  type TempFileUrlFactory,
} from './media-files'
export {
  createGlassRenderEntry,
  installBuiltinStyles,
  type GlassRenderEntry,
  type GlassRenderEntryOptions,
} from './render/entry'
export {
  createGlassRenderTree,
  type GlassRenderEvent,
  type GlassRenderTree,
  type GlassRenderTreeOptions,
} from './render/tree'
export { HOST_CORE_API_KEYS } from './api-capabilities'
export {
  createKeyboardHandlers,
  type KeyboardHandlerOptions,
} from './keyboard-events'
export { createScanHandlers, type ScanHandlerOptions } from './scan'
export {
  createPageIntrospectionHandlers,
  type FrameLike,
  type PageIntrospectionOptions,
} from './page-introspection'
export { createEnvHandlers, type EnvHandlerOptions } from './host-env'
export {
  createSocketHandlers,
  type SocketHandlerOptions,
} from './socket'
export {
  createRecorderHandlers,
  type RecorderHandlerOptions,
} from './recorder'
export {
  createAudioHandlers,
  type AudioElementLike,
  type AudioHandlerOptions,
} from './audio'
export {
  createDeviceHandlers,
  type DeviceHandlerOptions,
} from './device-extras'
export {
  createWorkerHandlers,
  WORKER_BOOTSTRAP,
  wrapWorkerSource,
  type WorkerHandlerOptions,
} from './workers'
export {
  createSensorHandlers,
  type GlobalEventEmitter,
  type SensorHandlerOptions,
} from './sensors'
export {
  createFileSystemHandlers,
  FILE_SYSTEM_USER_ROOT,
  type FileSystemHandlerOptions,
} from './file-system'
export {
  createPersistentStorage,
  type PersistentStorage,
  type StorageBackend,
} from './storage-area'
export {
  createNetworkHandlers,
  type NetworkHandlerOptions,
} from './network-tasks'
export {
  createRenderHostEventBus,
  listenForRenderHostEvents,
  type RenderHostEventBus,
} from './render/host-events'

export { installWeuiFont, WEUI_FONT_BASE64 } from './skyline/weui-font'
