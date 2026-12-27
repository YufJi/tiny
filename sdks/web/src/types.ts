import type { HostApiHandlers, StorageValues, SyncApiHandlers } from '@tiny-devkit/api'
import type { WasmHostCoreFactory } from '@tiny-devkit/host-web'
import type { RuntimeDiagnostic } from '@tiny-devkit/runtime'
import type { TinyProgramSource } from './artifacts'
import type { TinyWebDeviceOptions } from './device'

export type TinyPageStateSnapshot = {
  pageId: string
  path?: string
  query?: Record<string, string>
  data?: Record<string, unknown>
  savedExitState?: unknown
  exitState?: unknown
}

export type TinyWebIdentity = {
  /** Login code returned by `wx.login`; defaults to a random per-call code. */
  code?: string
  /** Fields merged over the mock profile returned by `wx.getUserProfile`. */
  userInfo?: Record<string, unknown>
  /** Scopes granted by default for `wx.getSetting` / `wx.authorize`. */
  authSetting?: Record<string, boolean>
  /** `wx.getAccountInfoSync().miniProgram.envVersion`; defaults to `develop`. */
  envVersion?: 'develop' | 'trial' | 'release'
}

export type TinyProgramThreadOptions = {
  /**
   * Directory URL serving the SDK's static thread documents (`service.html`,
   * `render.html`, and their JS). Use this instead of per-program blob
   * documents when embedding under a strict Content-Security-Policy that
   * disallows inline scripts and blob frames.
   */
  baseUrl: string
}

export type TinyProgramApiOptions = {
  /** Replace individual default host handlers by API handler key. */
  handlers?: Partial<HostApiHandlers>
  /** Replace individual synchronous host handlers by API handler key. */
  syncHandlers?: Partial<SyncApiHandlers>
  /** Host-owned identity used by login / profile / scope APIs. */
  identity?: TinyWebIdentity
  /**
   * Receive `wx.setNavigationBarTitle`. The SDK has no built-in chrome, so
   * without this callback the API stays unsupported and absent from
   * `program.capabilities.apis`.
   */
  onNavigationTitle?: (title: string) => void
}

export type TinyProgramOptions = {
  /** Element that hosts the mini-program pages. It should have a size. */
  container: HTMLElement
  /**
   * Directory URL of the compiled artifacts (the `tiny build` output that
   * contains manifest.json), or `{ baseUrl }`.
   */
  source: TinyProgramSource
  /** App id reported to `wx.getAccountInfoSync()`; defaults to `tiny-program`. */
  appId?: string
  /** First page path; defaults to the first page in the manifest. */
  initialPath?: string
  /** Opaque launch state forwarded to the first page's `onLoad`. */
  initialExitState?: unknown
  maxPageStack?: number
  device?: TinyWebDeviceOptions
  /**
   * Serve the runtime threads from static same-origin documents (the files
   * emitted in `@tiny-devkit/web-sdk/dist/threads`) instead of blob documents with
   * inline configuration. Defaults to blob documents.
   */
  threads?: TinyProgramThreadOptions
  /**
   * In-memory storage values. When omitted the SDK loads and flushes
   * `localStorage` under `tiny.storage.<appId>`.
   */
  storage?: StorageValues
  onStorageChange?: () => void
  api?: TinyProgramApiOptions
  onState?: (state: unknown) => void
  onDiagnostic?: (diagnostic: RuntimeDiagnostic) => void
  /**
   * Host-side render requests (for example a native picker popover). Reject
   * methods the host does not implement; the render page receives the
   * rejection as an API failure.
   */
  onHostRequest?: (
    method: string,
    payload: unknown,
    context: { pageId?: string },
  ) => Promise<unknown>
  /** Advanced: initialize HostCore yourself (tests or a shared wasm instance). */
  hostCoreFactory?: WasmHostCoreFactory
}
