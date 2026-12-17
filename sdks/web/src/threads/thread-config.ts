export const THREAD_CONFIG_GLOBAL = '__TINY_WEB_SDK_THREAD__'
export const THREAD_ERROR_MESSAGE = 'tiny-web-sdk:thread-error'

export type TinyThreadAppBaseInfo = {
  version: string
  host: string
  enableDebug: boolean
  theme: 'light' | 'dark'
}

export type TinyThreadSafeAreaInset = {
  top: number
  right: number
  bottom: number
  left: number
}

export type TinyThreadMenuButtonRect = {
  width: number
  height: number
  top: number
  right: number
  bottom: number
  left: number
}

export type TinyThreadConfig = {
  /** Absolute directory URL of the compiled artifacts. */
  baseUrl: string
  appId: string
  /** Per-program token, so one page can run several programs without mixing errors. */
  programId: string
  apiCapabilities: readonly string[]
  appBaseInfo: TinyThreadAppBaseInfo
  /**
   * Simulate `env(safe-area-inset-*)` and the built-in component fallback
   * variables for hosts that render inside a simulated device frame.
   */
  safeAreaInset?: TinyThreadSafeAreaInset
  /** Explicit capsule geometry; otherwise it is derived from the window size. */
  menuButton?: TinyThreadMenuButtonRect
}

export function readThreadConfig(): TinyThreadConfig {
  const config = (globalThis as Record<string, unknown>)[THREAD_CONFIG_GLOBAL]
  if (!config || typeof config !== 'object') {
    throw new Error('the Tiny Web SDK thread configuration is missing')
  }
  return config as TinyThreadConfig
}

export function tryReadThreadConfig(): TinyThreadConfig | undefined {
  try {
    return readThreadConfig()
  } catch {
    return undefined
  }
}

/** JSON safe inside an inline `<script>`: no early `</script>` terminator. */
export function serializeThreadConfig(config: TinyThreadConfig): string {
  return JSON.stringify(config).replace(/</g, '\\u003c')
}

export function reportThreadError(
  channel: 'service' | 'render',
  programId: string,
  error: unknown,
): void {
  const message = error instanceof Error ? error.stack ?? error.message : String(error)
  console.error(`[tiny web sdk] the ${channel} thread failed to start`, error)
  if (typeof window === 'undefined' || window.parent === window) return
  window.parent.postMessage({
    type: THREAD_ERROR_MESSAGE,
    channel,
    programId,
    message,
  }, '*')
}
