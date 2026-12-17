export const THREAD_CONFIG_GLOBAL = '__TINY_WEB_SDK_THREAD__'
export const THREAD_ERROR_MESSAGE = 'tiny-web-sdk:thread-error'
export const THREAD_CONFIG_HASH_KEY = 'tiny-thread-config'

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
  if (isThreadConfig(config)) return config
  const fromLocation = readThreadConfigFromLocation()
  if (fromLocation) return fromLocation
  throw new Error('the Tiny Web SDK thread configuration is missing')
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

/**
 * Put thread configuration in a URL fragment instead of an inline script.
 * Fragments are not sent to servers, so static thread documents can be served
 * without inline scripts or TLS-log exposure of program options.
 */
export function encodeThreadConfig(config: TinyThreadConfig): string {
  const json = serializeThreadConfig(config)
  const bytes = new TextEncoder().encode(json)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function readThreadConfigFromLocation(): TinyThreadConfig | undefined {
  if (typeof location === 'undefined' || !location.hash) return undefined
  const fragment = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash
  const encoded = new URLSearchParams(fragment).get(THREAD_CONFIG_HASH_KEY)
  if (!encoded) return undefined
  try {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return isThreadConfig(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function isThreadConfig(value: unknown): value is TinyThreadConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const config = value as Partial<TinyThreadConfig>
  return typeof config.baseUrl === 'string'
    && typeof config.appId === 'string'
    && typeof config.programId === 'string'
    && Array.isArray(config.apiCapabilities)
    && typeof config.appBaseInfo === 'object'
    && config.appBaseInfo !== null
}

export function reportThreadError(
  channel: 'service' | 'render',
  programId: string,
  error: unknown,
): void {
  const message = error instanceof Error ? error.stack ?? error.message : String(error)
  console.error(`[tiny web sdk] the ${channel} thread failed to start`, error)
  if (typeof window === 'undefined' || window.parent === window) return
  const targetOrigin = typeof location === 'undefined' || location.origin === 'null'
    ? '*'
    : location.origin
  window.parent.postMessage({
    type: THREAD_ERROR_MESSAGE,
    channel,
    programId,
    message,
  }, targetOrigin)
}
